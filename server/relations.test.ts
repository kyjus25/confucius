import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DB_SCHEMA_VERSION, ensureMigrated, resetDbForTest, type Principal } from "./db"
import { getCardFor, listCardsFor, patchCard, postChat, pushCard, resolveCard } from "./service"
import { validatePatch, validatePush } from "./validate"
import { isCardBlocked } from "../src/lib/relations"

const owner: Principal = { id: "owner", name: "Alex Rivers", role: "owner", agentId: "owner" }
const sage: Principal = { id: "sage", name: "Sage", role: "agent", agentId: "sage" }
const atlas: Principal = { id: "atlas", name: "Atlas", role: "agent", agentId: "atlas" }

let tmpDir: string | undefined
let origDbPath: string | undefined
let origDataDir: string | undefined
let origSeedDemo: string | undefined

function seedAgents() {
  const db = ensureMigrated()
  const now = new Date().toISOString()
  for (const [id, name] of [
    ["sage", "Sage"],
    ["atlas", "Atlas"],
  ] as const) {
    db.prepare("INSERT OR IGNORE INTO agents (id, name, description, created_at) VALUES (?, ?, '', ?)").run(id, name, now)
  }
}

beforeEach(() => {
  resetDbForTest()
  origDbPath = process.env.CONFUCIUS_DB_PATH
  origDataDir = process.env.DATA_DIR
  origSeedDemo = process.env.CONFUCIUS_SEED_DEMO
  tmpDir = mkdtempSync(join(tmpdir(), "confucius-rel-"))
  process.env.CONFUCIUS_DB_PATH = join(tmpDir, "test.db")
  process.env.DATA_DIR = tmpDir
  process.env.CONFUCIUS_SEED_DEMO = "0"
  seedAgents()
})

afterEach(() => {
  resetDbForTest()
  if (origDbPath === undefined) delete process.env.CONFUCIUS_DB_PATH
  else process.env.CONFUCIUS_DB_PATH = origDbPath
  if (origDataDir === undefined) delete process.env.DATA_DIR
  else process.env.DATA_DIR = origDataDir
  if (origSeedDemo === undefined) delete process.env.CONFUCIUS_SEED_DEMO
  else process.env.CONFUCIUS_SEED_DEMO = origSeedDemo
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true })
  tmpDir = undefined
})

describe("card relations persistence, inverses, and scoping", () => {
  test("computes inverse edges at read time and does not persist derived edges to the target row", () => {
    const blocker = pushCard(
      sage,
      validatePush({
        dedupe_key: "northwind-mig",
        title: "Run Northwind DB migration",
        summary: "Adds index before API deploy.",
      }),
    )
    const deploy = pushCard(
      sage,
      validatePush({
        dedupe_key: "northwind-deploy",
        title: "Deploy Northwind API",
        summary: "Blocked until migration finishes.",
        relations: [{ card_id: blocker.id, kind: "blocked_by" }],
      }),
    )

    expect(deploy.relations).toEqual([{ card_id: blocker.id, kind: "blocked_by" }])
    expect(deploy.relation_targets?.[blocker.id]).toMatchObject({
      id: blocker.id,
      title: "Run Northwind DB migration",
      status: "open",
    })
    expect(isCardBlocked(deploy)).toBe(true)

    // Reading blocker derives blocks -> deploy even though blocker declared no relations.
    const fetchedBlocker = getCardFor(owner, blocker.id)
    expect(fetchedBlocker.relations).toEqual([{ card_id: deploy.id, kind: "blocks", derived: true }])
    expect(fetchedBlocker.relation_targets?.[deploy.id]?.title).toBe("Deploy Northwind API")

    // Mutating blocker (e.g. posting chat) must NOT bake the derived edge into blocker's DB column.
    postChat(owner, blocker.id, "Checking progress")
    const rawRow = ensureMigrated().prepare("SELECT relations FROM cards WHERE id = ?").get(blocker.id) as {
      relations: string
    }
    expect(JSON.parse(rawRow.relations)).toEqual([])

    // Clearing relations on deploy removes the derived edge on blocker.
    patchCard(sage, deploy.id, validatePatch({ relations: [] }, deploy.id))
    expect(getCardFor(owner, blocker.id).relations).toEqual([])
  })

  test("rejects self-relations on both PATCH and update-in-place POST", () => {
    const card = pushCard(
      sage,
      validatePush({
        dedupe_key: "self-check",
        title: "Self relation guard",
        summary: "Must reject pointing to itself.",
      }),
    )

    expect(() =>
      patchCard(sage, card.id, validatePatch({ relations: [{ card_id: card.id, kind: "blocked_by" }] })),
    ).toThrow(/cannot relate to itself/i)

    expect(() =>
      pushCard(
        sage,
        validatePush({
          dedupe_key: "self-check",
          title: "Self relation guard",
          summary: "Update with self relation.",
          relations: [{ card_id: card.id, kind: "related" }],
        }),
      ),
    ).toThrow(/cannot relate to itself/i)
  })

  test("allows unknown target ids and reflects blocker resolution in blocked state", () => {
    const blocker = pushCard(
      sage,
      validatePush({
        dedupe_key: "b-open",
        title: "Verify backup checksum",
        summary: "Checksum pass required first.",
      }),
    )
    const dependent = pushCard(
      sage,
      validatePush({
        dedupe_key: "d-wait",
        title: "Cut over relay node",
        summary: "Waits on checksum and an unpushed card.",
        relations: [
          { card_id: blocker.id, kind: "blocked_by" },
          { card_id: "unpushed-future-card", kind: "blocked_by" },
        ],
      }),
    )

    expect(dependent.relations).toHaveLength(2)
    expect(dependent.relation_targets?.[blocker.id]?.status).toBe("open")
    expect(dependent.relation_targets?.["unpushed-future-card"]).toBeUndefined()
    expect(isCardBlocked(dependent)).toBe(true)

    // Resolving the open blocker clears the blocked state (missing target does not block).
    resolveCard(sage, blocker.id, "Checksum matched")
    const refreshed = getCardFor(owner, dependent.id)
    expect(refreshed.relation_targets?.[blocker.id]?.status).toBe("resolved")
    expect(isCardBlocked(refreshed)).toBe(false)
  })

  test("resolves cross-agent relation targets and derived inverses for both owner and agents", () => {
    const atlasCard = pushCard(
      atlas,
      validatePush({
        dedupe_key: "atlas-audit",
        title: "Atlas security sign-off",
        summary: "Review auth changes.",
      }),
    )
    const sagePeer = pushCard(
      sage,
      validatePush({
        dedupe_key: "sage-notes",
        title: "Sage release notes",
        summary: "Draft changelog.",
      }),
    )
    const sageMain = pushCard(
      sage,
      validatePush({
        dedupe_key: "sage-release",
        title: "Sage production rollout",
        summary: "Depends on Atlas sign-off.",
        relations: [
          { card_id: atlasCard.id, kind: "blocked_by" },
          { card_id: sagePeer.id, kind: "related" },
        ],
      }),
    )

    // Owner sees full cross-agent graph.
    const ownerCards = listCardsFor(owner, {})
    const ownerSageMain = ownerCards.find((c) => c.id === sageMain.id)!
    const ownerAtlas = ownerCards.find((c) => c.id === atlasCard.id)!
    expect(ownerSageMain.relation_targets?.[atlasCard.id]?.title).toBe("Atlas security sign-off")
    expect(ownerSageMain.relation_targets?.[sagePeer.id]?.title).toBe("Sage release notes")
    expect(ownerAtlas.relations).toEqual([{ card_id: sageMain.id, kind: "blocks", derived: true }])
    expect(ownerAtlas.relation_targets?.[sageMain.id]?.title).toBe("Sage production rollout")

    // Sage also sees cross-agent target summaries (all cards are readable by authenticated agents).
    const sageView = getCardFor(sage, sageMain.id)
    expect(sageView.relations).toEqual([
      { card_id: atlasCard.id, kind: "blocked_by" },
      { card_id: sagePeer.id, kind: "related" },
    ])
    expect(sageView.relation_targets?.[sagePeer.id]?.title).toBe("Sage release notes")
    expect(sageView.relation_targets?.[atlasCard.id]?.title).toBe("Atlas security sign-off")

    // Atlas sees derived inverse pointing at Sage's card as well as its summary.
    const atlasView = getCardFor(atlas, atlasCard.id)
    expect(atlasView.relations).toEqual([{ card_id: sageMain.id, kind: "blocks", derived: true }])
    expect(atlasView.relation_targets?.[sageMain.id]?.title).toBe("Sage production rollout")
  })

  test("migrates a legacy v6 cards table without relations column to schema v12", () => {
    resetDbForTest()
    const legacyPath = join(tmpDir!, "legacy-v6.db")
    const raw = new Database(legacyPath, { create: true })
    raw.exec(`
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO meta (key, value) VALUES ('schema_version', '6');
      CREATE TABLE cards (
        id TEXT PRIMARY KEY,
        schema_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        expires_at TEXT,
        deadline TEXT,
        source_agent TEXT NOT NULL,
        intent TEXT NOT NULL,
        title TEXT NOT NULL,
        short_title TEXT,
        summary TEXT NOT NULL,
        recommendation TEXT,
        waiting_on TEXT,
        urgency TEXT NOT NULL DEFAULT 'today',
        tags TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'open',
        snoozed_until TEXT,
        dedupe_key TEXT NOT NULL,
        change_note TEXT,
        links TEXT NOT NULL DEFAULT '[]',
        relates_to TEXT NOT NULL DEFAULT '[]',
        components TEXT NOT NULL DEFAULT '[]',
        questions TEXT NOT NULL DEFAULT '[]',
        provenance TEXT NOT NULL DEFAULT '{}',
        history_summary TEXT NOT NULL DEFAULT '[]',
        resolution TEXT,
        UNIQUE (source_agent, dedupe_key)
      );
      INSERT INTO cards (id, created_at, updated_at, source_agent, intent, title, summary, dedupe_key)
      VALUES ('legacy-1', '2026-12-20T00:00:00Z', '2026-12-20T00:00:00Z', 'sage', 'decide', 'Legacy card', 'Short summary', 'legacy-1');
    `)
    raw.close()

    process.env.CONFUCIUS_DB_PATH = legacyPath
    const migrated = ensureMigrated()
    const cols = (migrated.prepare("PRAGMA table_info(cards)").all() as { name: string }[]).map((c) => c.name)
    expect(cols).toContain("relations")
    expect(DB_SCHEMA_VERSION).toBeGreaterThanOrEqual(12)
    const versionRow = migrated.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as {
      value: string
    }
    expect(versionRow.value).toBe(String(DB_SCHEMA_VERSION))
    const legacyCard = getCardFor(owner, "legacy-1")
    expect(legacyCard.relations).toEqual([])
    expect(legacyCard.relation_targets).toEqual({})
  })

  test("upgrades a v11 database in place to v12, preserves idempotency_keys and v11 data, and is idempotent on re-run", () => {
    resetDbForTest()
    const v11Path = join(tmpDir!, "upgrade-v11.db")
    const raw = new Database(v11Path, { create: true })
    raw.exec(`
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO meta (key, value) VALUES ('schema_version', '11');
      CREATE TABLE agents (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        owner TEXT,
        key_prefix TEXT NOT NULL DEFAULT '',
        pfp_path TEXT,
        wake_url TEXT,
        wake_token TEXT,
        last_seen TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO agents (id, name, description, created_at)
      VALUES ('sage', 'Sage', 'Release agent', '2026-12-26T00:00:00Z');
      CREATE TABLE cards (
        id TEXT PRIMARY KEY,
        schema_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        expires_at TEXT,
        deadline TEXT,
        source_agent TEXT NOT NULL,
        intent TEXT NOT NULL,
        title TEXT NOT NULL,
        short_title TEXT,
        summary TEXT NOT NULL,
        recommendation TEXT,
        waiting_on TEXT,
        urgency TEXT NOT NULL DEFAULT 'today',
        tags TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'open',
        snoozed_until TEXT,
        dedupe_key TEXT NOT NULL,
        change_note TEXT,
        links TEXT NOT NULL DEFAULT '[]',
        relates_to TEXT NOT NULL DEFAULT '[]',
        components TEXT NOT NULL DEFAULT '[]',
        questions TEXT NOT NULL DEFAULT '[]',
        provenance TEXT NOT NULL DEFAULT '{}',
        history_summary TEXT NOT NULL DEFAULT '[]',
        resolution TEXT,
        UNIQUE (source_agent, dedupe_key)
      );
      INSERT INTO cards (id, created_at, updated_at, source_agent, intent, title, summary, dedupe_key)
      VALUES ('v11-card-1', '2026-12-26T10:00:00Z', '2026-12-26T10:00:00Z', 'sage', 'decide', 'Existing v11 card', 'Still open', 'v11-card-1');
      CREATE TABLE idempotency_keys (
        principal_id TEXT NOT NULL,
        scope TEXT NOT NULL,
        key TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        response_json TEXT NOT NULL,
        status INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (principal_id, scope, key)
      );
      INSERT INTO idempotency_keys (principal_id, scope, key, payload_hash, response_json, status, created_at)
      VALUES ('sage', 'cards:create', 'idem-v11-preserved', 'hash-abc', '{"id":"v11-card-1"}', 200, '2026-12-26T10:00:00Z');
    `)
    raw.close()

    process.env.CONFUCIUS_DB_PATH = v11Path
    const migrated = ensureMigrated()
    const cols = (migrated.prepare("PRAGMA table_info(cards)").all() as { name: string }[]).map((c) => c.name)
    expect(cols).toContain("relations")
    expect(DB_SCHEMA_VERSION).toBeGreaterThanOrEqual(12)
    const versionRow = migrated.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as {
      value: string
    }
    expect(versionRow.value).toBe(String(DB_SCHEMA_VERSION))

    // Existing v11 card, agent, and idempotency_keys rows survive intact.
    const existingCard = getCardFor(owner, "v11-card-1")
    expect(existingCard.title).toBe("Existing v11 card")
    expect(existingCard.relations).toEqual([])
    expect(existingCard.relation_targets).toEqual({})

    const keptIdem = migrated
      .prepare("SELECT key, payload_hash, response_json FROM idempotency_keys WHERE key = 'idem-v11-preserved'")
      .get() as { key: string; payload_hash: string; response_json: string } | null
    expect(keptIdem).toEqual({
      key: "idem-v11-preserved",
      payload_hash: "hash-abc",
      response_json: '{"id":"v11-card-1"}',
    })

    // Write a relation and verify re-running migration at v12 is idempotent and preserves both.
    patchCard(owner, "v11-card-1", validatePatch({ relations: [{ card_id: "card-upstream", kind: "blocked_by" }] }, "v11-card-1"))
    resetDbForTest()
    const rerun = ensureMigrated()
    const versionAfterRerun = rerun.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as {
      value: string
    }
    expect(versionAfterRerun.value).toBe(String(DB_SCHEMA_VERSION))
    const rerunCard = getCardFor(owner, "v11-card-1")
    expect(rerunCard.relations).toEqual([{ card_id: "card-upstream", kind: "blocked_by" }])
    const rerunIdem = rerun
      .prepare("SELECT key FROM idempotency_keys WHERE key = 'idem-v11-preserved'")
      .get() as { key: string } | null
    expect(rerunIdem?.key).toBe("idem-v11-preserved")
  })
})
