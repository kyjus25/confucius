import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DB_SCHEMA_VERSION, ensureMigrated, resetDbForTest, type Principal } from "./db"
import { ApiError } from "./errors"
import * as service from "./service"
import { deleteCard, persistCard } from "./store"
import { validateSearchParams } from "./validate"
import type { Card } from "../src/lib/types"

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse("2026-12-26T18:00:00.000Z")

const owner: Principal = { id: "owner", name: "Alex Rivers", role: "owner", agentId: "owner" }
const sagePrincipal: Principal = { id: "sage", name: "Sage", role: "agent", agentId: "sage" }
const atlasPrincipal: Principal = { id: "atlas", name: "Atlas", role: "agent", agentId: "atlas" }

let tempDir: string | undefined
let origDbPath: string | undefined

function makeCard(overrides: Partial<Card> & { id: string; dedupe_key: string; title: string }): Card {
  const created = overrides.created_at ?? new Date(NOW - 2 * 60 * 60 * 1000).toISOString()
  return {
    schema_version: 1,
    created_at: created,
    updated_at: overrides.updated_at ?? created,
    events: [],
    source_agent: "sage",
    intent: "decide",
    short_title: undefined,
    summary: "Default summary for Relay card.",
    urgency: "normal",
    tags: [],
    status: "open",
    links: [],
    relates_to: [],
    relations: [],
    components: [],
    questions: [],
    responses: [],
    provenance: { basis: "Relay check", infoAge: created, confidence: "high" },
    history: [{ at: created, who: "sage", kind: "created", note: "Card created" }],
    history_summary: [],
    chat: [],
    attachments: [],
    ...overrides,
  }
}

beforeEach(() => {
  origDbPath = process.env.CONFUCIUS_DB_PATH
  tempDir = mkdtempSync(join(tmpdir(), "confucius-search-test-"))
  process.env.CONFUCIUS_DB_PATH = join(tempDir, "test.db")
  resetDbForTest()
  ensureMigrated()
})

afterEach(() => {
  resetDbForTest()
  if (origDbPath === undefined) delete process.env.CONFUCIUS_DB_PATH
  else process.env.CONFUCIUS_DB_PATH = origDbPath
  if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  tempDir = undefined
})

describe("search service (FTS5 + filters + auth)", () => {
  test("matches across title, short_title, summary, tags, components, chat, and history", () => {
    persistCard(
      makeCard({
        id: "c-title",
        dedupe_key: "k-title",
        title: "Northwind quarterly budget review",
        summary: "Short summary.",
      }),
    )
    persistCard(
      makeCard({
        id: "c-short",
        dedupe_key: "k-short",
        title: "Infrastructure checklist",
        short_title: "Zephyr cluster",
        summary: "Cluster health check.",
      }),
    )
    persistCard(
      makeCard({
        id: "c-summary",
        dedupe_key: "k-summary",
        title: "Vendor invoice",
        summary: "Renewal quote for Meridian hosting arrived.",
      }),
    )
    persistCard(
      makeCard({
        id: "c-tags",
        dedupe_key: "k-tags",
        title: "Deploy window",
        summary: "Standard release plan.",
        tags: ["canary", "storefront"],
      }),
    )
    persistCard(
      makeCard({
        id: "c-components",
        dedupe_key: "k-components",
        title: "E2E suite report",
        summary: "One flaky spec remains.",
        components: [
          {
            type: "accordion",
            items: [
              {
                title: "Root cause",
                body: "Worker pool hit **deadlock** in `postgres-pool`.",
                blocks: [
                  {
                    type: "key_points",
                    title: "Takeaways",
                    items: ["Isolated fixture solved checkout race"],
                  },
                ],
              },
            ],
          },
        ],
      }),
    )
    persistCard(
      makeCard({
        id: "c-chat",
        dedupe_key: "k-chat",
        title: "Onboarding flow",
        summary: "Waiting on feedback.",
        chat: [
          {
            id: "msg-1",
            at: new Date(NOW - 60_000).toISOString(),
            from: "owner",
            body: "Can we verify the lighthouse score before launch?",
          },
        ],
      }),
    )
    persistCard(
      makeCard({
        id: "c-history",
        dedupe_key: "k-history",
        title: "DNS migration",
        summary: "Records queued.",
        history: [
          {
            at: new Date(NOW - 60_000).toISOString(),
            who: "sage",
            kind: "updated",
            note: "Propagated TXT record to cloudflare zone",
          },
        ],
      }),
    )

    const checkField = (q: string, expectedId: string, expectedField: string) => {
      const res = service.searchCardsFor(owner, validateSearchParams({ q }), NOW)
      expect(res.results.map((r) => r.card.id)).toEqual([expectedId])
      expect(res.results[0].matched_in).toContain(expectedField as never)
    }

    checkField("Northwind", "c-title", "title")
    checkField("Zephyr", "c-short", "title")
    checkField("Meridian", "c-summary", "summary")
    checkField("storefront", "c-tags", "tags")
    checkField("deadlock", "c-components", "components")
    checkField("fixture", "c-components", "components")
    checkField("lighthouse", "c-chat", "chat")
    checkField("cloudflare", "c-history", "history")
  })

  test("enforces tokenized AND across fields and safely handles punctuation and FTS keywords", () => {
    persistCard(
      makeCard({
        id: "c-both",
        dedupe_key: "k-both",
        title: "Relay PR-412 merge hold",
        summary: "Waiting for auth/refresh-token fix.",
        chat: [{ id: "m1", at: new Date(NOW).toISOString(), from: "sage", body: "NOT OR AND syntax check" }],
      }),
    )
    persistCard(
      makeCard({
        id: "c-one",
        dedupe_key: "k-one",
        title: "Relay status update",
        summary: "No merge issues.",
      }),
    )

    const both = service.searchCardsFor(owner, validateSearchParams({ q: "relay refresh-token" }), NOW)
    expect(both.results.map((r) => r.card.id)).toEqual(["c-both"])

    const special = service.searchCardsFor(owner, validateSearchParams({ q: 'PR-412 "NOT" OR AND' }), NOW)
    expect(special.results.map((r) => r.card.id)).toEqual(["c-both"])

    const punctOnly = service.searchCardsFor(owner, validateSearchParams({ q: "??? ---" }), NOW)
    expect(punctOnly.results).toEqual([])
    expect(punctOnly.total).toBe(0)
  })

  test("ranks title matches ahead of non-title matches, then by recency", () => {
    persistCard(
      makeCard({
        id: "c-summary-new",
        dedupe_key: "k-sn",
        title: "General ops update",
        summary: "Billing export retry completed.",
        created_at: new Date(NOW - 5 * 60_000).toISOString(),
        updated_at: new Date(NOW - 5 * 60_000).toISOString(),
      }),
    )
    persistCard(
      makeCard({
        id: "c-title-older",
        dedupe_key: "k-to",
        title: "Billing export alert",
        summary: "Investigating timeout.",
        created_at: new Date(NOW - 5 * DAY).toISOString(),
        updated_at: new Date(NOW - 5 * DAY).toISOString(),
      }),
    )
    persistCard(
      makeCard({
        id: "c-title-newer",
        dedupe_key: "k-tn",
        title: "Billing export recovered",
        summary: "Queue drained.",
        created_at: new Date(NOW - 1 * DAY).toISOString(),
        updated_at: new Date(NOW - 1 * DAY).toISOString(),
      }),
    )

    const res = service.searchCardsFor(owner, validateSearchParams({ q: "billing" }), NOW)
    expect(res.results.map((r) => r.card.id)).toEqual(["c-title-newer", "c-title-older", "c-summary-new"])
  })

  test("combines agent, intent, comma-list status, age (including stale), and from/to filters", () => {
    persistCard(
      makeCard({
        id: "c-today-open",
        dedupe_key: "k-1",
        source_agent: "sage",
        intent: "decide",
        status: "open",
        title: "Relay deploy today",
        created_at: new Date(NOW - 3 * 60 * 60 * 1000).toISOString(),
      }),
    )
    persistCard(
      makeCard({
        id: "c-week-done",
        dedupe_key: "k-2",
        source_agent: "atlas",
        intent: "act",
        status: "done",
        title: "Relay audit done",
        created_at: new Date(NOW - 4 * DAY).toISOString(),
      }),
    )
    persistCard(
      makeCard({
        id: "c-stale-open",
        dedupe_key: "k-3",
        source_agent: "wren",
        intent: "decide",
        status: "open",
        title: "Relay stale open card",
        created_at: new Date(NOW - 10 * DAY).toISOString(),
      }),
    )
    persistCard(
      makeCard({
        id: "c-old-done",
        dedupe_key: "k-4",
        source_agent: "wren",
        intent: "decide",
        status: "done",
        title: "Relay old done card",
        created_at: new Date(NOW - 12 * DAY).toISOString(),
      }),
    )

    // age=today
    expect(service.searchCardsFor(owner, validateSearchParams({ age: "today" }), NOW).results.map((r) => r.card.id)).toEqual([
      "c-today-open",
    ])
    // age=week
    expect(service.searchCardsFor(owner, validateSearchParams({ age: "week" }), NOW).results.map((r) => r.card.id)).toEqual([
      "c-today-open",
      "c-week-done",
    ])
    // age=stale (>7d AND open only; c-old-done excluded!)
    expect(service.searchCardsFor(owner, validateSearchParams({ age: "stale" }), NOW).results.map((r) => r.card.id)).toEqual([
      "c-stale-open",
    ])
    // comma-separated status + q + agent
    const combined = service.searchCardsFor(
      owner,
      validateSearchParams({ q: "relay", agent: "wren", intent: "decide", status: "open,done" }),
      NOW,
    )
    expect(combined.results.map((r) => r.card.id)).toEqual(["c-stale-open", "c-old-done"])

    // from/to date bounds on created_at (NOW is 2026-12-26)
    const ranged = service.searchCardsFor(
      owner,
      validateSearchParams({ from: "2026-12-20", to: "2026-12-25" }),
      NOW,
    )
    expect(ranged.results.map((r) => r.card.id)).toEqual(["c-week-done"])
  })

  test("allows authenticated agents to search across all agents' cards and filter by agent", () => {
    persistCard(makeCard({ id: "c-sage", dedupe_key: "k-s", source_agent: "sage", title: "Northwind shared topic" }))
    persistCard(makeCard({ id: "c-atlas", dedupe_key: "k-a", source_agent: "atlas", title: "Northwind shared topic" }))

    const ownerHits = service.searchCardsFor(owner, validateSearchParams({ q: "northwind" }), NOW)
    expect(ownerHits.results.map((r) => r.card.id).sort()).toEqual(["c-atlas", "c-sage"])

    const sageHits = service.searchCardsFor(sagePrincipal, validateSearchParams({ q: "northwind" }), NOW)
    expect(sageHits.results.map((r) => r.card.id).sort()).toEqual(["c-atlas", "c-sage"])

    // Agent explicitly filtering by another agent gets that agent's matching cards.
    const crossAgent = service.searchCardsFor(
      sagePrincipal,
      validateSearchParams({ q: "northwind", agent: "atlas" }),
      NOW,
    )
    expect(crossAgent.results.map((r) => r.card.id)).toEqual(["c-atlas"])
    expect(crossAgent.total).toBe(1)

    const atlasHits = service.searchCardsFor(atlasPrincipal, validateSearchParams({ q: "northwind" }), NOW)
    expect(atlasHits.results.map((r) => r.card.id).sort()).toEqual(["c-atlas", "c-sage"])
  })

  test("returns plain-text snippets <= 160 chars with no HTML and accurate matched_in", () => {
    const longBody =
      "Intro context ".repeat(15) +
      "<b>critical</b> <script>alert(1)</script> **quasar** calibration succeeded on Northwind node " +
      "trailing details ".repeat(15)
    persistCard(
      makeCard({
        id: "c-snip",
        dedupe_key: "k-snip",
        title: "Telemetry note",
        summary: "Routine check.",
        components: [{ type: "text", body: longBody }],
      }),
    )

    const res = service.searchCardsFor(owner, validateSearchParams({ q: "quasar" }), NOW)
    expect(res.results).toHaveLength(1)
    const hit = res.results[0]
    expect(hit.matched_in).toEqual(["components"])
    expect(hit.snippet.length).toBeLessThanOrEqual(160)
    expect(hit.snippet.toLowerCase()).toContain("quasar")
    expect(hit.snippet).not.toContain("<b>")
    expect(hit.snippet).not.toContain("<script>")
    expect(hit.snippet).not.toContain("**")
  })

  test("respects default limit (30), custom limit, and caps limit at 100", () => {
    for (let i = 0; i < 35; i++) {
      persistCard(
        makeCard({
          id: `c-lim-${i}`,
          dedupe_key: `k-lim-${i}`,
          title: `Northwind batch item ${i}`,
          created_at: new Date(NOW - i * 1000).toISOString(),
        }),
      )
    }

    const defRes = service.searchCardsFor(owner, validateSearchParams({ q: "northwind" }), NOW)
    expect(defRes.limit).toBe(30)
    expect(defRes.results).toHaveLength(30)
    expect(defRes.total).toBe(35)

    const smallRes = service.searchCardsFor(owner, validateSearchParams({ q: "northwind", limit: "5" }), NOW)
    expect(smallRes.limit).toBe(5)
    expect(smallRes.results).toHaveLength(5)
    expect(smallRes.total).toBe(35)

    const cappedRes = service.searchCardsFor(owner, validateSearchParams({ q: "northwind", limit: "500" }), NOW)
    expect(cappedRes.limit).toBe(100)
    expect(cappedRes.results).toHaveLength(35)
    expect(cappedRes.total).toBe(35)
  })

  test("rejects bad search params with 400 ApiError", () => {
    const expect400 = (input: Record<string, string>) => {
      try {
        validateSearchParams(input)
        throw new Error("Expected 400 ApiError")
      } catch (err) {
        expect(err).toBeInstanceOf(ApiError)
        expect((err as ApiError).status).toBe(400)
      }
    }

    expect400({ intent: "invalid" })
    expect400({ status: "bogus" })
    expect400({ age: "forever" })
    expect400({ from: "not-a-date" })
    expect400({ from: "2026-12-20", to: "2026-12-10" })
    expect400({ limit: "0" })
    expect400({ limit: "nope" })
  })
})

describe("FTS5 sync on re-push, frozen cards, delete, and migration backfill", () => {
  test("re-push updates FTS index, frozen cards stay searchable, and delete removes FTS row", () => {
    const pushed = service.pushCard(owner, {
      schema_version: 1,
      source_agent: "sage",
      intent: "decide",
      title: "Alpha launch plan",
      summary: "Original cobalt wording.",
      urgency: "today",
      tags: ["release"],
      dedupe_key: "fts-sync-1",
      links: [],
      relates_to: [],
      relations: [],
      components: [],
      questions: [],
      attachments: [],
      provided: ["source_agent", "intent", "title", "summary", "urgency", "tags", "dedupe_key"],
    })

    expect(service.searchCardsFor(owner, validateSearchParams({ q: "cobalt" }), NOW).results.map((r) => r.card.id)).toEqual([
      pushed.id,
    ])

    // Re-push with same dedupe_key replacing "cobalt" with "amber"
    service.pushCard(owner, {
      schema_version: 1,
      source_agent: "sage",
      intent: "decide",
      title: "Alpha launch plan",
      summary: "Updated amber wording.",
      urgency: "today",
      tags: ["release"],
      dedupe_key: "fts-sync-1",
      links: [],
      relates_to: [],
      relations: [],
      components: [],
      questions: [],
      attachments: [],
      provided: ["summary"],
    })

    expect(service.searchCardsFor(owner, validateSearchParams({ q: "cobalt" }), NOW).results).toEqual([])
    expect(service.searchCardsFor(owner, validateSearchParams({ q: "amber" }), NOW).results.map((r) => r.card.id)).toEqual([
      pushed.id,
    ])

    // Freeze card (resolved): must remain searchable
    service.resolveCard(owner, pushed.id, "Completed cleanly")
    const frozenHits = service.searchCardsFor(owner, validateSearchParams({ q: "amber" }), NOW)
    expect(frozenHits.results).toHaveLength(1)
    expect(frozenHits.results[0].card.status).toBe("resolved")

    // Delete card: FTS entry removed via deleteCard / trigger
    expect(deleteCard(pushed.id)).toBe(true)
    expect(service.searchCardsFor(owner, validateSearchParams({ q: "amber" }), NOW).results).toEqual([])
  })

  test("migration v9 backfills pre-existing cards into cards_fts and upgrades cleanly from v6, v7, and v8", () => {
    expect(DB_SCHEMA_VERSION).toBeGreaterThanOrEqual(9)
    const db = ensureMigrated()
    const at = new Date(NOW - 60_000).toISOString()
    db.prepare(
      `INSERT INTO cards (id, schema_version, created_at, updated_at, source_agent, intent, title, summary, urgency, tags, status, dedupe_key, links, relates_to, components, questions, provenance, history_summary)
       VALUES (?, 1, ?, ?, 'orin', 'note', 'Legacy backfill card', 'Migrated summary text', 'normal', '["archive"]', 'open', 'legacy-1', '[]', '[]', '[{"type":"text","body":"Solstice artifact"}]', '[]', '{}', '[]')`,
    ).run("c-legacy", at, at)

    // Verify clean idempotent upgrades from v6, v7, and v8 -> v9.
    for (const fromVersion of [6, 7, 8] as const) {
      const conn = ensureMigrated()
      conn.exec("DROP TRIGGER IF EXISTS trg_cards_fts_delete")
      conn.exec("DROP TABLE IF EXISTS cards_fts")
      conn.prepare("DELETE FROM meta WHERE key = 'fts_backfill_v1'").run()
      if (fromVersion <= 7) {
        conn.exec("DROP TABLE IF EXISTS webhook_deliveries")
        conn.exec("DROP TABLE IF EXISTS webhooks")
      }
      if (fromVersion <= 6) {
        conn.exec("DROP TABLE IF EXISTS block_submissions")
      }
      conn.prepare("UPDATE meta SET value = ? WHERE key = 'schema_version'").run(String(fromVersion))

      resetDbForTest()
      const upgraded = ensureMigrated()
      const tables = new Set(
        (upgraded.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
          (r) => r.name,
        ),
      )
      expect(tables.has("block_submissions")).toBe(true)
      expect(tables.has("webhooks")).toBe(true)
      expect(tables.has("webhook_deliveries")).toBe(true)
      expect(tables.has("cards_fts")).toBe(true)
      const versionRow = upgraded
        .prepare("SELECT value FROM meta WHERE key = 'schema_version'")
        .get() as { value: string }
      expect(versionRow.value).toBe(String(DB_SCHEMA_VERSION))

      const hits = service.searchCardsFor(owner, validateSearchParams({ q: "Solstice" }), NOW)
      expect(hits.results.map((r) => r.card.id)).toEqual(["c-legacy"])
      expect(hits.results[0].matched_in).toContain("components")
    }
  })
})
