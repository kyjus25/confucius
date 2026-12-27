import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { Database } from "bun:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  DB_SCHEMA_VERSION,
  completeSetup,
  ensureMigrated,
  resetDbForTest,
  wipeEverything,
} from "./db"
import { deleteAllCards } from "./store"
import { subscribeLive } from "./events"
import {
  IDEMPOTENCY_WINDOW_MS,
  IDEMPOTENT_REPLAY_HEADER,
  canonicalJson,
  hashIdempotencyPayload,
} from "./idempotency"
import cardsPostHandler from "./routes/api/cards/index.post"
import ticketsPostHandler from "./routes/api/tickets/index.post"
import cardChatPostHandler from "./routes/api/cards/[id]/chat.post"
import ticketChatPostHandler from "./routes/api/tickets/[id]/chat.post"
import type { Card } from "../src/lib/types"

const origDbPath = process.env.CONFUCIUS_DB_PATH
const origDataDir = process.env.DATA_DIR
const origSeedDemo = process.env.CONFUCIUS_SEED_DEMO

let tempDir: string
let ownerToken: string
let sageToken: string
let atlasToken: string
let fetchSpy: ReturnType<typeof spyOn> | null = null

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}

async function callRoute(
  handler: (event: any) => Promise<Response> | Response,
  url: string,
  opts: {
    token: string
    body: unknown
    headers?: Record<string, string>
    params?: Record<string, string>
  },
): Promise<Response> {
  const req = new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${opts.token}`,
      ...(opts.headers ?? {}),
    },
    body: JSON.stringify(opts.body),
  })
  return (await handler({ req, context: { params: opts.params ?? {} } })) as Response
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), "confucius-idempotency-"))
  resetDbForTest()
  process.env.CONFUCIUS_DB_PATH = join(tempDir, "test.db")
  process.env.DATA_DIR = tempDir
  delete process.env.CONFUCIUS_SEED_DEMO
})

beforeEach(() => {
  wipeEverything()
  const setup = completeSetup({
    firstName: "Alex",
    lastName: "Rivers",
    agents: [
      { name: "Sage", description: "Primary agent", wakeUrl: "https://sage.example/wake", wakeToken: "cfw_sage_secret" },
      { name: "Atlas", description: "Reviewer", wakeUrl: "https://atlas.example/wake", wakeToken: "cfw_atlas_secret" },
    ],
  })
  ownerToken = setup.ownerToken
  sageToken = setup.agents.find((a) => a.id === "sage")!.token
  atlasToken = setup.agents.find((a) => a.id === "atlas")!.token
})

afterEach(() => {
  fetchSpy?.mockRestore()
  fetchSpy = null
})

afterAll(() => {
  resetDbForTest()
  restoreEnv("CONFUCIUS_DB_PATH", origDbPath)
  restoreEnv("DATA_DIR", origDataDir)
  restoreEnv("CONFUCIUS_SEED_DEMO", origSeedDemo)
  rmSync(tempDir, { recursive: true, force: true })
})

describe("canonicalJson and hashIdempotencyPayload", () => {
  test("hashes identically regardless of top-level or nested object key order", () => {
    const a = {
      title: "Approve rollout",
      summary: "Canary green",
      dedupe_key: "rollout-42",
      provenance: { confidence: "high", basis: "CI", infoAge: "2026-12-26T00:00:00Z" },
      components: [
        { type: "metric", value: "310ms", label: "P95", tone: "ok" },
        { type: "key_value", items: [{ value: "northwind", key: "env" }] },
      ],
    }
    const b = {
      components: [
        { label: "P95", tone: "ok", type: "metric", value: "310ms" },
        { items: [{ key: "env", value: "northwind" }], type: "key_value" },
      ],
      dedupe_key: "rollout-42",
      provenance: { basis: "CI", infoAge: "2026-12-26T00:00:00Z", confidence: "high" },
      summary: "Canary green",
      title: "Approve rollout",
    }
    expect(canonicalJson(a)).toBe(canonicalJson(b))
    expect(hashIdempotencyPayload(a)).toBe(hashIdempotencyPayload(b))
  })

  test("preserves array order, omits undefined object keys, and distinguishes null", () => {
    expect(hashIdempotencyPayload({ tags: ["a", "b"] })).not.toBe(hashIdempotencyPayload({ tags: ["b", "a"] }))
    expect(hashIdempotencyPayload({ a: 1, b: undefined })).toBe(hashIdempotencyPayload({ a: 1 }))
    expect(hashIdempotencyPayload({ a: 1, b: null })).not.toBe(hashIdempotencyPayload({ a: 1 }))
  })
})

describe("schema migration & cleanup", () => {
  test("schema v11+ creates idempotency_keys, upgrades v10 databases in place, and is idempotent on re-run", () => {
    expect(DB_SCHEMA_VERSION).toBeGreaterThanOrEqual(11)
    const upgradePath = join(tempDir, "upgrade-v10.db")
    resetDbForTest()
    process.env.CONFUCIUS_DB_PATH = upgradePath
    const seedConn = ensureMigrated()
    const setup = completeSetup({
      firstName: "Alex",
      lastName: "Rivers",
      agents: [{ name: "Sage" }],
    })
    seedConn.exec("DROP INDEX IF EXISTS idx_idempotency_keys_created")
    seedConn.exec("DROP TABLE IF EXISTS idempotency_keys")
    seedConn.prepare("UPDATE meta SET value = '10' WHERE key = 'schema_version'").run()

    // Upgrade v10 -> v11 in place without touching existing v10 tables/rows
    resetDbForTest()
    const migrated = ensureMigrated()
    const version = migrated.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string }
    const table = migrated
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'idempotency_keys'")
      .get() as { name: string } | null
    const index = migrated
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_idempotency_keys_created'")
      .get() as { name: string } | null
    expect(version.value).toBe(String(DB_SCHEMA_VERSION))
    expect(table?.name).toBe("idempotency_keys")
    expect(index?.name).toBe("idx_idempotency_keys_created")
    const agentCount = (migrated.prepare("SELECT COUNT(*) AS n FROM agents").get() as { n: number }).n
    expect(agentCount).toBe(1)
    expect(setup.agents[0]?.token).toBeTruthy()

    // Re-running migration at v11 is idempotent and preserves existing rows
    migrated
      .prepare(
        `INSERT INTO idempotency_keys (principal_id, scope, key, payload_hash, response_json, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run("sage", "cards:create", "idem-rerun-key", "abc123", "{}", 200, new Date().toISOString())
    resetDbForTest()
    const rerun = ensureMigrated()
    const versionAfterRerun = rerun.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as {
      value: string
    }
    const keptRow = rerun.prepare("SELECT key FROM idempotency_keys WHERE key = 'idem-rerun-key'").get() as {
      key: string
    } | null
    expect(versionAfterRerun.value).toBe(String(DB_SCHEMA_VERSION))
    expect(keptRow?.key).toBe("idem-rerun-key")

    // Legacy v6 -> v11 upgrade also succeeds cleanly
    const legacyPath = join(tempDir, "upgrade-v6.db")
    const legacyDb = new Database(legacyPath, { create: true })
    legacyDb.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    legacyDb.exec("INSERT INTO meta (key, value) VALUES ('schema_version', '6')")
    legacyDb.close()
    resetDbForTest()
    process.env.CONFUCIUS_DB_PATH = legacyPath
    const legacyMigrated = ensureMigrated()
    const legacyVersion = legacyMigrated.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as {
      value: string
    }
    const legacyTable = legacyMigrated
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'idempotency_keys'")
      .get() as { name: string } | null
    expect(legacyVersion.value).toBe(String(DB_SCHEMA_VERSION))
    expect(legacyTable?.name).toBe("idempotency_keys")

    // Restore main test DB
    resetDbForTest()
    process.env.CONFUCIUS_DB_PATH = join(tempDir, "test.db")
    ensureMigrated()
  })

  test("wipeEverything and deleteAllCards (reset) both clear idempotency_keys", async () => {
    const res = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      headers: { "Idempotency-Key": "wipe-reset-key-1" },
      body: { dedupe_key: "reset-card", title: "Reset card", summary: "Summary" },
    })
    expect(res.status).toBe(200)
    const countRows = () =>
      (ensureMigrated().prepare("SELECT COUNT(*) AS n FROM idempotency_keys").get() as { n: number }).n
    expect(countRows()).toBe(1)

    deleteAllCards()
    expect(countRows()).toBe(0)

    const res2 = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      headers: { "Idempotency-Key": "wipe-reset-key-2" },
      body: { dedupe_key: "wipe-card", title: "Wipe card", summary: "Summary" },
    })
    expect(res2.status).toBe(200)
    expect(countRows()).toBe(1)

    wipeEverything()
    expect(countRows()).toBe(0)
  })
})

describe("POST /api/cards (+ /api/tickets alias) idempotency", () => {
  test("replay returns same card id, sets Idempotent-Replay: true, and avoids duplicate history/rows/events", async () => {
    const liveEvents: string[] = []
    const unsub = subscribeLive(
      { id: "owner", name: "Alex Rivers", role: "owner", agentId: "owner" },
      (frame) => {
        const match = /^event:\s*(.+)$/m.exec(frame)
        if (match) liveEvents.push(match[1]!)
      },
    )
    try {
      const key = "550e8400-e29b-41d4-a716-446655440001"
      const body1 = {
        dedupe_key: "relay-release-1",
        title: "Ship Relay 2.4",
        summary: "All checks green on staging.",
        tags: ["release", "relay"],
      }
      // Same payload with different key ordering.
      const body2 = {
        tags: ["release", "relay"],
        summary: "All checks green on staging.",
        title: "Ship Relay 2.4",
        dedupe_key: "relay-release-1",
      }

      const r1 = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
        token: sageToken,
        headers: { "Idempotency-Key": key },
        body: body1,
      })
      expect(r1.status).toBe(200)
      expect(r1.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
      const card1 = (await r1.json()) as Card

      // Replay via /api/cards with reordered keys.
      const r2 = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
        token: sageToken,
        headers: { "Idempotency-Key": key },
        body: body2,
      })
      expect(r2.status).toBe(200)
      expect(r2.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true")
      const card2 = (await r2.json()) as Card
      expect(card2).toEqual(card1)

      // Replay via /api/tickets alias shares the same route scope.
      const r3 = await callRoute(ticketsPostHandler, "http://localhost/api/tickets", {
        token: sageToken,
        headers: { "Idempotency-Key": key },
        body: body1,
      })
      expect(r3.status).toBe(200)
      expect(r3.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true")
      const card3 = (await r3.json()) as Card
      expect(card3.id).toBe(card1.id)

      const db = ensureMigrated()
      const cardCount = (db.prepare("SELECT COUNT(*) AS n FROM cards").get() as { n: number }).n
      const histCount = (
        db.prepare("SELECT COUNT(*) AS n FROM card_history WHERE card_id = ?").get(card1.id) as { n: number }
      ).n
      expect(cardCount).toBe(1)
      expect(histCount).toBe(1)
      expect(liveEvents).toEqual(["card.created"])
    } finally {
      unsub()
    }
  })

  test("same key with different payload returns 409 Conflict and writes nothing", async () => {
    const key = "card-conflict-key-1"
    const r1 = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      headers: { "Idempotency-Key": key },
      body: { dedupe_key: "northwind-check", title: "Original title", summary: "Original summary" },
    })
    expect(r1.status).toBe(200)
    const orig = (await r1.json()) as Card

    const r2 = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      headers: { "Idempotency-Key": key },
      body: { dedupe_key: "northwind-check", title: "Changed title", summary: "Original summary" },
    })
    expect(r2.status).toBe(409)
    expect(r2.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    const err = (await r2.json()) as { error: string }
    expect(err.error).toMatch(/different request payload/i)

    const db = ensureMigrated()
    const stored = db.prepare("SELECT title FROM cards WHERE id = ?").get(orig.id) as { title: string }
    const histCount = (
      db.prepare("SELECT COUNT(*) AS n FROM card_history WHERE card_id = ?").get(orig.id) as { n: number }
    ).n
    expect(stored.title).toBe("Original title")
    expect(histCount).toBe(1)
  })

  test("different principals using the same key are completely independent", async () => {
    const key = "shared-key-between-agents"
    const rSage = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      headers: { "Idempotency-Key": key },
      body: { dedupe_key: "audit-1", title: "Sage card", summary: "Sage summary" },
    })
    expect(rSage.status).toBe(200)
    expect(rSage.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    const sageCard = (await rSage.json()) as Card

    // Atlas uses the exact same key with a different payload — succeeds independently.
    const rAtlas = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: atlasToken,
      headers: { "Idempotency-Key": key },
      body: { dedupe_key: "audit-2", title: "Atlas card", summary: "Atlas summary" },
    })
    expect(rAtlas.status).toBe(200)
    expect(rAtlas.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    const atlasCard = (await rAtlas.json()) as Card

    expect(atlasCard.id).not.toBe(sageCard.id)
    expect(sageCard.source_agent).toBe("sage")
    expect(atlasCard.source_agent).toBe("atlas")
  })

  test("body idempotency_key fallback works and header wins when both are sent", async () => {
    // First call sends key in body; retry sends same key in header without body field.
    const bodyKey = "body-fallback-key-1"
    const r1 = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      body: {
        idempotency_key: bodyKey,
        dedupe_key: "fallback-card",
        title: "Fallback card",
        summary: "Short summary",
      },
    })
    expect(r1.status).toBe(200)
    expect(r1.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    const c1 = (await r1.json()) as Card

    const r2 = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      headers: { "Idempotency-Key": bodyKey },
      body: {
        dedupe_key: "fallback-card",
        title: "Fallback card",
        summary: "Short summary",
      },
    })
    expect(r2.status).toBe(200)
    expect(r2.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true")
    expect(((await r2.json()) as Card).id).toBe(c1.id)

    // When both header and body are sent, header wins (creates a new key record under headerKey).
    const headerKey = "header-wins-key-1"
    const r3 = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      headers: { "Idempotency-Key": headerKey },
      body: {
        idempotency_key: bodyKey,
        dedupe_key: "header-wins-card",
        title: "Header wins",
        summary: "Header precedence check",
      },
    })
    expect(r3.status).toBe(200)
    expect(r3.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    const c3 = (await r3.json()) as Card

    // Replaying with headerKey replays c3 (proving headerKey was stored, not bodyKey).
    const r4 = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      headers: { "Idempotency-Key": headerKey },
      body: {
        dedupe_key: "header-wins-card",
        title: "Header wins",
        summary: "Header precedence check",
      },
    })
    expect(r4.status).toBe(200)
    expect(r4.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true")
    expect(((await r4.json()) as Card).id).toBe(c3.id)
  })

  test("invalid idempotency key returns 400 and writes nothing", async () => {
    for (const [headers, body] of [
      [{ "Idempotency-Key": "short" }, { dedupe_key: "bad-1", title: "T", summary: "S" }],
      [{ "Idempotency-Key": "has space 123" }, { dedupe_key: "bad-2", title: "T", summary: "S" }],
      [{ "Idempotency-Key": "x".repeat(129) }, { dedupe_key: "bad-3", title: "T", summary: "S" }],
      [{}, { idempotency_key: "tiny", dedupe_key: "bad-4", title: "T", summary: "S" }],
      [{}, { idempotency_key: 12345678, dedupe_key: "bad-5", title: "T", summary: "S" }],
    ] as [Record<string, string>, Record<string, unknown>][]) {
      const res = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
        token: sageToken,
        headers,
        body,
      })
      expect(res.status).toBe(400)
      const json = (await res.json()) as { error: string }
      expect(json.error).toMatch(/8-128 printable ASCII/i)
    }

    const cardCount = (ensureMigrated().prepare("SELECT COUNT(*) AS n FROM cards").get() as { n: number }).n
    expect(cardCount).toBe(0)
  })

  test("failed request does not occupy the idempotency key; corrected retry succeeds", async () => {
    const key = "retry-after-400-key"
    const bad = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      headers: { "Idempotency-Key": key },
      body: { dedupe_key: "retry-card", title: "Missing summary" },
    })
    expect(bad.status).toBe(400)

    const ok = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      headers: { "Idempotency-Key": key },
      body: { dedupe_key: "retry-card", title: "Has summary", summary: "Fixed payload" },
    })
    expect(ok.status).toBe(200)
    expect(ok.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
  })

  test("expired key (>24h) is cleaned up and may be reused as a new operation", async () => {
    const key = "expired-reuse-key-1"
    const r1 = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      headers: { "Idempotency-Key": key },
      body: { dedupe_key: "exp-card", title: "V1 title", summary: "V1 summary" },
    })
    expect(r1.status).toBe(200)
    const c1 = (await r1.json()) as Card

    // Backdate this key and inject an unrelated stale key beyond the 24h window.
    const db = ensureMigrated()
    const expiredIso = new Date(Date.now() - IDEMPOTENCY_WINDOW_MS - 60_000).toISOString()
    db.prepare("UPDATE idempotency_keys SET created_at = ? WHERE key = ?").run(expiredIso, key)
    db.prepare(
      `INSERT INTO idempotency_keys (principal_id, scope, key, payload_hash, response_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run("sage", "cards:create", "unrelated-stale-key", "deadbeef", "{}", 200, expiredIso)

    // Reusing the expired key with a brand new payload succeeds (not 409, not replay).
    const r2 = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      headers: { "Idempotency-Key": key },
      body: { dedupe_key: "exp-card-2", title: "V2 title", summary: "V2 summary" },
    })
    expect(r2.status).toBe(200)
    expect(r2.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    const c2 = (await r2.json()) as Card
    expect(c2.id).not.toBe(c1.id)
    expect(c2.title).toBe("V2 title")

    // Opportunistic cleanup removed the unrelated expired row too.
    const staleLeft = db.prepare("SELECT 1 FROM idempotency_keys WHERE key = 'unrelated-stale-key'").get()
    expect(staleLeft).toBeNull()
  })

  test("no-key path is unchanged (dedupe_key still upserts in place with history)", async () => {
    const body = { dedupe_key: "upsert-no-key", title: "V1", summary: "S1" }
    const r1 = await callRoute(cardsPostHandler, "http://localhost/api/cards", { token: sageToken, body })
    expect(r1.status).toBe(200)
    expect(r1.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    const c1 = (await r1.json()) as Card

    const r2 = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      body: { ...body, title: "V2", change_note: "Second push" },
    })
    expect(r2.status).toBe(200)
    expect(r2.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    const c2 = (await r2.json()) as Card
    expect(c2.id).toBe(c1.id)
    expect(c2.title).toBe("V2")
    expect(c2.history).toHaveLength(2)
  })
})

describe("POST /api/cards/{id}/chat (+ /api/tickets/{id}/chat alias) idempotency", () => {
  async function seedCard(dedupeKey: string): Promise<Card> {
    const res = await callRoute(cardsPostHandler, "http://localhost/api/cards", {
      token: sageToken,
      body: { dedupe_key: dedupeKey, title: "Relay deploy", summary: "Ready to ship" },
    })
    expect(res.status).toBe(200)
    return (await res.json()) as Card
  }

  test("replay returns stored card snapshot with same stable message id, header, and no duplicate message or wake ping", async () => {
    const wakeCalls: string[] = []
    fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
      (async (input: RequestInfo | URL) => {
        wakeCalls.push(String(input))
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }) as unknown as typeof fetch,
    )

    const card = await seedCard("chat-replay-card")
    const key = "chat-idem-key-0001"

    const r1 = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${card.id}/chat`, {
      token: ownerToken,
      headers: { "Idempotency-Key": key },
      params: { id: card.id },
      body: { body: "Hold until morning" },
    })
    expect(r1.status).toBe(200)
    expect(r1.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    const first = (await r1.json()) as Card
    expect(first.chat).toHaveLength(1)
    const msgId = first.chat[0]!.id
    expect(msgId).toBeTruthy()

    // Let microtask wake dispatch settle.
    await Promise.resolve()
    expect(wakeCalls).toHaveLength(1)

    // Replay on primary route and /api/tickets alias.
    const r2 = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${card.id}/chat`, {
      token: ownerToken,
      headers: { "Idempotency-Key": key },
      params: { id: card.id },
      body: { body: "Hold until morning" },
    })
    expect(r2.status).toBe(200)
    expect(r2.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true")
    const replay1 = (await r2.json()) as Card
    expect(replay1).toEqual(first)
    expect(replay1.chat[0]!.id).toBe(msgId)

    const r3 = await callRoute(ticketChatPostHandler, `http://localhost/api/tickets/${card.id}/chat`, {
      token: ownerToken,
      headers: { "Idempotency-Key": key },
      params: { id: card.id },
      body: { body: "Hold until morning" },
    })
    expect(r3.status).toBe(200)
    expect(r3.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true")
    const replay2 = (await r3.json()) as Card
    expect(replay2).toEqual(first)

    await Promise.resolve()
    // Exactly one chat_messages row and one wake ping total.
    const chatCount = (
      ensureMigrated().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE card_id = ?").get(card.id) as { n: number }
    ).n
    expect(chatCount).toBe(1)
    expect(wakeCalls).toHaveLength(1)

    // Post a second (distinct) message; replaying the first key still returns the original stored snapshot.
    const r4 = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${card.id}/chat`, {
      token: ownerToken,
      headers: { "Idempotency-Key": "chat-idem-key-0002" },
      params: { id: card.id },
      body: { body: "Actually go ahead at 9am" },
    })
    expect(r4.status).toBe(200)
    const afterSecond = (await r4.json()) as Card
    expect(afterSecond.chat).toHaveLength(2)

    const r5 = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${card.id}/chat`, {
      token: ownerToken,
      headers: { "Idempotency-Key": key },
      params: { id: card.id },
      body: { body: "Hold until morning" },
    })
    expect(r5.status).toBe(200)
    expect(r5.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true")
    const staleSnapshot = (await r5.json()) as Card
    expect(staleSnapshot).toEqual(first)
    expect(staleSnapshot.chat).toHaveLength(1)
  })

  test("same key with different chat payload returns 409 and appends nothing", async () => {
    const card = await seedCard("chat-conflict-card")
    const key = "chat-conflict-key-1"

    const r1 = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${card.id}/chat`, {
      token: sageToken,
      headers: { "Idempotency-Key": key },
      params: { id: card.id },
      body: { body: "Checking CI logs" },
    })
    expect(r1.status).toBe(200)

    const r2 = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${card.id}/chat`, {
      token: sageToken,
      headers: { "Idempotency-Key": key },
      params: { id: card.id },
      body: { body: "Different message" },
    })
    expect(r2.status).toBe(409)
    expect(r2.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()

    const chatCount = (
      ensureMigrated().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE card_id = ?").get(card.id) as { n: number }
    ).n
    expect(chatCount).toBe(1)
  })

  test("chat scope includes card id and principal id independently", async () => {
    const cardA = await seedCard("chat-scope-a")
    const cardB = await seedCard("chat-scope-b")
    const key = "same-chat-key-multi"

    // Same principal, same key, different cards -> independent.
    const rA = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${cardA.id}/chat`, {
      token: sageToken,
      headers: { "Idempotency-Key": key },
      params: { id: cardA.id },
      body: { body: "Message on A" },
    })
    expect(rA.status).toBe(200)
    expect(rA.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()

    const rB = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${cardB.id}/chat`, {
      token: sageToken,
      headers: { "Idempotency-Key": key },
      params: { id: cardB.id },
      body: { body: "Message on B" },
    })
    expect(rB.status).toBe(200)
    expect(rB.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()

    // Different principal (Atlas suggestion), same card A, same key -> independent.
    const rAtlas = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${cardA.id}/chat`, {
      token: atlasToken,
      headers: { "Idempotency-Key": key },
      params: { id: cardA.id },
      body: { body: "Atlas suggestion on A" },
    })
    expect(rAtlas.status).toBe(200)
    expect(rAtlas.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    const cardAAfter = (await rAtlas.json()) as Card
    expect(cardAAfter.chat).toHaveLength(2)
  })

  test("chat expired key reuse, invalid key 400, and no-key path unchanged", async () => {
    const wakeCalls: string[] = []
    fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
      (async (input: RequestInfo | URL) => {
        wakeCalls.push(String(input))
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }) as unknown as typeof fetch,
    )

    const card = await seedCard("chat-misc-card")

    // Invalid key -> 400.
    const bad = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${card.id}/chat`, {
      token: ownerToken,
      headers: { "Idempotency-Key": "bad key" },
      params: { id: card.id },
      body: { body: "Ignored" },
    })
    expect(bad.status).toBe(400)

    // No-key path appends every time and triggers wake every time.
    const n1 = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${card.id}/chat`, {
      token: ownerToken,
      params: { id: card.id },
      body: { body: "Ping" },
    })
    const n2 = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${card.id}/chat`, {
      token: ownerToken,
      params: { id: card.id },
      body: { body: "Ping" },
    })
    expect(n1.status).toBe(200)
    expect(n2.status).toBe(200)
    expect(n1.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    expect(n2.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    const cAfterNoKey = (await n2.json()) as Card
    expect(cAfterNoKey.chat).toHaveLength(2)
    expect(cAfterNoKey.chat[0]!.id).not.toBe(cAfterNoKey.chat[1]!.id)
    await Promise.resolve()
    expect(wakeCalls).toHaveLength(2)

    // Expired key on chat can be reused as new.
    const expKey = "chat-expired-key-1"
    const e1 = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${card.id}/chat`, {
      token: sageToken,
      body: { idempotency_key: expKey, body: "First chat with key" },
      params: { id: card.id },
    })
    expect(e1.status).toBe(200)
    const db = ensureMigrated()
    db.prepare("UPDATE idempotency_keys SET created_at = ? WHERE key = ?").run(
      new Date(Date.now() - IDEMPOTENCY_WINDOW_MS - 10_000).toISOString(),
      expKey,
    )
    const e2 = await callRoute(cardChatPostHandler, `http://localhost/api/cards/${card.id}/chat`, {
      token: sageToken,
      headers: { "Idempotency-Key": expKey },
      params: { id: card.id },
      body: { body: "Reused after 24h" },
    })
    expect(e2.status).toBe(200)
    expect(e2.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull()
    const cFinal = (await e2.json()) as Card
    expect(cFinal.chat).toHaveLength(4)
  })
})
