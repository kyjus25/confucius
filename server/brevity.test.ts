import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  ACCORDION_BODY_WARN_CHARS,
  BREVITY_MAX_WARNINGS,
  CALLOUT_BODY_WARN_CHARS,
  CALLOUT_TITLE_WARN_CHARS,
  CHANGE_NOTE_WARN_CHARS,
  RECOMMENDATION_WARN_CHARS,
  SUMMARY_WARN_CHARS,
  TEXT_BODY_MAX_CHARS,
  TEXT_BODY_SHORT_CHARS,
  TITLE_WARN_CHARS,
  WAITING_ON_WARN_CHARS,
  brevityWarnings,
  countSentences,
} from "./brevity"
import type { Block } from "../src/lib/types"

describe("brevityWarnings", () => {
  test("returns empty array for a well-formed brief card with stats, one-line callout, and brief accordion", () => {
    const warnings = brevityWarnings({
      title: "Storefront E2E suite (#107)",
      summary: "47/48 specs green on main after fixing the checkout cookie race. 1 flake left in billing-export.",
      recommendation: "Keep merge open and track billing-export separately.",
      waiting_on: "CI rerun on main",
      change_note: "Fix verified on run #1842",
      components: [
        {
          type: "stat_row",
          stats: [
            { label: "Passed", value: "47/48", delta: "+3", tone: "ok" },
            { label: "Duration", value: "6m 14s", tone: "ok" },
          ],
        },
        {
          type: "callout",
          tone: "warn",
          title: "1 remaining flake in billing-export",
          body: "Passed on retry 2/2; tracking under issue #107.",
        },
        {
          type: "accordion",
          items: [
            {
              title: "Root cause",
              body: "- Shared buyer fixture rotated cookie mid-checkout.\n- Isolated per-worker fixtures.",
            },
            {
              title: "Nested blocks exempt",
              body: "Brief summary under 2000 chars.",
              blocks: [
                {
                  type: "callout",
                  tone: "info",
                  title: "A".repeat(CALLOUT_TITLE_WARN_CHARS + 20),
                  body: "B".repeat(CALLOUT_BODY_WARN_CHARS + 100),
                },
                { type: "text", body: "C".repeat(TEXT_BODY_MAX_CHARS + 100) },
                { type: "text", body: "Extra nested prose block 2" },
                { type: "text", body: "Extra nested prose block 3" },
              ],
            },
          ],
        },
      ],
    })

    expect(warnings).toEqual([])
  })

  test("warns on title over 80 chars, hex hash tokens, and ISO dates, but not issue numbers", () => {
    expect(brevityWarnings({ title: "a".repeat(TITLE_WARN_CHARS) })).toEqual([])
    const longTitle = brevityWarnings({ title: "a".repeat(TITLE_WARN_CHARS + 1) })
    expect(longTitle).toHaveLength(1)
    expect(longTitle[0]).toMatch(/title/i)

    const shortSha = brevityWarnings({ title: "Deploy fix d166ccb to staging" })
    expect(shortSha.some((w) => /hash/i.test(w))).toBe(true)

    const fullSha = brevityWarnings({ title: "Verify 0123456789abcdef0123456789abcdef01234567" })
    expect(fullSha.some((w) => /hash/i.test(w))).toBe(true)

    const isoDate = brevityWarnings({ title: "Release checklist 2026-12-26" })
    expect(isoDate.some((w) => /ISO date/i.test(w))).toBe(true)
    expect(isoDate.some((w) => /hash/i.test(w))).toBe(false)

    const isoDatetime = brevityWarnings({ title: "Run at 2026-12-26T18:30:00Z" })
    expect(isoDatetime.some((w) => /ISO date/i.test(w))).toBe(true)

    expect(brevityWarnings({ title: "New issues #106 + #107" })).toEqual([])
    expect(brevityWarnings({ title: "Track PR #1234567 merge" })).toEqual([])
  })

  test("warns on summary over 240 chars or more than 2 sentences", () => {
    expect(brevityWarnings({ summary: "a".repeat(SUMMARY_WARN_CHARS) })).toEqual([])

    const longSummary = brevityWarnings({ summary: "a".repeat(SUMMARY_WARN_CHARS + 1) })
    expect(longSummary).toHaveLength(1)
    expect(longSummary[0]).toMatch(/summary.*241/i)

    const threeSentences = brevityWarnings({ summary: "Build is green. Deploy finished. Monitoring looks steady." })
    expect(threeSentences).toHaveLength(1)
    expect(threeSentences[0]).toMatch(/3 sentences/i)

    // Abbreviations, decimals, versions, and URLs should not inflate sentence count.
    expect(
      brevityWarnings({
        summary: "v1.4.2 cut P95 by 3.5ms (e.g. checkout) at https://example.com/run. Ready to ship.",
      }),
    ).toEqual([])
    expect(countSentences("One. Two.")).toBe(2)
  })

  test("warns on callout title > 60 or body > 140 chars", () => {
    const cleanCallout: Block = {
      type: "callout",
      tone: "info",
      title: "a".repeat(CALLOUT_TITLE_WARN_CHARS),
      body: "b".repeat(CALLOUT_BODY_WARN_CHARS),
    }
    expect(brevityWarnings({ components: [cleanCallout] })).toEqual([])

    const verboseCallout: Block = {
      type: "callout",
      tone: "info",
      title: "a".repeat(CALLOUT_TITLE_WARN_CHARS + 1),
      body: "b".repeat(CALLOUT_BODY_WARN_CHARS + 1),
    }
    const warnings = brevityWarnings({ components: [verboseCallout] })
    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toMatch(/callout.*title/i)
    expect(warnings[1]).toMatch(/callout.*body/i)
  })

  test("warns on text block > 600 chars, or > 280 without accordion/structured block", () => {
    const midText: Block = { type: "text", body: "x".repeat(TEXT_BODY_SHORT_CHARS + 50) }
    const longText: Block = { type: "text", body: "x".repeat(TEXT_BODY_MAX_CHARS + 1) }

    // >280 without accordion or structured component warns.
    const soloMid = brevityWarnings({ components: [midText] })
    expect(soloMid).toHaveLength(1)
    expect(soloMid[0]).toMatch(/text.*accordion/i)

    // <=600 WITH accordion does NOT warn.
    const withAccordion = brevityWarnings({
      components: [
        midText,
        { type: "accordion", items: [{ title: "Details", body: "Short notes." }] },
      ],
    })
    expect(withAccordion).toEqual([])

    // <=600 WITH structured components does NOT warn.
    for (const structured of [
      { type: "stat_row", stats: [{ label: "A", value: "1" }] },
      { type: "badge_row", badges: [{ label: "Green", tone: "ok" }] },
      { type: "metric", label: "P95", value: "310ms" },
      { type: "key_points", items: ["All green"] },
    ] as Block[]) {
      expect(brevityWarnings({ components: [midText, structured] })).toEqual([])
    }

    // >600 warns even when accordion is present.
    const overMaxWithAccordion = brevityWarnings({
      components: [
        longText,
        { type: "accordion", items: [{ title: "Details", body: "Short notes." }] },
      ],
    })
    expect(overMaxWithAccordion).toHaveLength(1)
    expect(overMaxWithAccordion[0]).toMatch(/601/)
  })

  test("warns on accordion item body > 2000 chars, not on brief sections", () => {
    const atThreshold = brevityWarnings({
      components: [
        {
          type: "accordion",
          items: [{ title: "Run log", body: "x".repeat(ACCORDION_BODY_WARN_CHARS) }],
        },
      ],
    })
    expect(atThreshold).toEqual([])

    const overThreshold = brevityWarnings({
      components: [
        {
          type: "accordion",
          items: [
            { title: "Root cause", body: "Short bullet points." },
            { title: "Run log", body: "x".repeat(ACCORDION_BODY_WARN_CHARS + 1) },
          ],
        },
      ],
    })
    expect(overThreshold).toHaveLength(1)
    expect(overThreshold[0]).toMatch(/Run log.*accordion body.*link_list/i)
  })

  test("warns on recommendation > 200, waiting_on > 80, change_note > 120", () => {
    expect(
      brevityWarnings({
        recommendation: "r".repeat(RECOMMENDATION_WARN_CHARS),
        waiting_on: "w".repeat(WAITING_ON_WARN_CHARS),
        change_note: "c".repeat(CHANGE_NOTE_WARN_CHARS),
      }),
    ).toEqual([])

    const warnings = brevityWarnings({
      recommendation: "r".repeat(RECOMMENDATION_WARN_CHARS + 1),
      waiting_on: "w".repeat(WAITING_ON_WARN_CHARS + 1),
      change_note: "c".repeat(CHANGE_NOTE_WARN_CHARS + 1),
    })
    expect(warnings).toHaveLength(3)
    expect(warnings[0]).toMatch(/recommendation/i)
    expect(warnings[1]).toMatch(/waiting_on/i)
    expect(warnings[2]).toMatch(/change_note/i)
  })

  test("warns on 3+ top-level prose blocks (text/callout/quote), not 2", () => {
    const twoProse: Block[] = [
      { type: "text", body: "Short context." },
      { type: "callout", tone: "info", title: "One flag", body: "Short fact." },
    ]
    expect(brevityWarnings({ components: twoProse })).toEqual([])

    const threeProse: Block[] = [
      ...twoProse,
      { type: "quote", body: "Ship it.", author: "Priya", source: { label: "Thread", href: "https://example.com" } },
    ]
    const warnings = brevityWarnings({ components: threeProse })
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/3 top-level prose blocks/i)
  })

  test("caps warnings at BREVITY_MAX_WARNINGS and never throws on malformed inputs", () => {
    const manyBadCallouts: Block[] = Array.from({ length: 12 }, (_, i) => ({
      type: "callout",
      tone: "info",
      title: `Callout ${i} ${"x".repeat(CALLOUT_TITLE_WARN_CHARS)}`,
      body: "y".repeat(CALLOUT_BODY_WARN_CHARS + 10),
    }))
    const capped = brevityWarnings({
      title: `Deploy d166ccb 2026-12-26 ${"z".repeat(80)}`,
      summary: "One. Two. Three. Four.",
      recommendation: "r".repeat(RECOMMENDATION_WARN_CHARS + 5),
      waiting_on: "w".repeat(WAITING_ON_WARN_CHARS + 5),
      change_note: "c".repeat(CHANGE_NOTE_WARN_CHARS + 5),
      components: manyBadCallouts,
    })
    expect(capped).toHaveLength(BREVITY_MAX_WARNINGS)

    expect(brevityWarnings(null)).toEqual([])
    expect(brevityWarnings(undefined)).toEqual([])
    expect(
      brevityWarnings({
        title: 123 as unknown as string,
        components: [null, { type: "accordion", items: [null, { title: "Ok", body: 42 }] }] as unknown as Block[],
      }),
    ).toEqual([])
  })
})

describe("POST/PATCH card and ticket route warnings", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "confucius-brevity-"))
  const prevDbPath = process.env.CONFUCIUS_DB_PATH
  const prevDataDir = process.env.DATA_DIR
  const g = globalThis as typeof globalThis & {
    __confuciusDb?: { close?: () => void }
    __confuciusMigrated?: boolean
    __confuciusMigratedVersion?: number
  }

  let db: typeof import("./db")
  let store: typeof import("./store")
  let postCards: (typeof import("./routes/api/cards/index.post"))["default"]
  let patchCards: (typeof import("./routes/api/cards/[id]/index.patch"))["default"]
  let postTickets: (typeof import("./routes/api/tickets/index.post"))["default"]
  let patchTickets: (typeof import("./routes/api/tickets/[id]/index.patch"))["default"]
  let agentToken: string

  beforeEach(async () => {
    g.__confuciusDb?.close?.()
    delete g.__confuciusDb
    delete g.__confuciusMigrated
    delete g.__confuciusMigratedVersion
    process.env.CONFUCIUS_DB_PATH = join(tempDir, "test.db")
    process.env.DATA_DIR = tempDir

    db = await import("./db")
    store = await import("./store")
    postCards = (await import("./routes/api/cards/index.post")).default
    patchCards = (await import("./routes/api/cards/[id]/index.patch")).default
    postTickets = (await import("./routes/api/tickets/index.post")).default
    patchTickets = (await import("./routes/api/tickets/[id]/index.patch")).default

    db.wipeEverything()
    db.completeSetup({ firstName: "Justin", lastName: "Test" })
    agentToken = db.createAgent({ name: "Dexter", description: "Test agent" }).token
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

  const makeReq = (url: string, method: string, body: Record<string, unknown>, id?: string) => ({
    req: new Request(url, {
      method,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${agentToken}`,
      },
      body: JSON.stringify(body),
    }),
    context: id ? { params: { id } } : undefined,
  })

  test("POST and PATCH /api/cards return advisory warnings[] without persisting them", async () => {
    const cleanRes = (await postCards(
      makeReq("http://localhost/api/cards", "POST", {
        dedupe_key: "clean-card",
        intent: "track",
        title: "Checkout E2E suite",
        summary: "48/48 specs green on main.",
      }) as any,
    )) as Response
    expect(cleanRes.status).toBe(200)
    const cleanBody = (await cleanRes.json()) as { id: string; warnings: string[] }
    expect(cleanBody.warnings).toEqual([])

    const verbosePatch = (await patchCards(
      makeReq(
        `http://localhost/api/cards/${cleanBody.id}`,
        "PATCH",
        {
          title: "Checkout E2E suite d166ccb 2026-12-26",
          change_note: "Updated title",
        },
        cleanBody.id,
      ) as any,
    )) as Response
    expect(verbosePatch.status).toBe(200)
    const patchedBody = (await verbosePatch.json()) as { id: string; warnings: string[] }
    expect(patchedBody.warnings.length).toBe(2)
    expect(patchedBody.warnings.some((w) => /hash/i.test(w))).toBe(true)
    expect(patchedBody.warnings.some((w) => /ISO date/i.test(w))).toBe(true)

    // Warnings are advisory only and never persisted on the stored card.
    const stored = store.getCard(cleanBody.id) as unknown as Record<string, unknown>
    expect("warnings" in stored).toBe(false)
  })

  test("POST and PATCH /api/tickets aliases also return warnings[]", async () => {
    const postRes = (await postTickets(
      makeReq("http://localhost/api/tickets", "POST", {
        dedupe_key: "alias-card",
        intent: "know",
        title: "Deploy status",
        summary: "One. Two. Three.",
      }) as any,
    )) as Response
    expect(postRes.status).toBe(200)
    const postBody = (await postRes.json()) as { id: string; warnings: string[] }
    expect(postBody.warnings).toHaveLength(1)
    expect(postBody.warnings[0]).toMatch(/3 sentences/i)

    const patchRes = (await patchTickets(
      makeReq(
        `http://localhost/api/tickets/${postBody.id}`,
        "PATCH",
        {
          summary: "Deploy is green.",
          change_note: "Trimmed summary",
        },
        postBody.id,
      ) as any,
    )) as Response
    expect(patchRes.status).toBe(200)
    const patchBody = (await patchRes.json()) as { id: string; warnings: string[] }
    expect(patchBody.warnings).toEqual([])
  })
})
