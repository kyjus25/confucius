import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const tempDir = mkdtempSync(join(tmpdir(), "confucius-agent-dir-"))
const prevDbPath = process.env.CONFUCIUS_DB_PATH
const prevDataDir = process.env.DATA_DIR

const g = globalThis as typeof globalThis & {
  __confuciusDb?: { close?: () => void }
  __confuciusMigrated?: boolean
  __confuciusMigratedVersion?: number
}
g.__confuciusDb?.close?.()
delete g.__confuciusDb
delete g.__confuciusMigrated
delete g.__confuciusMigratedVersion

process.env.CONFUCIUS_DB_PATH = join(tempDir, "test.db")
process.env.DATA_DIR = tempDir

const db = await import("./db")
const service = await import("./service")
const validate = await import("./validate")
const agentsGetHandler = (await import("./routes/api/agents.get")).default
const revokeKeyHandler = (await import("./routes/api/agents/[id]/revoke-key.post")).default
const rotateKeyHandler = (await import("./routes/api/agents/[id]/key.post")).default
const enrollHandler = (await import("./routes/api/agents/enroll.post")).default
const cardsGetHandler = (await import("./routes/api/cards/index.get")).default

function reqEvent(url: string, opts?: { method?: string; token?: string; body?: unknown; params?: Record<string, string> }) {
  const headers: Record<string, string> = {}
  if (opts?.token) headers.authorization = `Bearer ${opts.token}`
  if (opts?.body !== undefined) headers["content-type"] = "application/json"
  return {
    req: new Request(url, {
      method: opts?.method ?? "GET",
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
    context: opts?.params ? { params: opts.params } : undefined,
  } as any
}

beforeEach(() => {
  db.wipeEverything()
})

afterAll(() => {
  g.__confuciusDb?.close?.()
  delete g.__confuciusDb
  delete g.__confuciusMigrated
  delete g.__confuciusMigratedVersion
  if (prevDbPath === undefined) delete process.env.CONFUCIUS_DB_PATH
  else process.env.CONFUCIUS_DB_PATH = prevDbPath
  if (prevDataDir === undefined) delete process.env.DATA_DIR
  else process.env.DATA_DIR = prevDataDir
  rmSync(tempDir, { recursive: true, force: true })
})

describe("aggregateAgentCardStats", () => {
  test("aggregates counts by status, terminal done bucket, intent, and latest activity", () => {
    const { stats, lastCardActivity } = service.aggregateAgentCardStats([
      { source_agent: "sage", status: "open", intent: "decide", count: 2, last_activity: "2026-12-25T10:00:00.000Z" },
      { source_agent: "sage", status: "responded", intent: "decide", count: 1, last_activity: "2026-12-26T09:00:00.000Z" },
      { source_agent: "sage", status: "done", intent: "act", count: 1, last_activity: "2026-12-24T08:00:00.000Z" },
      { source_agent: "sage", status: "dismissed", intent: "know", count: 1, last_activity: "2026-12-26T12:30:00.000Z" },
      { source_agent: "sage", status: "snoozed", intent: "act", count: 1, last_activity: "2026-12-26T07:00:00.000Z" },
      { source_agent: "sage", status: "open", intent: "track", count: 1, last_activity: "2026-12-26T06:00:00.000Z" },
    ])

    expect(stats.total).toBe(7)
    expect(stats.open).toBe(3)
    expect(stats.responded).toBe(1)
    expect(stats.snoozed).toBe(1)
    expect(stats.done).toBe(2)
    expect(stats.byStatus).toEqual({
      open: 3,
      responded: 1,
      done: 1,
      dismissed: 1,
      snoozed: 1,
      resolved: 0,
      withdrawn: 0,
      acknowledged: 0,
    })
    expect(stats.byIntent).toEqual({
      decide: 3,
      act: 2,
      know: 1,
      track: 1,
      note: 0,
    })
    expect(lastCardActivity).toBe("2026-12-26T12:30:00.000Z")
  })

  test("handles empty rows and unknown legacy status or intent safely", () => {
    const empty = service.aggregateAgentCardStats([])
    expect(empty.stats.total).toBe(0)
    expect(empty.lastCardActivity).toBeNull()

    const legacy = service.aggregateAgentCardStats([
      { source_agent: "atlas", status: "legacy_status", intent: "legacy_intent", count: 2, last_activity: "2026-12-20T00:00:00.000Z" },
    ])
    expect(legacy.stats.total).toBe(2)
    expect(legacy.stats.open).toBe(0)
    expect(legacy.lastCardActivity).toBe("2026-12-20T00:00:00.000Z")
  })
})

describe("GET /api/agents directory stats, scope shape, and owner-only enforcement", () => {
  test("owner receives per-agent stats, wake booleans, key state, createdAt, and explicit scope/capabilities", async () => {
    const setup = db.completeSetup({
      firstName: "Alex",
      lastName: "Rivers",
      agents: [
        { name: "Sage", wakeUrl: "https://relay.example/wake", wakeToken: "cfw_secret_value" },
        { name: "Atlas" },
      ],
    })
    const ownerPrincipal = db.meForKey(setup.ownerToken)!
    const sageAgent = setup.agents.find((a) => a.id === "sage")!
    const sagePrincipal = db.meForKey(sageAgent.token)!

    // Push open decide, responded decide, done act, snoozed overdue act, and track card for Sage.
    service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "sage-open-1",
        intent: "decide",
        title: "Merge Relay PR",
        summary: "Tests green on branch.",
        questions: [{ id: "q1", prompt: "Merge?", options: [{ id: "yes", label: "Merge" }] }],
      }),
    )
    const respondedCard = service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "sage-resp-1",
        intent: "decide",
        title: "Rotate staging secret",
        summary: "Ready for approval.",
        questions: [{ id: "q1", prompt: "Rotate?", options: [{ id: "yes", label: "Rotate" }] }],
      }),
    )
    service.respond(ownerPrincipal, respondedCard.id, [
      { questionId: "q1", prompt: "Rotate?", optionId: "yes", optionLabel: "Rotate" },
    ])
    const doneCard = service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "sage-done-1",
        intent: "act",
        title: "Deploy Northwind patch",
        summary: "Shipped to prod.",
      }),
    )
    service.resolveCard(sagePrincipal, doneCard.id, "Deployed.")

    const overdueSnoozed = service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "sage-snoozed-overdue",
        intent: "act",
        title: "Check backup alert",
        summary: "Backup finished late.",
      }),
    )
    service.snooze(ownerPrincipal, overdueSnoozed.id, "2020-01-01T00:00:00.000Z", "past")

    service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "sage-track-1",
        intent: "track",
        title: "Northwind uptime",
        summary: "99.98% over 30d.",
      }),
    )

    const ownerRes = (await agentsGetHandler(reqEvent("http://localhost/api/agents", { token: setup.ownerToken }))) as Response
    expect(ownerRes.status).toBe(200)
    const list = (await ownerRes.json()) as any[]
    expect(list).toHaveLength(2)

    const sage = list.find((a) => a.id === "sage")
    const atlas = list.find((a) => a.id === "atlas")

    expect(sage.hasWakeUrl).toBe(true)
    expect(sage.hasWakeSecret).toBe(true)
    expect(JSON.stringify(sage)).not.toContain("cfw_secret_value")
    expect(sage.hasKey).toBe(true)
    expect(sage.keyRevoked).toBe(false)
    expect(sage.keyRevokedAt).toBeNull()
    expect(sage.keyPrefix).toMatch(/^cfx_sage_/)
    expect(typeof sage.createdAt).toBe("string")
    expect(typeof sage.lastCardActivity).toBe("string")

    // Overdue snoozed card is swept back to open.
    expect(sage.stats.open).toBe(3)
    expect(sage.stats.responded).toBe(1)
    expect(sage.stats.done).toBe(1)
    expect(sage.stats.snoozed).toBe(0)
    expect(sage.stats.total).toBe(5)
    expect(sage.stats.byIntent.decide).toBe(2)
    expect(sage.stats.byIntent.act).toBe(2)
    expect(sage.stats.byIntent.track).toBe(1)

    // Explicit scope and capabilities derived from actual authz.
    expect(sage.scope).toBe("read-all-write-own")
    expect(Array.isArray(sage.capabilities)).toBe(true)
    const capMap = new Map(sage.capabilities.map((c: any) => [c.id, c.allowed]))
    expect(capMap.get("cards:read_all")).toBe(true)
    expect(capMap.get("cards:push")).toBe(true)
    expect(capMap.get("cards:patch_own")).toBe(true)
    expect(capMap.get("decisions:poll")).toBe(true)
    expect(capMap.get("chat:post")).toBe(true)
    expect(capMap.get("cards:decide")).toBe(false)
    expect(capMap.get("agents:enroll")).toBe(false)
    expect(capMap.get("agents:manage")).toBe(false)

    // Atlas has no cards and no wake URL/secret.
    expect(atlas.hasWakeUrl).toBe(false)
    expect(atlas.hasWakeSecret).toBe(false)
    expect(atlas.stats.total).toBe(0)
    expect(atlas.lastCardActivity).toBeNull()
  })

  test("agent callers keep basic list without owner-only directory fields, and unauthenticated gets 401", async () => {
    const setup = db.completeSetup({
      firstName: "Alex",
      lastName: "Rivers",
      agents: [{ name: "Sage" }],
    })
    const sageToken = setup.agents[0]!.token

    const unauthRes = (await agentsGetHandler(reqEvent("http://localhost/api/agents"))) as Response
    expect(unauthRes.status).toBe(401)

    const agentRes = (await agentsGetHandler(reqEvent("http://localhost/api/agents", { token: sageToken }))) as Response
    expect(agentRes.status).toBe(200)
    const list = (await agentRes.json()) as any[]
    expect(list).toHaveLength(1)
    expect(list[0].id).toBe("sage")
    expect(list[0].stats).toBeUndefined()
    expect(list[0].scope).toBeUndefined()
    expect(list[0].capabilities).toBeUndefined()
    expect(list[0].keyRevoked).toBeUndefined()
    expect(list[0].lastCardActivity).toBeUndefined()
    expect(list[0].createdAt).toBeUndefined()
  })
})

describe("POST /api/agents/{id}/revoke-key", () => {
  test("revoking immediately blocks agent auth without deleting agent or cards, enrollment stays unaffected, and rotate re-issues", async () => {
    const setup = db.completeSetup({
      firstName: "Alex",
      lastName: "Rivers",
      agents: [{ name: "Sage" }],
    })
    const sageToken = setup.agents[0]!.token
    const sagePrincipal = db.meForKey(sageToken)!

    const card = service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "northwind-check",
        intent: "act",
        title: "Verify Northwind deploy",
        summary: "Canary looks healthy.",
      }),
    )

    // Unauthenticated -> 401
    const unauth = (await revokeKeyHandler(
      reqEvent("http://localhost/api/agents/sage/revoke-key", { method: "POST", params: { id: "sage" } }),
    )) as Response
    expect(unauth.status).toBe(401)

    // Agent trying to revoke (even itself) -> 403
    const asAgent = (await revokeKeyHandler(
      reqEvent("http://localhost/api/agents/sage/revoke-key", { method: "POST", token: sageToken, params: { id: "sage" } }),
    )) as Response
    expect(asAgent.status).toBe(403)

    // Unknown agent -> 404
    const unknown = (await revokeKeyHandler(
      reqEvent("http://localhost/api/agents/missing/revoke-key", { method: "POST", token: setup.ownerToken, params: { id: "missing" } }),
    )) as Response
    expect(unknown.status).toBe(404)

    // Owner revokes Sage's key -> 200
    const revokeRes = (await revokeKeyHandler(
      reqEvent("http://localhost/api/agents/sage/revoke-key", { method: "POST", token: setup.ownerToken, params: { id: "sage" } }),
    )) as Response
    expect(revokeRes.status).toBe(200)
    const revokeBody = (await revokeRes.json()) as { agentId: string; revoked: boolean; revokedAt: string; keyPrefix: string }
    expect(revokeBody.agentId).toBe("sage")
    expect(revokeBody.revoked).toBe(true)
    expect(typeof revokeBody.revokedAt).toBe("string")
    expect(revokeBody.keyPrefix).toMatch(/^cfx_sage_/)

    // Old key is immediately rejected (401)
    expect(db.meForKey(sageToken)).toBeNull()
    const blockedCardsRes = (await cardsGetHandler(
      reqEvent("http://localhost/api/cards", { token: sageToken }),
    )) as Response
    expect(blockedCardsRes.status).toBe(401)

    // Owner directory shows revoked state and preserves agent + cards
    const dirAfterRevoke = (await (
      await agentsGetHandler(reqEvent("http://localhost/api/agents", { token: setup.ownerToken }))
    ).json()) as any[]
    const sageDir = dirAfterRevoke.find((a) => a.id === "sage")
    expect(sageDir).toBeDefined()
    expect(sageDir.hasKey).toBe(false)
    expect(sageDir.keyRevoked).toBe(true)
    expect(sageDir.keyRevokedAt).toBe(revokeBody.revokedAt)
    expect(sageDir.online).toBe(false)
    expect(sageDir.stats.total).toBe(1)

    // Idempotent second revoke keeps revokedAt
    const revokeAgain = (await revokeKeyHandler(
      reqEvent("http://localhost/api/agents/sage/revoke-key", { method: "POST", token: setup.ownerToken, params: { id: "sage" } }),
    )) as Response
    expect(revokeAgain.status).toBe(200)
    expect(((await revokeAgain.json()) as any).revokedAt).toBe(revokeBody.revokedAt)

    // Enrollment is unaffected and enrolling with the same name does NOT hijack the revoked agent
    const enrollment = db.createEnrollmentToken()
    const enrollRes = (await enrollHandler(
      reqEvent("http://localhost/api/agents/enroll", {
        method: "POST",
        body: { name: "Sage", enrollmentToken: enrollment.token },
      }),
    )) as Response
    expect(enrollRes.status).toBe(200)
    const enrolled = (await enrollRes.json()) as { id: string; token: string }
    expect(enrolled.id).toBe("sage-2")
    expect(db.meForKey(sageToken)).toBeNull()
    expect(db.meForKey(enrolled.token)?.agentId).toBe("sage-2")

    // Owner rotates Sage's key to re-issue access
    const rotateRes = (await rotateKeyHandler(
      reqEvent("http://localhost/api/agents/sage/key", { method: "POST", token: setup.ownerToken, params: { id: "sage" } }),
    )) as Response
    expect(rotateRes.status).toBe(200)
    const { token: newToken } = (await rotateRes.json()) as { agentId: string; token: string }
    expect(newToken).toMatch(/^cfx_sage_/)
    expect(newToken).not.toBe(sageToken)

    // Old revoked key still fails, new key works and sees preserved card
    expect(db.meForKey(sageToken)).toBeNull()
    const cardsWithNewKey = (await cardsGetHandler(
      reqEvent("http://localhost/api/cards", { token: newToken }),
    )) as Response
    expect(cardsWithNewKey.status).toBe(200)
    const cards = (await cardsWithNewKey.json()) as { id: string }[]
    expect(cards.map((c) => c.id)).toContain(card.id)

    // Owner directory reflects active key again
    const dirAfterRotate = (await (
      await agentsGetHandler(reqEvent("http://localhost/api/agents", { token: setup.ownerToken }))
    ).json()) as any[]
    const sageActive = dirAfterRotate.find((a) => a.id === "sage")
    expect(sageActive.hasKey).toBe(true)
    expect(sageActive.keyRevoked).toBe(false)
    expect(sageActive.keyRevokedAt).toBeNull()
  })

  test("revoking a keyless agent returns 409", async () => {
    const setup = db.completeSetup({ firstName: "Alex", lastName: "Rivers" })
    const rawDb = db.ensureMigrated()
    const now = new Date().toISOString()
    rawDb
      .prepare("INSERT INTO agents (id, name, description, key_prefix, last_seen, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run("wren", "Wren", "Reviewer.", "", now, now)

    const res = (await revokeKeyHandler(
      reqEvent("http://localhost/api/agents/wren/revoke-key", { method: "POST", token: setup.ownerToken, params: { id: "wren" } }),
    )) as Response
    expect(res.status).toBe(409)
  })
})

describe("schema v10 migration", () => {
  test("DB_SCHEMA_VERSION is at least 10 and upgrades cleanly and idempotently from v6 through v9", () => {
    expect(db.DB_SCHEMA_VERSION).toBeGreaterThanOrEqual(10)
    const setup = db.completeSetup({
      firstName: "Alex",
      lastName: "Rivers",
      agents: [{ name: "Sage" }],
    })
    const sageToken = setup.agents[0]!.token

    for (const fromVersion of [6, 7, 8, 9] as const) {
      const conn = db.ensureMigrated()
      // Rebuild api_keys without revoked_at to simulate pre-v10 schema while preserving existing keys.
      conn.exec("PRAGMA foreign_keys = OFF")
      conn.exec(`
        CREATE TABLE api_keys_legacy (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          principal_type TEXT NOT NULL CHECK (principal_type IN ('owner','agent')),
          principal_id TEXT NOT NULL,
          key_prefix TEXT NOT NULL,
          key_hash TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL,
          last_used_at TEXT
        );
        INSERT INTO api_keys_legacy (id, principal_type, principal_id, key_prefix, key_hash, created_at, last_used_at)
          SELECT id, principal_type, principal_id, key_prefix, key_hash, created_at, last_used_at FROM api_keys;
        DROP TABLE api_keys;
        ALTER TABLE api_keys_legacy RENAME TO api_keys;
        CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);
      `)
      conn.exec("PRAGMA foreign_keys = ON")

      if (fromVersion <= 8) {
        conn.exec("DROP TRIGGER IF EXISTS trg_cards_fts_delete")
        conn.exec("DROP TABLE IF EXISTS cards_fts")
        conn.prepare("DELETE FROM meta WHERE key = 'fts_backfill_v1'").run()
      }
      if (fromVersion <= 7) {
        conn.exec("DROP TABLE IF EXISTS webhook_deliveries")
        conn.exec("DROP TABLE IF EXISTS webhooks")
      }
      if (fromVersion <= 6) {
        conn.exec("DROP TABLE IF EXISTS block_submissions")
      }
      conn.prepare("UPDATE meta SET value = ? WHERE key = 'schema_version'").run(String(fromVersion))

      db.resetDbForTest()
      const upgraded = db.ensureMigrated()
      const tables = new Set(
        (upgraded.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
          (r) => r.name,
        ),
      )
      expect(tables.has("block_submissions")).toBe(true)
      expect(tables.has("webhooks")).toBe(true)
      expect(tables.has("webhook_deliveries")).toBe(true)
      expect(tables.has("cards_fts")).toBe(true)

      const keyCols = (upgraded.prepare("PRAGMA table_info(api_keys)").all() as { name: string }[]).map((c) => c.name)
      expect(keyCols).toContain("revoked_at")

      const versionRow = upgraded
        .prepare("SELECT value FROM meta WHERE key = 'schema_version'")
        .get() as { value: string }
      expect(versionRow.value).toBe(String(db.DB_SCHEMA_VERSION))

      // Existing key still authenticates after upgrade.
      expect(db.meForKey(sageToken)?.agentId).toBe("sage")
    }

    // Re-running migration at current version is idempotent.
    db.resetDbForTest()
    const rerun = db.ensureMigrated()
    const versionAfterRerun = rerun
      .prepare("SELECT value FROM meta WHERE key = 'schema_version'")
      .get() as { value: string }
    expect(versionAfterRerun.value).toBe(String(db.DB_SCHEMA_VERSION))
  })
})
