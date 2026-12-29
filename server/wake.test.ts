import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const tempDir = mkdtempSync(join(tmpdir(), "confucius-wake-"))
const prevDbPath = process.env.CONFUCIUS_DB_PATH
const prevDataDir = process.env.DATA_DIR
const g = globalThis as typeof globalThis & {
  __confuciusDb?: { close?: () => void }
  __confuciusMigrated?: boolean
  __confuciusMigratedVersion?: number
}
function resetDbHandle() {
  g.__confuciusDb?.close?.()
  delete g.__confuciusDb
  delete g.__confuciusMigrated
  delete g.__confuciusMigratedVersion
}
resetDbHandle()
process.env.CONFUCIUS_DB_PATH = join(tempDir, "test.db")
process.env.DATA_DIR = tempDir

const db = await import("./db")
const service = await import("./service")
const store = await import("./store")
const { validatePush } = await import("./validate")
const wake = await import("./wake")
const { runServerStartup } = await import("./plugins/startup")

const origFetch = globalThis.fetch
const owner = { role: "owner", agentId: "owner" } as any
let agent: any
let agentId = ""
let pings: { type: string; decision_id?: string }[] = []
/** What the receiver answers: status code, or a function for control per ping. */
let respond: (type: string) => number | Promise<number>

const fakeFetch = (async (_url: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body))
  pings.push(body)
  return new Response(null, { status: await respond(body.type) })
}) as unknown as typeof fetch

const settle = () => new Promise((r) => setTimeout(r, 15))
const latest = (id: string) => store.getCard(id)!.responses.at(-1)!

function makeCard() {
  return service.pushCard(agent, validatePush({
    title: "Deploy the relay?",
    summary: "Ready to go.",
    intent: "decide",
    urgency: "today",
    dedupe_key: `wake-${crypto.randomUUID()}`,
    questions: [{ id: "q1", prompt: "Deploy?", options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }] }],
  }))
}
async function decide() {
  const made = makeCard()
  const id = made.id
  service.respond(owner, id, [{ questionId: "q1", optionId: "yes", optionLabel: "Yes" }])
  await settle()
  return id
}

beforeEach(() => {
  wake.clearWakeRetryTimer?.()
  db.wipeEverything()
  const setup = db.completeSetup({
    firstName: "Alex",
    lastName: "Rivers",
    agents: [{ name: "Sage", wakeUrl: "https://sage.example/wake" }],
  })
  agentId = setup.agents[0]!.id
  agent = { role: "agent", agentId }
  pings = []
  respond = () => 200
  globalThis.fetch = fakeFetch
})
afterEach(() => {
  wake.clearWakeRetryTimer?.()
  globalThis.fetch = origFetch
})
afterAll(() => {
  resetDbHandle()
  if (prevDbPath === undefined) delete process.env.CONFUCIUS_DB_PATH
  else process.env.CONFUCIUS_DB_PATH = prevDbPath
  if (prevDataDir === undefined) delete process.env.DATA_DIR
  else process.env.DATA_DIR = prevDataDir
  rmSync(tempDir, { recursive: true, force: true })
})

describe("only decision pings change delivery", () => {
  test("a successful chat or status-check ping does not mark a failed decision delivered", async () => {
    respond = (type) => (type === "confucius.decide" ? 503 : 200)
    const id = await decide()
    const before = latest(id)
    expect(["failed", "retrying"]).toContain(before.delivery)
    service.postChat(owner, id, "Any news?")
    service.statusCheck(owner, id)
    await settle()
    expect(pings.map((p) => p.type)).toEqual(["confucius.decide", "confucius.chat", "confucius.status_check"])
    expect(latest(id)).toEqual(before)
  })

  test("a failed chat ping does not undo a delivered decision", async () => {
    respond = (type) => (type === "confucius.decide" ? 200 : 503)
    const id = await decide()
    const before = latest(id)
    expect(before.delivery).toBe("delivered")
    service.postChat(owner, id, "Any news?")
    await settle()
    expect(pings).toHaveLength(2)
    expect(latest(id)).toEqual(before)
  })
})

describe("failed decision pings retry", () => {
  const MIN = 60_000
  const at = (ms: number) => ({ now: () => ms })

  test("retries on the backoff schedule with the same decision id, then gives up", async () => {
    respond = () => 503
    const id = await decide()
    expect(latest(id)).toMatchObject({ delivery: "retrying", attempts: 1 })
    let last = Date.parse(latest(id).lastAttemptAt!)
    for (const [i, delay] of [MIN / 2, 2 * MIN, 10 * MIN, 60 * MIN].entries()) {
      await wake.sweepDueWakeRetries(at(last + delay - 1))
      expect(pings).toHaveLength(i + 1)
      last += delay
      await wake.sweepDueWakeRetries(at(last))
      expect(pings).toHaveLength(i + 2)
      expect(latest(id)).toMatchObject({ delivery: i === 3 ? "failed" : "retrying", attempts: i + 2 })
    }
    await wake.sweepDueWakeRetries(at(last + 24 * 60 * MIN))
    expect(pings).toHaveLength(5)
    expect(new Set(pings.map((p) => p.decision_id))).toEqual(new Set([latest(id).id]))
  })

  test("a successful retry marks the decision delivered and stops", async () => {
    respond = () => 503
    const id = await decide()
    respond = () => 200
    await wake.sweepDueWakeRetries(at(Date.now() + MIN))
    expect(latest(id)).toMatchObject({ delivery: "delivered", attempts: 2 })
    expect(wake.scheduleNextWakeRetry()).toBe(false)
  })

  test("a failed ping arms the timer, and startup resends an overdue one", async () => {
    respond = () => 503
    const id = await decide()
    expect(wake.scheduleNextWakeRetry()).toBe(true)
    wake.clearWakeRetryTimer()
    db.ensureMigrated()
      .prepare("UPDATE card_responses SET last_attempt_at = ? WHERE card_id = ?")
      .run(new Date(Date.now() - MIN).toISOString(), id)
    respond = () => 200
    runServerStartup()
    await settle()
    expect(latest(id)).toMatchObject({ delivery: "delivered", attempts: 2 })
  })

  test("a dismissal retries as a dismissal, automatically and by hand", async () => {
    respond = () => 503
    const made = makeCard()
    const id = made.id
    service.dismiss(owner, id, "Not needed")
    await settle()
    await wake.sweepDueWakeRetries(at(Date.now() + MIN))
    service.retryDelivery(owner, id)
    await settle()
    expect(pings.map((p) => p.type)).toEqual(Array(3).fill("confucius.dismissed"))
  })

  test("an older round keeps retrying after a newer round is answered", async () => {
    respond = () => 503
    const id = await decide()
    const first = latest(id).id
    respond = () => 200
    service.addQuestions(agent, id, [{ id: "q2", prompt: "When?", options: [{ id: "now", label: "Now" }, { id: "later", label: "Later" }] }])
    service.respond(owner, id, [{ questionId: "q2", optionId: "now", optionLabel: "Now" }])
    await settle()
    await wake.sweepDueWakeRetries(at(Date.now() + MIN))
    expect(pings.at(-1)!.decision_id).toBe(first)
    expect(store.getCard(id)!.responses.map((r) => r.delivery)).toEqual(["delivered", "delivered"])
  })

  test("an ack that lands mid-ping wins and ends the retries", async () => {
    respond = () => 503
    const id = await decide()
    respond = () => {
      service.ackDecision(agent, latest(id).id)
      return 503
    }
    await wake.sweepDueWakeRetries(at(Date.now() + MIN))
    expect(latest(id).delivery).toBe("acked")
    await wake.sweepDueWakeRetries(at(Date.now() + 24 * 60 * MIN))
    expect(pings).toHaveLength(2)
  })

  test("a slow failure does not override a manual retry that was delivered", async () => {
    let release!: (status: number) => void
    respond = () => new Promise<number>((r) => (release = r))
    const id = await decide()
    respond = () => 200
    service.retryDelivery(owner, id)
    await settle()
    release(503)
    await settle()
    expect(latest(id)).toMatchObject({ delivery: "delivered", attempts: 2 })
  })

  test("nothing is armed once there is nowhere left to ping", async () => {
    respond = () => 503
    await decide()
    db.ensureMigrated().prepare("UPDATE agents SET wake_url = NULL WHERE id = ?").run(agentId)
    expect(wake.scheduleNextWakeRetry()).toBe(false)
  })
})
