import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resetDbForTest } from "./db"
import { upsertPushSubscription, type PushNotificationPayload, type PushSender } from "./push"
import * as service from "./service"
import { startSnoozeSweep, stopSnoozeSweep } from "./snooze-sweep"
import { getCard } from "./store"
import { validatePush } from "./validate"

const prevDbPath = process.env.CONFUCIUS_DB_PATH
const prevDataDir = process.env.DATA_DIR
const prevAgentKeys = process.env.CONFUCIUS_AGENT_KEYS
const owner = { id: "owner", name: "Owner", role: "owner" as const, agentId: "owner" }
const INTERVAL_MS = 10

let dir = ""
let pings: PushNotificationPayload[] = []
const sender: PushSender = async (_sub, payload) => {
  pings.push(JSON.parse(payload))
}

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}

function snoozedCard(dedupe_key: string, endsInMs: number, intent = "decide"): string {
  // Pushed by the owner so creating the card sends no notification of its own.
  const card = service.pushCard(
    owner,
    validatePush({ source_agent: "sage", intent, title: dedupe_key, summary: "s", urgency: "normal", dedupe_key }),
  )
  service.snooze(owner, card.id, new Date(Date.now() + endsInMs).toISOString())
  return card.id
}

describe("snooze sweep", () => {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "confucius-snooze-sweep-"))
    process.env.DATA_DIR = dir
    process.env.CONFUCIUS_DB_PATH = join(dir, "test.db")
    process.env.CONFUCIUS_AGENT_KEYS = "sage=cfx_snoozesweeptest"
    resetDbForTest()
    pings = []
    upsertPushSubscription({ endpoint: "https://push.example/device", keys: { p256dh: "k", auth: "a" } }, "ua")
  })

  afterEach(() => {
    stopSnoozeSweep()
    resetDbForTest()
    rmSync(dir, { recursive: true, force: true })
  })

  afterAll(() => {
    restoreEnv("CONFUCIUS_DB_PATH", prevDbPath)
    restoreEnv("DATA_DIR", prevDataDir)
    restoreEnv("CONFUCIUS_AGENT_KEYS", prevAgentKeys)
    resetDbForTest()
  })

  test("a snooze ending with no client reading cards sends exactly one notification", async () => {
    const id = snoozedCard("ends-soon", 60)
    startSnoozeSweep({ intervalMs: INTERVAL_MS, sender })
    expect(getCard(id)!.status).toBe("snoozed")
    expect(pings).toHaveLength(0)

    await Bun.sleep(200) // the deadline plus many further sweeps

    expect(getCard(id)!.status).toBe("open")
    expect(pings.map((p) => p.cardId)).toEqual([id])
    expect(pings[0].badgeCount).toBe(1)

    service.listCardsFor(owner, {})
    service.returnOverdueSnoozed(Date.now(), { sender })
    await Bun.sleep(INTERVAL_MS * 3)
    expect(pings).toHaveLength(1)
  })

  test("a card returned by a read first notifies once, and the sweep adds nothing", async () => {
    const id = snoozedCard("read-first", -1000)
    service.returnOverdueSnoozed(Date.now(), { sender })
    startSnoozeSweep({ intervalMs: INTERVAL_MS, sender })
    await Bun.sleep(INTERVAL_MS * 3)
    expect(pings.map((p) => p.cardId)).toEqual([id])
  })

  test("cards that came due while the server was down notify at startup", async () => {
    const id = snoozedCard("missed", -60_000)
    startSnoozeSweep({ intervalMs: 60_000, sender })
    await Bun.sleep(5)
    expect(pings.map((p) => p.cardId)).toEqual([id])
  })

  test("track cards return silently and unfinished snoozes stay put", async () => {
    const track = snoozedCard("track", -1000, "track")
    const later = snoozedCard("later", 60_000)
    startSnoozeSweep({ intervalMs: INTERVAL_MS, sender })
    await Bun.sleep(INTERVAL_MS * 3)
    expect(getCard(track)!.status).toBe("open")
    expect(getCard(later)!.status).toBe("snoozed")
    expect(pings).toHaveLength(0)
  })
})
