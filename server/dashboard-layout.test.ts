import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DB_SCHEMA_VERSION, ensureMigrated, resetDbForTest, type Principal } from "./db"
import { AGENT_GUIDE } from "./guide"
import { schemaDocument } from "./schema"
import { getCardFor, listCardsFor, patchCard, pushCard, resolveCard } from "./service"
import { validateDashboardLayout, validatePatch, validatePush } from "./validate"
import { exportJsonBackup } from "./backup"

const owner: Principal = { id: "owner", name: "Justin", role: "owner", agentId: "owner" }
const sage: Principal = { id: "sage", name: "Sage", role: "agent", agentId: "sage" }

let tmpDir: string | undefined
let prevDbPath: string | undefined
let prevSeedDemo: string | undefined

function setupDb() {
  resetDbForTest()
  tmpDir = mkdtempSync(join(tmpdir(), "confucius-dashboard-layout-"))
  process.env.CONFUCIUS_DB_PATH = join(tmpDir, "test.db")
  process.env.CONFUCIUS_SEED_DEMO = "0"
  const db = ensureMigrated()
  const now = new Date().toISOString()
  db.prepare("INSERT OR IGNORE INTO agents (id, name, description, created_at) VALUES (?, ?, ?, ?)").run(
    "sage",
    "Sage",
    "Primary agent",
    now,
  )
  return db
}

beforeEach(() => {
  prevDbPath = process.env.CONFUCIUS_DB_PATH
  prevSeedDemo = process.env.CONFUCIUS_SEED_DEMO
})

afterEach(() => {
  resetDbForTest()
  if (prevDbPath === undefined) delete process.env.CONFUCIUS_DB_PATH
  else process.env.CONFUCIUS_DB_PATH = prevDbPath
  if (prevSeedDemo === undefined) delete process.env.CONFUCIUS_SEED_DEMO
  else process.env.CONFUCIUS_SEED_DEMO = prevSeedDemo
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true })
  tmpDir = undefined
})

describe("validateDashboardLayout", () => {
  test("accepts valid spans, widgets, order, partial objects, and null clear", () => {
    expect(validateDashboardLayout(undefined)).toBeUndefined()
    expect(validateDashboardLayout(null)).toBeNull()
    expect(validateDashboardLayout({ span: "full", widget: "chart", order: 1 })).toEqual({
      span: "full",
      widget: "chart",
      order: 1,
    })
    expect(validateDashboardLayout({ span: "two-thirds" })).toEqual({ span: "two-thirds" })
    expect(validateDashboardLayout({ span: "half", widget: "timeline" })).toEqual({ span: "half", widget: "timeline" })
    expect(validateDashboardLayout({ span: "third", widget: "stat", order: -10 })).toEqual({
      span: "third",
      widget: "stat",
      order: -10,
    })
    expect(validateDashboardLayout({ widget: "agenda" })).toEqual({ widget: "agenda" })
    expect(validateDashboardLayout({ widget: "standard", order: 0 })).toEqual({ widget: "standard", order: 0 })
    expect(validateDashboardLayout({ section: "Money" })).toEqual({ section: "Money" })
    expect(validateDashboardLayout({ section: "  Health  ", span: "third", widget: "stat", order: 1 })).toEqual({
      section: "Health",
      span: "third",
      widget: "stat",
      order: 1,
    })
    expect(validateDashboardLayout({ section: "A".repeat(24) })).toEqual({ section: "A".repeat(24) })
    expect(validateDashboardLayout({ span: "third", section: null })).toEqual({ span: "third" })
  })

  test("rejects invalid shapes, unknown keys, bad enums, empty object, bad section, and out-of-range order", () => {
    expect(() => validateDashboardLayout("full")).toThrow(/must be an object/i)
    expect(() => validateDashboardLayout([])).toThrow(/must be an object/i)
    expect(() => validateDashboardLayout({})).toThrow(/at least one of: section, span, widget, order/i)
    expect(() => validateDashboardLayout({ section: null })).toThrow(/at least one of: section, span, widget, order/i)
    expect(() => validateDashboardLayout({ section: "" })).toThrow(/dashboard\.section must be a non-empty string/)
    expect(() => validateDashboardLayout({ section: "   " })).toThrow(/dashboard\.section must be a non-empty string/)
    expect(() => validateDashboardLayout({ section: 42 })).toThrow(/dashboard\.section must be a non-empty string/)
    expect(() => validateDashboardLayout({ section: true })).toThrow(/dashboard\.section must be a non-empty string/)
    expect(() => validateDashboardLayout({ section: ["Money"] })).toThrow(/dashboard\.section must be a non-empty string/)
    expect(() => validateDashboardLayout({ section: "Money\nLine" })).toThrow(/single-line string/i)
    expect(() => validateDashboardLayout({ section: "A".repeat(25) })).toThrow(/at most 24 characters/i)
    expect(() => validateDashboardLayout({ span: "quarter" })).toThrow(/dashboard\.span must be one of: full, two-thirds, half, third/)
    expect(() => validateDashboardLayout({ widget: "gauge" })).toThrow(/dashboard\.widget must be one of: chart, stat, timeline, agenda, standard/)
    expect(() => validateDashboardLayout({ span: "full", extra: true })).toThrow(/unknown field/i)
    expect(() => validateDashboardLayout({ order: 1.5 })).toThrow(/integer between -1000 and 1000/i)
    expect(() => validateDashboardLayout({ order: 2000 })).toThrow(/integer between -1000 and 1000/i)
  })
})

describe("dashboard layout persistence, patch, backup, and v12 -> v13 migration", () => {
  test("persists, updates, clears dashboard layout on push/patch and preserves frozen card rejection", () => {
    setupDb()

    const created = pushCard(
      sage,
      validatePush({
        dedupe_key: "daily-calories",
        intent: "track",
        title: "Daily calories",
        summary: "2,140 kcal average over 14 days.",
        dashboard: { section: "  Health  ", span: "full", widget: "chart", order: 1 },
        components: [
          {
            type: "chart",
            variant: "line",
            x: "day",
            goal: 2300,
            unit: "kcal",
            series: [{ key: "kcal", label: "Calories" }],
            data: [{ day: "Mon", kcal: 2140 }],
          },
        ],
      }),
    )
    expect(created.dashboard).toEqual({ section: "Health", span: "full", widget: "chart", order: 1 })
    expect(getCardFor(owner, created.id).dashboard).toEqual({ section: "Health", span: "full", widget: "chart", order: 1 })

    // Re-push without dashboard keeps existing dashboard layout including section.
    const untouched = pushCard(
      sage,
      validatePush({
        dedupe_key: "daily-calories",
        intent: "track",
        title: "Daily calories",
        summary: "2,120 kcal average over 14 days.",
        change_note: "Logged dinner",
      }),
    )
    expect(untouched.dashboard).toEqual({ section: "Health", span: "full", widget: "chart", order: 1 })

    // Patch dashboard to a new layout and section.
    const patched = patchCard(
      sage,
      created.id,
      validatePatch({ dashboard: { section: "Money", span: "two-thirds", widget: "chart" }, change_note: "Resize widget" }),
    )
    expect(patched.dashboard).toEqual({ section: "Money", span: "two-thirds", widget: "chart" })

    // Export JSON backup preserves dashboard column including section.
    const backup = exportJsonBackup()
    const row = backup.tables.cards.find((c) => c.id === created.id)
    expect(row?.dashboard).toBe(JSON.stringify({ section: "Money", span: "two-thirds", widget: "chart" }))

    // Patch with null clears layout back to auto-inference.
    const cleared = patchCard(sage, created.id, validatePatch({ dashboard: null, change_note: "Auto layout" }))
    expect(cleared.dashboard).toBeUndefined()
    expect(listCardsFor(owner, { intent: "track" })[0].dashboard).toBeUndefined()

    // Frozen card still rejects PATCH.
    resolveCard(sage, created.id, "Retired tracker")
    expect(() => patchCard(sage, created.id, validatePatch({ dashboard: { span: "half" } }))).toThrow(/frozen/i)
  })

  test("upgrades a v12 database in place to v13, adds dashboard column, and preserves existing cards", () => {
    resetDbForTest()
    tmpDir = mkdtempSync(join(tmpdir(), "confucius-migrate-v13-"))
    const v12Path = join(tmpDir, "v12.db")
    const raw = new Database(v12Path, { create: true })
    raw.exec(`
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO meta (key, value) VALUES ('schema_version', '12');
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
      VALUES ('sage', 'Sage', 'Primary', '2026-12-26T00:00:00Z');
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
        relations TEXT NOT NULL DEFAULT '[]',
        components TEXT NOT NULL DEFAULT '[]',
        questions TEXT NOT NULL DEFAULT '[]',
        provenance TEXT NOT NULL DEFAULT '{}',
        history_summary TEXT NOT NULL DEFAULT '[]',
        resolution TEXT,
        UNIQUE (source_agent, dedupe_key)
      );
      INSERT INTO cards (id, created_at, updated_at, source_agent, intent, title, summary, dedupe_key)
      VALUES ('v12-track-1', '2026-12-26T10:00:00Z', '2026-12-26T10:00:00Z', 'sage', 'track', 'Weight trend', 'Down 6.8 lb.', 'weight-trend');
    `)
    raw.close()

    process.env.CONFUCIUS_DB_PATH = v12Path
    const migrated = ensureMigrated()
    const cols = (migrated.prepare("PRAGMA table_info(cards)").all() as { name: string }[]).map((c) => c.name)
    expect(cols).toContain("dashboard")
    expect(DB_SCHEMA_VERSION).toBe(13)
    const versionRow = migrated.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string }
    expect(versionRow.value).toBe("13")

    const preserved = getCardFor(owner, "v12-track-1")
    expect(preserved.title).toBe("Weight trend")
    expect(preserved.dashboard).toBeUndefined()

    // Idempotent re-run on already-v13 DB.
    resetDbForTest()
    const rerun = ensureMigrated()
    expect((rerun.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string }).value).toBe("13")
  })
})

describe("guide and schema documentation", () => {
  test("documents dashboard widget layout, composition steering, chip/tag discipline, and today-only Your day rules", () => {
    const guide = AGENT_GUIDE
    expect(guide).toContain("Dashboard widgets and layout")
    expect(guide).toContain("Your day\" is strictly for today")
    expect(guide).toContain("\"dedupe_key\": \"daily-calories\"")
    expect(guide).toContain("\"dedupe_key\": \"weight-trend\"")
    expect(guide).toContain("\"span\": \"full\"")
    expect(guide).toContain("\"span\": \"two-thirds\"")
    expect(guide).toContain("\"span\": \"third\"")
    expect(guide).toContain("Composition guidance")
    expect(guide).toContain("Prefer stat cards")
    expect(guide).toContain("Steer away from chips, tags, and `badge_row` on faces")
    expect(guide).toContain("Move detail into `accordion`, do not delete it")
    expect(guide).toContain("Best recent day")
    expect(guide).not.toContain('"label": "main green"')
    expect(guide).not.toContain('"label": "6m 14s"')
    expect(guide).not.toContain("\u2014")
    expect(guide).toContain("Use timelines sparingly")
    expect(guide).toContain("Agenda only when dates matter")
    expect(guide).toContain("There is no quarter span")
    expect(guide).not.toContain("`half` + `half` timelines")
    expect(guide).toContain("Dashboard section tabs (optional)")
    expect(guide).toContain("No section = unsectioned")
    expect(guide).toContain("**Symmetry: rows must resolve.**")
    expect(guide).toContain("every tab name is whatever you choose")
    expect(guide).toContain("Keep tabs broad, never per-card or per-topic")
    expect(guide).toContain("Only create a section when there is enough to fill it")
    expect(guide).toContain('"section": "Money"')
    expect(schemaDocument.card.fields.dashboard).toContain("two-thirds")
    expect(schemaDocument.card.fields.dashboard).toContain("section")
  })
})
