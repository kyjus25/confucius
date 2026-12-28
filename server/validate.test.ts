import { describe, expect, test } from "bun:test"
import {
  ACCORDION_BODY_MAX_CHARS,
  ACCORDION_MAX_ITEMS,
  ACCORDION_TITLE_MAX_CHARS,
  BADGE_LABEL_MAX_CHARS,
  BADGE_ROW_MAX_ITEMS,
  BEFORE_AFTER_BODY_MAX_CHARS,
  BEFORE_AFTER_LABEL_MAX_CHARS,
  CALENDAR_DETAIL_MAX_CHARS,
  CALENDAR_LABEL_MAX_CHARS,
  CALENDAR_MAX_DAYS,
  CALENDAR_TITLE_MAX_CHARS,
  CALENDAR_UNIT_MAX_CHARS,
  COUNTDOWN_LABEL_MAX_CHARS,
  COUNTDOWN_NOTE_MAX_CHARS,
  DIFF_LANGUAGE_MAX_CHARS,
  DIFF_LINE_TEXT_MAX_CHARS,
  DIFF_MAX_LINES,
  DIFF_TITLE_MAX_CHARS,
  DIVIDER_LABEL_MAX_CHARS,
  FILE_ATTACHMENT_ID_MAX_CHARS,
  FORM_FIELD_LABEL_MAX_CHARS,
  FORM_MAX_FIELDS,
  FORM_PLACEHOLDER_MAX_CHARS,
  FORM_SELECT_MAX_OPTIONS,
  FORM_SELECT_OPTION_MAX_CHARS,
  FORM_TEXT_ANSWER_MAX_CHARS,
  FORM_TITLE_MAX_CHARS,
  GALLERY_ALT_MAX_CHARS,
  GALLERY_CAPTION_MAX_CHARS,
  GALLERY_MAX_IMAGES,
  GALLERY_TITLE_MAX_CHARS,
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IDEMPOTENCY_KEY_MIN_LENGTH,
  KEY_POINTS_ITEM_MAX_CHARS,
  KEY_POINTS_MAX_ITEMS,
  KEY_POINTS_TITLE_MAX_CHARS,
  MAP_ADDRESS_MAX_CHARS,
  MAP_LABEL_MAX_CHARS,
  MAP_QUERY_MAX_CHARS,
  METRIC_LABEL_MAX_CHARS,
  METRIC_NOTE_MAX_CHARS,
  METRIC_VALUE_MAX_CHARS,
  POLL_MAX_OPTIONS,
  POLL_OPTION_DETAIL_MAX_CHARS,
  POLL_OPTION_LABEL_MAX_CHARS,
  POLL_QUESTION_MAX_CHARS,
  QUOTE_AUTHOR_MAX_CHARS,
  QUOTE_BODY_MAX_CHARS,
  QUOTE_SOURCE_LABEL_MAX_CHARS,
  RELATION_CARD_ID_MAX_CHARS,
  RELATIONS_MAX_ITEMS,
  STEPS_DETAIL_MAX_CHARS,
  STEPS_MAX_ITEMS,
  STEPS_TITLE_MAX_CHARS,
  SUMMARY_MAX_CHARS,
  WEBHOOK_LABEL_MAX_CHARS,
  WEBHOOK_MAX_EVENTS,
  WEBHOOK_URL_MAX_CHARS,
  assertNoSelfRelations,
  extractIdempotencyKey,
  findInteractiveBlock,
  isValidIsoDateOnly,
  normalizeCalloutTone,
  validateAttachments,
  validateBlocks,
  validateFormSubmission,
  validateIdempotencyKey,
  validatePatch,
  validatePollSubmission,
  validatePush,
  validateRelations,
  validateWebhookCreate,
  validateWebhookPatch,
  validateWebhookUrl,
} from "./validate"

describe("normalizeCalloutTone", () => {
  test("passes canonical tones through", () => {
    for (const tone of ["info", "warn", "risk", "money", "deadline"] as const)
      expect(normalizeCalloutTone(tone)).toBe(tone)
  })

  test("maps generic Tone vocabulary aliases", () => {
    expect(normalizeCalloutTone("bad")).toBe("risk")
    expect(normalizeCalloutTone("error")).toBe("risk")
    expect(normalizeCalloutTone("danger")).toBe("risk")
    expect(normalizeCalloutTone("warning")).toBe("warn")
    expect(normalizeCalloutTone("ok")).toBe("info")
    expect(normalizeCalloutTone("success")).toBe("info")
    expect(normalizeCalloutTone("neutral")).toBe("info")
  })

  test("rejects unknown tones", () => {
    expect(() => normalizeCalloutTone("purple")).toThrow()
    expect(() => normalizeCalloutTone(undefined)).toThrow()
    expect(() => normalizeCalloutTone(3)).toThrow()
  })
})

describe("validateBlocks callout tone", () => {
  test("normalizes a bad tone to risk instead of storing it", () => {
    const blocks = validateBlocks([{ type: "callout", tone: "bad", title: "Run killed" }])
    expect(blocks[0]).toMatchObject({ type: "callout", tone: "risk", title: "Run killed" })
  })

  test("rejects an unknown callout tone", () => {
    expect(() => validateBlocks([{ type: "callout", tone: "purple", title: "x" }])).toThrow()
  })
})

describe("summary length discipline", () => {
  const basePush = {
    dedupe_key: "e2e-suite",
    title: "Storefront E2E suite",
    intent: "track",
  }

  test("accepts summary up to 280 chars on push and patch", () => {
    const exact = "a".repeat(SUMMARY_MAX_CHARS)
    const pushed = validatePush({ ...basePush, summary: exact })
    expect(pushed.summary).toBe(exact)

    const patched = validatePatch({ summary: exact })
    expect(patched.summary).toBe(exact)
  })

  test("rejects summary over 280 chars on push with guidance toward accordion", () => {
    const over = "a".repeat(SUMMARY_MAX_CHARS + 1)
    expect(() => validatePush({ ...basePush, summary: over })).toThrow(/280.*accordion/i)
  })

  test("rejects summary over 280 chars on patch with guidance toward accordion", () => {
    const over = "b".repeat(SUMMARY_MAX_CHARS + 12)
    expect(() => validatePatch({ summary: over })).toThrow(/280.*accordion/i)
  })

  test("allows patch that omits summary", () => {
    const patched = validatePatch({ title: "Updated title", change_note: "Renamed" })
    expect(patched.title).toBe("Updated title")
    expect(patched.summary).toBeUndefined()
  })
})

describe("validateBlocks accordion", () => {
  test("accepts valid accordion with body, blocks, or both", () => {
    const blocks = validateBlocks([
      {
        type: "accordion",
        items: [
          { title: "  Root cause  ", body: "Shared buyer cookie across workers." },
          {
            title: "Verification",
            blocks: [
              { type: "callout", tone: "ok", title: "3/3 green" },
              { type: "results", rows: [{ name: "checkout", status: "pass" }] },
            ],
          },
          {
            title: "Fix",
            body: "Isolated per-worker fixtures.",
            blocks: [{ type: "diff_summary", files: [{ path: "e2e/buyer.ts", added: 10, removed: 2 }] }],
          },
        ],
      },
    ])

    expect(blocks).toHaveLength(1)
    const acc = blocks[0]
    expect(acc.type).toBe("accordion")
    if (acc.type === "accordion") {
      expect(acc.items).toHaveLength(3)
      expect(acc.items[0]).toEqual({ title: "Root cause", body: "Shared buyer cookie across workers." })
      // Nested callout tone alias should also be normalized
      expect(acc.items[1].blocks?.[0]).toMatchObject({ type: "callout", tone: "info", title: "3/3 green" })
    }
  })

  test("rejects missing, empty, or over-cap items array", () => {
    expect(() => validateBlocks([{ type: "accordion" }])).toThrow(/missing required field "items"/i)
    expect(() => validateBlocks([{ type: "accordion", items: [] }])).toThrow(/non-empty array/i)
    expect(() => validateBlocks([{ type: "accordion", items: "bad" }])).toThrow(/non-empty array/i)

    const tooMany = Array.from({ length: ACCORDION_MAX_ITEMS + 1 }, (_, i) => ({
      title: `Item ${i + 1}`,
      body: "Details",
    }))
    expect(() => validateBlocks([{ type: "accordion", items: tooMany }])).toThrow(/at most 12/i)
  })

  test("enforces title requirement and max 80 chars", () => {
    expect(() => validateBlocks([{ type: "accordion", items: [{ body: "No title" }] }])).toThrow(/title/i)
    expect(() => validateBlocks([{ type: "accordion", items: [{ title: "   ", body: "Blank" }] }])).toThrow(/title/i)
    expect(() =>
      validateBlocks([{ type: "accordion", items: [{ title: "t".repeat(ACCORDION_TITLE_MAX_CHARS + 1), body: "Too long" }] }]),
    ).toThrow(/title must be at most 80/i)
  })

  test("enforces body type, cap, and non-empty body or blocks", () => {
    expect(() => validateBlocks([{ type: "accordion", items: [{ title: "Empty" }] }])).toThrow(/non-empty body or at least one block/i)
    expect(() => validateBlocks([{ type: "accordion", items: [{ title: "Empty", body: "   ", blocks: [] }] }])).toThrow(
      /non-empty body or at least one block/i,
    )
    expect(() => validateBlocks([{ type: "accordion", items: [{ title: "Bad body", body: 123 }] }])).toThrow(/body must be a string/i)
    expect(() =>
      validateBlocks([{ type: "accordion", items: [{ title: "Huge", body: "x".repeat(ACCORDION_BODY_MAX_CHARS + 1) }] }]),
    ).toThrow(/body must be at most/i)
  })

  test("rejects nested accordion and unknown nested block types", () => {
    expect(() =>
      validateBlocks([
        {
          type: "accordion",
          items: [
            {
              title: "Outer",
              blocks: [{ type: "accordion", items: [{ title: "Inner", body: "Nope" }] }],
            },
          ],
        },
      ]),
    ).toThrow(/nested accordion blocks are not allowed/i)

    expect(() =>
      validateBlocks([
        {
          type: "accordion",
          items: [
            {
              title: "Outer",
              blocks: [{ type: "raw_html", html: "<script>alert(1)</script>" }],
            },
          ],
        },
      ]),
    ).toThrow(/unknown block type "raw_html"/i)
  })
})

describe("validateBlocks expanded palette", () => {
  test("divider accepts empty or labeled divider, enforces cap and rejects unknown fields", () => {
    expect(validateBlocks([{ type: "divider" }])).toEqual([{ type: "divider" }])
    expect(validateBlocks([{ type: "divider", label: "  Verification  " }])).toEqual([
      { type: "divider", label: "Verification" },
    ])
    expect(validateBlocks([{ type: "divider", label: "   " }])).toEqual([{ type: "divider" }])
    expect(() => validateBlocks([{ type: "divider", label: 42 }])).toThrow(/label must be a string/i)
    expect(() =>
      validateBlocks([{ type: "divider", label: "x".repeat(DIVIDER_LABEL_MAX_CHARS + 1) }]),
    ).toThrow(/at most 80/i)
    expect(() => validateBlocks([{ type: "divider", label: "A", extra: true }])).toThrow(/unknown field/i)
  })

  test("badge_row validates tones, caps, and rejects unknown fields", () => {
    const blocks = validateBlocks([
      {
        type: "badge_row",
        badges: [
          { label: "  48/48 green  ", tone: "ok" },
          { label: "Staging", tone: "info" },
          { label: "1 flake", tone: "warn" },
          { label: "Blocked", tone: "bad" },
          { label: "v1.2" },
        ],
      },
    ])
    expect(blocks).toEqual([
      {
        type: "badge_row",
        badges: [
          { label: "48/48 green", tone: "ok" },
          { label: "Staging", tone: "info" },
          { label: "1 flake", tone: "warn" },
          { label: "Blocked", tone: "bad" },
          { label: "v1.2" },
        ],
      },
    ])

    expect(() => validateBlocks([{ type: "badge_row", badges: [] }])).toThrow(/non-empty array/i)
    expect(() =>
      validateBlocks([
        {
          type: "badge_row",
          badges: Array.from({ length: BADGE_ROW_MAX_ITEMS + 1 }, (_, i) => ({ label: `B${i}` })),
        },
      ]),
    ).toThrow(/at most 12/i)
    expect(() =>
      validateBlocks([{ type: "badge_row", badges: [{ label: "x".repeat(BADGE_LABEL_MAX_CHARS + 1) }] }]),
    ).toThrow(/at most 40/i)
    expect(() =>
      validateBlocks([{ type: "badge_row", badges: [{ label: "Oops", tone: "purple" }] }]),
    ).toThrow(/tone must be one of/i)
    expect(() =>
      validateBlocks([{ type: "badge_row", badges: [{ label: "Ok", icon: "star" }] }]),
    ).toThrow(/unknown field/i)
    expect(() =>
      validateBlocks([{ type: "badge_row", badges: [{ label: "Ok" }], title: "Extra" }]),
    ).toThrow(/unknown field/i)
  })

  test("before_after accepts text, image, or both per side and rejects invalid shapes", () => {
    const blocks = validateBlocks([
      {
        type: "before_after",
        before: { label: "  Before ", body: "P95: **1,420ms**" },
        after: {
          label: "After",
          body: "P95: **310ms**",
          image: { src: "https://example.com/after.png", alt: "After screenshot", caption: "Single column" },
        },
      },
    ])
    expect(blocks).toEqual([
      {
        type: "before_after",
        before: { label: "Before", body: "P95: **1,420ms**" },
        after: {
          label: "After",
          body: "P95: **310ms**",
          image: { src: "https://example.com/after.png", alt: "After screenshot", caption: "Single column" },
        },
      },
    ])

    expect(() => validateBlocks([{ type: "before_after", before: { body: "A" } }])).toThrow(/missing required field "after"/i)
    expect(() => validateBlocks([{ type: "before_after", before: { label: "Only label" }, after: { body: "B" } }])).toThrow(
      /non-empty body or image/i,
    )
    expect(() =>
      validateBlocks([
        {
          type: "before_after",
          before: { image: { src: "https://example.com/a.png" } },
          after: { body: "B" },
        },
      ]),
    ).toThrow(/missing or empty alt/i)
    expect(() =>
      validateBlocks([
        {
          type: "before_after",
          before: { label: "x".repeat(BEFORE_AFTER_LABEL_MAX_CHARS + 1), body: "A" },
          after: { body: "B" },
        },
      ]),
    ).toThrow(/at most 60/i)
    expect(() =>
      validateBlocks([
        {
          type: "before_after",
          before: { body: "x".repeat(BEFORE_AFTER_BODY_MAX_CHARS + 1) },
          after: { body: "B" },
        },
      ]),
    ).toThrow(/at most 4000/i)
    expect(() =>
      validateBlocks([
        {
          type: "before_after",
          before: { body: "A", extra: 1 },
          after: { body: "B" },
        },
      ]),
    ).toThrow(/unknown field/i)
  })

  test("metric validates required fields, tone, caps, and unknown fields", () => {
    const blocks = validateBlocks([
      {
        type: "metric",
        label: "  Checkout P95  ",
        value: " 310ms ",
        delta: "-78%",
        tone: "ok",
        note: "Across 5,000 requests",
      },
    ])
    expect(blocks).toEqual([
      {
        type: "metric",
        label: "Checkout P95",
        value: "310ms",
        delta: "-78%",
        tone: "ok",
        note: "Across 5,000 requests",
      },
    ])

    expect(() => validateBlocks([{ type: "metric", label: "Latency" }])).toThrow(/missing required field "value"/i)
    expect(() =>
      validateBlocks([{ type: "metric", label: "x".repeat(METRIC_LABEL_MAX_CHARS + 1), value: "10ms" }]),
    ).toThrow(/at most 80/i)
    expect(() =>
      validateBlocks([{ type: "metric", label: "Latency", value: "x".repeat(METRIC_VALUE_MAX_CHARS + 1) }]),
    ).toThrow(/at most 60/i)
    expect(() =>
      validateBlocks([{ type: "metric", label: "Latency", value: "10ms", note: "x".repeat(METRIC_NOTE_MAX_CHARS + 1) }]),
    ).toThrow(/at most 240/i)
    expect(() => validateBlocks([{ type: "metric", label: "Latency", value: "10ms", tone: "info" }])).toThrow(
      /tone must be one of/i,
    )
    expect(() => validateBlocks([{ type: "metric", label: "Latency", value: "10ms", sparkline: [1, 2] }])).toThrow(
      /unknown field/i,
    )
  })

  test("steps validates statuses, caps, and unknown fields", () => {
    const blocks = validateBlocks([
      {
        type: "steps",
        items: [
          { title: "  Run migration  ", status: "done" },
          { title: "Canary deploy", detail: "10% traffic", status: "current" },
          { title: "Full rollout" },
        ],
      },
    ])
    expect(blocks).toEqual([
      {
        type: "steps",
        items: [
          { title: "Run migration", status: "done" },
          { title: "Canary deploy", detail: "10% traffic", status: "current" },
          { title: "Full rollout" },
        ],
      },
    ])

    expect(() => validateBlocks([{ type: "steps", items: [] }])).toThrow(/non-empty array/i)
    expect(() =>
      validateBlocks([
        {
          type: "steps",
          items: Array.from({ length: STEPS_MAX_ITEMS + 1 }, (_, i) => ({ title: `Step ${i}` })),
        },
      ]),
    ).toThrow(/at most 16/i)
    expect(() =>
      validateBlocks([{ type: "steps", items: [{ title: "x".repeat(STEPS_TITLE_MAX_CHARS + 1) }] }]),
    ).toThrow(/at most 100/i)
    expect(() =>
      validateBlocks([{ type: "steps", items: [{ title: "Step", detail: "x".repeat(STEPS_DETAIL_MAX_CHARS + 1) }] }]),
    ).toThrow(/at most 400/i)
    expect(() =>
      validateBlocks([{ type: "steps", items: [{ title: "Step", status: "failed" }] }]),
    ).toThrow(/status must be one of/i)
    expect(() =>
      validateBlocks([{ type: "steps", items: [{ title: "Step", owner: "sage" }] }]),
    ).toThrow(/unknown field/i)
  })

  test("key_points validates title, items, caps, and unknown fields", () => {
    const blocks = validateBlocks([
      {
        type: "key_points",
        title: "  Takeaways  ",
        items: ["  Zero errors in canary  ", "One-click rollback ready"],
      },
    ])
    expect(blocks).toEqual([
      {
        type: "key_points",
        title: "Takeaways",
        items: ["Zero errors in canary", "One-click rollback ready"],
      },
    ])

    expect(validateBlocks([{ type: "key_points", items: ["Single point"] }])).toEqual([
      { type: "key_points", items: ["Single point"] },
    ])
    expect(() => validateBlocks([{ type: "key_points", items: [] }])).toThrow(/non-empty array/i)
    expect(() => validateBlocks([{ type: "key_points", items: ["   "] }])).toThrow(/non-empty string/i)
    expect(() =>
      validateBlocks([{ type: "key_points", title: "x".repeat(KEY_POINTS_TITLE_MAX_CHARS + 1), items: ["A"] }]),
    ).toThrow(/at most 80/i)
    expect(() =>
      validateBlocks([
        { type: "key_points", items: Array.from({ length: KEY_POINTS_MAX_ITEMS + 1 }, (_, i) => `Point ${i}`) },
      ]),
    ).toThrow(/at most 12/i)
    expect(() =>
      validateBlocks([{ type: "key_points", items: ["x".repeat(KEY_POINTS_ITEM_MAX_CHARS + 1)] }]),
    ).toThrow(/at most 280/i)
    expect(() => validateBlocks([{ type: "key_points", items: ["A"], done: true }])).toThrow(/unknown field/i)
  })

  test("calendar validates dates, month, caps, tones, duplicates, nested blocks, and unknown fields", () => {
    const blocks = validateBlocks([
      {
        type: "calendar",
        month: " 2026-12 ",
        title: "  Daily steps  ",
        unit: " steps ",
        days: [
          { date: "2026-12-08", value: 8420, label: "  2,180 kcal ", tone: "ok", detail: "Morning walk" },
          { date: "2026-12-10", value: 0, tone: "neutral" },
          { date: "2026-12-12", value: 4120, tone: "warn" },
          { date: "2026-12-15", value: 3100, tone: "bad" },
          { date: "2026-12-18", label: "Rest", tone: "info" },
          {
            date: "2026-12-26",
            value: 10840,
            label: "2,140 kcal",
            tone: "ok",
            detail: "Trail walk before lunch.",
            blocks: [
              { type: "stat_row", stats: [{ label: "Calories", value: "2,140 kcal", tone: "ok" }] },
              { type: "key_value", items: [{ key: "Activity", value: "Trail walk" }] },
              { type: "callout", tone: "ok", title: "Target met" },
            ],
          },
        ],
      },
    ])

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toEqual({
      type: "calendar",
      month: "2026-12",
      title: "Daily steps",
      unit: "steps",
      days: [
        { date: "2026-12-08", value: 8420, label: "2,180 kcal", tone: "ok", detail: "Morning walk" },
        { date: "2026-12-10", value: 0, tone: "neutral" },
        { date: "2026-12-12", value: 4120, tone: "warn" },
        { date: "2026-12-15", value: 3100, tone: "bad" },
        { date: "2026-12-18", label: "Rest", tone: "info" },
        {
          date: "2026-12-26",
          value: 10840,
          label: "2,140 kcal",
          tone: "ok",
          detail: "Trail walk before lunch.",
          blocks: [
            { type: "stat_row", stats: [{ label: "Calories", value: "2,140 kcal", tone: "ok" }] },
            { type: "key_value", items: [{ key: "Activity", value: "Trail walk" }] },
            { type: "callout", tone: "info", title: "Target met" },
          ],
        },
      ],
    })

    // Month optional when days is non-empty; empty days accepted when month is provided
    expect(validateBlocks([{ type: "calendar", days: [{ date: "2026-12-01", value: 5000 }] }])).toEqual([
      { type: "calendar", days: [{ date: "2026-12-01", value: 5000 }] },
    ])
    expect(validateBlocks([{ type: "calendar", month: "2026-12", days: [] }])).toEqual([
      { type: "calendar", month: "2026-12", days: [] },
    ])
    // Leap day valid in 2024
    expect(validateBlocks([{ type: "calendar", days: [{ date: "2024-02-29", value: 1 }] }])).toHaveLength(1)

    // Missing month with empty days
    expect(() => validateBlocks([{ type: "calendar", days: [] }])).toThrow(/month is required/i)
    // Bad month formats
    expect(() => validateBlocks([{ type: "calendar", month: "2026-13", days: [] }])).toThrow(/YYYY-MM/i)
    expect(() => validateBlocks([{ type: "calendar", month: "2026-1", days: [] }])).toThrow(/YYYY-MM/i)
    expect(() => validateBlocks([{ type: "calendar", month: "2026-12-01", days: [] }])).toThrow(/YYYY-MM/i)
    // Bad / non-existent dates
    expect(() => validateBlocks([{ type: "calendar", days: [{ date: "2026-02-29" }] }])).toThrow(/valid YYYY-MM-DD/i)
    expect(() => validateBlocks([{ type: "calendar", days: [{ date: "2026-04-31" }] }])).toThrow(/valid YYYY-MM-DD/i)
    expect(() => validateBlocks([{ type: "calendar", days: [{ date: "2026-12-5" }] }])).toThrow(/valid YYYY-MM-DD/i)
    // Duplicate dates
    expect(() =>
      validateBlocks([
        {
          type: "calendar",
          days: [
            { date: "2026-12-10", value: 100 },
            { date: "2026-12-10", value: 200 },
          ],
        },
      ]),
    ).toThrow(/duplicate date "2026-12-10"/i)
    // Over-cap days (> 62)
    const overCapDays = Array.from({ length: CALENDAR_MAX_DAYS + 1 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 9, 1 + i))
      return { date: d.toISOString().slice(0, 10), value: i }
    })
    expect(() => validateBlocks([{ type: "calendar", month: "2026-12", days: overCapDays }])).toThrow(/at most 62/i)
    // Non-finite value
    expect(() => validateBlocks([{ type: "calendar", days: [{ date: "2026-12-01", value: Number.NaN }] }])).toThrow(
      /finite number/i,
    )
    expect(() =>
      validateBlocks([{ type: "calendar", days: [{ date: "2026-12-01", value: Number.POSITIVE_INFINITY }] }]),
    ).toThrow(/finite number/i)
    expect(() =>
      validateBlocks([{ type: "calendar", days: [{ date: "2026-12-01", value: "5000" }] }]),
    ).toThrow(/finite number/i)
    // Unknown tone
    expect(() =>
      validateBlocks([{ type: "calendar", days: [{ date: "2026-12-01", tone: "purple" }] }]),
    ).toThrow(/tone must be one of/i)
    // Length caps
    expect(() =>
      validateBlocks([
        { type: "calendar", title: "x".repeat(CALENDAR_TITLE_MAX_CHARS + 1), days: [{ date: "2026-12-01" }] },
      ]),
    ).toThrow(/at most 80/i)
    expect(() =>
      validateBlocks([
        { type: "calendar", unit: "x".repeat(CALENDAR_UNIT_MAX_CHARS + 1), days: [{ date: "2026-12-01" }] },
      ]),
    ).toThrow(/at most 24/i)
    expect(() =>
      validateBlocks([
        { type: "calendar", days: [{ date: "2026-12-01", label: "x".repeat(CALENDAR_LABEL_MAX_CHARS + 1) }] },
      ]),
    ).toThrow(/at most 40/i)
    expect(() =>
      validateBlocks([
        { type: "calendar", days: [{ date: "2026-12-01", detail: "x".repeat(CALENDAR_DETAIL_MAX_CHARS + 1) }] },
      ]),
    ).toThrow(/at most 1000/i)
    // Unknown fields
    expect(() =>
      validateBlocks([{ type: "calendar", days: [{ date: "2026-12-01" }], goal: 10000 }]),
    ).toThrow(/unknown field/i)
    expect(() =>
      validateBlocks([{ type: "calendar", days: [{ date: "2026-12-01", calories: 2100 }] }]),
    ).toThrow(/unknown field/i)
    // Nested calendar forbidden
    expect(() =>
      validateBlocks([
        {
          type: "calendar",
          days: [
            {
              date: "2026-12-01",
              blocks: [{ type: "calendar", month: "2026-12", days: [] }],
            },
          ],
        },
      ]),
    ).toThrow(/nested calendar blocks are not allowed/i)
    // Nested accordion forbidden
    expect(() =>
      validateBlocks([
        {
          type: "calendar",
          days: [
            {
              date: "2026-12-01",
              blocks: [{ type: "accordion", items: [{ title: "Inner", body: "Nope" }] }],
            },
          ],
        },
      ]),
    ).toThrow(/nested accordion blocks are not allowed/i)
  })

  test("diff validates lines, kind enum, blank lines, caps, and unknown fields", () => {
    const blocks = validateBlocks([
      {
        type: "diff",
        title: "  src/auth/refresh.ts  ",
        language: " ts ",
        lines: [
          { kind: "context", text: "  const ttlMs = 30_000" },
          { kind: "context", text: "" },
          { kind: "remove", text: "  return reuseToken(session)" },
          { kind: "add", text: "  return rotateToken(session, ttlMs)" },
        ],
      },
    ])
    expect(blocks).toEqual([
      {
        type: "diff",
        title: "src/auth/refresh.ts",
        language: "ts",
        lines: [
          { kind: "context", text: "  const ttlMs = 30_000" },
          { kind: "context", text: "" },
          { kind: "remove", text: "  return reuseToken(session)" },
          { kind: "add", text: "  return rotateToken(session, ttlMs)" },
        ],
      },
    ])

    // Exact boundary caps pass
    expect(
      validateBlocks([
        {
          type: "diff",
          title: "t".repeat(DIFF_TITLE_MAX_CHARS),
          language: "l".repeat(DIFF_LANGUAGE_MAX_CHARS),
          lines: Array.from({ length: DIFF_MAX_LINES }, () => ({
            kind: "add",
            text: "x".repeat(DIFF_LINE_TEXT_MAX_CHARS),
          })),
        },
      ]),
    ).toHaveLength(1)

    expect(() => validateBlocks([{ type: "diff" }])).toThrow(/missing required field "lines"/i)
    expect(() => validateBlocks([{ type: "diff", lines: [] }])).toThrow(/non-empty array/i)
    expect(() =>
      validateBlocks([
        {
          type: "diff",
          lines: Array.from({ length: DIFF_MAX_LINES + 1 }, () => ({ kind: "context", text: "ok" })),
        },
      ]),
    ).toThrow(/at most 200/i)
    expect(() =>
      validateBlocks([{ type: "diff", lines: [{ kind: "modify", text: "bad kind" }] }]),
    ).toThrow(/kind must be one of/i)
    expect(() => validateBlocks([{ type: "diff", lines: [{ kind: "add", text: 42 }] }])).toThrow(
      /text must be a string/i,
    )
    expect(() =>
      validateBlocks([
        { type: "diff", lines: [{ kind: "add", text: "x".repeat(DIFF_LINE_TEXT_MAX_CHARS + 1) }] },
      ]),
    ).toThrow(/at most 300/i)
    expect(() =>
      validateBlocks([
        { type: "diff", title: "t".repeat(DIFF_TITLE_MAX_CHARS + 1), lines: [{ kind: "add", text: "a" }] },
      ]),
    ).toThrow(/at most 80/i)
    expect(() =>
      validateBlocks([
        {
          type: "diff",
          language: "l".repeat(DIFF_LANGUAGE_MAX_CHARS + 1),
          lines: [{ kind: "add", text: "a" }],
        },
      ]),
    ).toThrow(/at most 20/i)
    expect(() =>
      validateBlocks([{ type: "diff", lines: [{ kind: "add", text: "a", lineNo: 1 }] }]),
    ).toThrow(/unknown field/i)
    expect(() =>
      validateBlocks([{ type: "diff", lines: [{ kind: "add", text: "a" }], file: "a.ts" }]),
    ).toThrow(/unknown field/i)
  })

  test("gallery validates images, src schemes, caps, and unknown fields", () => {
    const blocks = validateBlocks([
      {
        type: "gallery",
        title: "  Northwind QA  ",
        images: [
          { src: "https://example.com/mobile.png", alt: "  Mobile layout  ", caption: "  390px view  " },
          { src: "http://localhost:3000/preview.jpg", alt: "Local preview" },
          { src: "/api/attachments/att-1", alt: "Uploaded attachment" },
          { src: "data:image/png;base64,iVBORw0KGgo=", alt: "PNG data URI" },
          { src: "data:image/jpeg;base64,/9j/4AAQ", alt: "JPEG data URI" },
          { src: "data:image/gif;base64,R0lGODlh", alt: "GIF data URI" },
          { src: "data:image/webp;base64,UklGRh4=", alt: "WebP data URI" },
        ],
      },
    ])
    expect(blocks).toEqual([
      {
        type: "gallery",
        title: "Northwind QA",
        images: [
          { src: "https://example.com/mobile.png", alt: "Mobile layout", caption: "390px view" },
          { src: "http://localhost:3000/preview.jpg", alt: "Local preview" },
          { src: "/api/attachments/att-1", alt: "Uploaded attachment" },
          { src: "data:image/png;base64,iVBORw0KGgo=", alt: "PNG data URI" },
          { src: "data:image/jpeg;base64,/9j/4AAQ", alt: "JPEG data URI" },
          { src: "data:image/gif;base64,R0lGODlh", alt: "GIF data URI" },
          { src: "data:image/webp;base64,UklGRh4=", alt: "WebP data URI" },
        ],
      },
    ])

    expect(() => validateBlocks([{ type: "gallery" }])).toThrow(/missing required field "images"/i)
    expect(() => validateBlocks([{ type: "gallery", images: [] }])).toThrow(/non-empty array/i)
    expect(() =>
      validateBlocks([
        {
          type: "gallery",
          images: Array.from({ length: GALLERY_MAX_IMAGES + 1 }, (_, i) => ({
            src: `https://example.com/${i}.png`,
            alt: `Shot ${i}`,
          })),
        },
      ]),
    ).toThrow(/at most 12/i)
    expect(() =>
      validateBlocks([{ type: "gallery", images: [{ src: "https://example.com/a.png" }] }]),
    ).toThrow(/missing or empty alt/i)
    expect(() =>
      validateBlocks([
        {
          type: "gallery",
          images: [{ src: "https://example.com/a.png", alt: "x".repeat(GALLERY_ALT_MAX_CHARS + 1) }],
        },
      ]),
    ).toThrow(/at most 200/i)
    expect(() =>
      validateBlocks([
        {
          type: "gallery",
          images: [
            {
              src: "https://example.com/a.png",
              alt: "Valid alt",
              caption: "x".repeat(GALLERY_CAPTION_MAX_CHARS + 1),
            },
          ],
        },
      ]),
    ).toThrow(/at most 200/i)
    expect(() =>
      validateBlocks([
        {
          type: "gallery",
          title: "x".repeat(GALLERY_TITLE_MAX_CHARS + 1),
          images: [{ src: "https://example.com/a.png", alt: "Valid alt" }],
        },
      ]),
    ).toThrow(/at most 80/i)

    // Disallowed src schemes
    const badSrcs = [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
      "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%2F%3E",
      "data:image/svg+xml;base64,PHN2Zz4=",
      "//evil.example/a.png",
      "/\\evil.example/a.png",
      "ftp://example.com/a.png",
      "https://",
      "https://example.com/a\n.png",
    ]
    for (const src of badSrcs) {
      expect(() =>
        validateBlocks([{ type: "gallery", images: [{ src, alt: "Bad src" }] }]),
      ).toThrow(/src/i)
    }
    expect(() =>
      validateBlocks([
        { type: "gallery", images: [{ src: "data:image/svg+xml,<svg/>", alt: "SVG" }] },
      ]),
    ).toThrow(/svg\+xml.*script risk/i)

    // Unknown fields
    expect(() =>
      validateBlocks([
        { type: "gallery", images: [{ src: "https://example.com/a.png", alt: "Ok", href: "https://x" }] },
      ]),
    ).toThrow(/unknown field/i)
    expect(() =>
      validateBlocks([
        { type: "gallery", images: [{ src: "https://example.com/a.png", alt: "Ok" }], columns: 4 },
      ]),
    ).toThrow(/unknown field/i)
  })

  test("all new blocks compose cleanly inside accordion items", () => {
    const blocks = validateBlocks([
      {
        type: "accordion",
        items: [
          {
            title: "Rollout report",
            blocks: [
              { type: "badge_row", badges: [{ label: "Canary", tone: "info" }] },
              { type: "metric", label: "P95", value: "310ms", delta: "-78%", tone: "ok" },
              { type: "divider", label: "Details" },
              { type: "before_after", before: { body: "1,420ms" }, after: { body: "310ms" } },
              { type: "steps", items: [{ title: "Migrated", status: "done" }, { title: "Canary", status: "current" }] },
              { type: "key_points", items: ["No regressions"] },
              {
                type: "calendar",
                month: "2026-12",
                title: "Daily error rate",
                days: [{ date: "2026-12-26", value: 0.1, tone: "ok" }],
              },
              { type: "map", label: "Northwind Civic Hall", address: "410 Harbor Ridge Rd, Cedar Port, OR 97014" },
              { type: "countdown", label: "Launch window", target: "2027-01-15" },
              {
                type: "quote",
                body: "Verified on staging.",
                author: "Orin",
                source: { label: "Relay #412", href: "/cards/relay-412", kind: "board" },
              },
              {
                type: "diff",
                title: "src/auth/refresh.ts",
                language: "ts",
                lines: [
                  { kind: "remove", text: "return reuseToken(session)" },
                  { kind: "add", text: "return rotateToken(session)" },
                ],
              },
              {
                type: "gallery",
                title: "QA shots",
                images: [{ src: "https://example.com/shot.png", alt: "Mobile QA shot" }],
              },
            ],
          },
        ],
      },
    ])
    expect(blocks).toHaveLength(1)
    if (blocks[0].type === "accordion") {
      expect(blocks[0].items[0].blocks?.map((b) => b.type)).toEqual([
        "badge_row",
        "metric",
        "divider",
        "before_after",
        "steps",
        "key_points",
        "calendar",
        "map",
        "countdown",
        "quote",
        "diff",
        "gallery",
      ])
    }
  })

  test("file block validates attachment_id cap, rejects unknown keys, and composes inside accordion", () => {
    expect(validateBlocks([{ type: "file", attachment_id: "  att-abc123  " }])).toEqual([
      { type: "file", attachment_id: "att-abc123" },
    ])
    expect(() => validateBlocks([{ type: "file" }])).toThrow(/missing required field "attachment_id"/i)
    expect(() => validateBlocks([{ type: "file", attachment_id: "   " }])).toThrow(/attachment_id/i)
    expect(() =>
      validateBlocks([{ type: "file", attachment_id: "a".repeat(FILE_ATTACHMENT_ID_MAX_CHARS + 1) }]),
    ).toThrow(/at most 128/i)
    expect(() => validateBlocks([{ type: "file", attachment_id: "att-1", preview: true }])).toThrow(/unknown field/i)

    const nested = validateBlocks([
      {
        type: "accordion",
        items: [{ title: "Evidence", blocks: [{ type: "file", attachment_id: "att-99" }] }],
      },
    ])
    expect(nested).toEqual([
      {
        type: "accordion",
        items: [{ title: "Evidence", blocks: [{ type: "file", attachment_id: "att-99" }] }],
      },
    ])
  })
})

describe("validateAttachments", () => {
  test("accepts standard MIME types, normalizes parameters, and rejects invalid formats", () => {
    const list = validateAttachments(
      [
        { id: "att-1", name: "shot.webp", mime: "IMAGE/WEBP", size: "42 KB" },
        { id: "att-2", name: "notes.txt", mime: "text/plain; charset=utf-8", size: "2 KB" },
        { id: "att-3", name: "archive.zip", mime: "application/zip", size: "1.2 MB" },
      ],
      "sage",
    )
    expect(list.map((a) => a.mime)).toEqual(["image/webp", "text/plain", "application/zip"])
    expect(list[0].from).toBe("sage")

    expect(() => validateAttachments([{ name: "bad.txt", mime: "not-a-mime" }], "sage")).toThrow(/invalid mime/i)
    expect(() => validateAttachments([{ name: "   ", mime: "text/plain" }], "sage")).toThrow(/name and mime/i)
  })
})

describe("validateBlocks map, countdown, and quote", () => {
  test("map accepts valid destination variants, boundary coords, and https href", () => {
    expect(
      validateBlocks([
        { type: "map", label: "  Northwind Civic Hall  ", address: "  410 Harbor Ridge Rd, Cedar Port, OR  " },
        { type: "map", label: "Cedar Port Station", query: "Cedar Port Station OR" },
        { type: "map", label: "Null Island", lat: 0, lng: 0 },
        {
          type: "map",
          label: "Polar Relay",
          lat: -90,
          lng: 180,
          href: "https://maps.northwind.example/dir?to=polar",
        },
      ]),
    ).toEqual([
      { type: "map", label: "Northwind Civic Hall", address: "410 Harbor Ridge Rd, Cedar Port, OR" },
      { type: "map", label: "Cedar Port Station", query: "Cedar Port Station OR" },
      { type: "map", label: "Null Island", lat: 0, lng: 0 },
      {
        type: "map",
        label: "Polar Relay",
        lat: -90,
        lng: 180,
        href: "https://maps.northwind.example/dir?to=polar",
      },
    ])
  })

  test("map rejects missing destinations, invalid coords, non-https href, caps, and unknown fields", () => {
    expect(() => validateBlocks([{ type: "map", address: "410 Harbor Ridge Rd" }])).toThrow(/missing required field "label"/i)
    expect(() => validateBlocks([{ type: "map", label: "   ", query: "Cedar Port" }])).toThrow(/missing or empty label/i)
    expect(() => validateBlocks([{ type: "map", label: "Northwind Hall" }])).toThrow(/at least one of query, address, or lat\+lng/i)
    expect(() =>
      validateBlocks([{ type: "map", label: "Only href", href: "https://maps.example/place" }]),
    ).toThrow(/at least one of query, address, or lat\+lng/i)

    expect(() => validateBlocks([{ type: "map", label: "Half coords", lat: 45.5 }])).toThrow(/lat and lng must both/i)
    expect(() => validateBlocks([{ type: "map", label: "Half coords", lng: -122.6 }])).toThrow(/lat and lng must both/i)
    expect(() => validateBlocks([{ type: "map", label: "Bad lat", lat: 90.01, lng: 0 }])).toThrow(/lat must be/i)
    expect(() => validateBlocks([{ type: "map", label: "Bad lat", lat: -91, lng: 0 }])).toThrow(/lat must be/i)
    expect(() => validateBlocks([{ type: "map", label: "Bad lng", lat: 0, lng: 180.5 }])).toThrow(/lng must be/i)
    expect(() => validateBlocks([{ type: "map", label: "Bad lng", lat: 0, lng: -181 }])).toThrow(/lng must be/i)
    expect(() => validateBlocks([{ type: "map", label: "NaN", lat: Number.NaN, lng: 0 }])).toThrow(/lat must be/i)
    expect(() => validateBlocks([{ type: "map", label: "Inf", lat: 0, lng: Number.POSITIVE_INFINITY }])).toThrow(/lng must be/i)
    expect(() => validateBlocks([{ type: "map", label: "Str", lat: "45.5", lng: "-122.6" }])).toThrow(/lat must be/i)

    expect(() =>
      validateBlocks([{ type: "map", label: "Hall", query: "Hall", href: "http://maps.example/dir" }]),
    ).toThrow(/valid https URL/i)
    expect(() =>
      validateBlocks([{ type: "map", label: "Hall", query: "Hall", href: "javascript:alert(1)" }]),
    ).toThrow(/valid https URL/i)
    expect(() =>
      validateBlocks([{ type: "map", label: "Hall", query: "Hall", href: "/local/path" }]),
    ).toThrow(/valid https URL/i)

    expect(() =>
      validateBlocks([{ type: "map", label: "x".repeat(MAP_LABEL_MAX_CHARS + 1), query: "Hall" }]),
    ).toThrow(/at most 80/i)
    expect(() =>
      validateBlocks([{ type: "map", label: "Hall", address: "x".repeat(MAP_ADDRESS_MAX_CHARS + 1) }]),
    ).toThrow(/at most 200/i)
    expect(() =>
      validateBlocks([{ type: "map", label: "Hall", query: "x".repeat(MAP_QUERY_MAX_CHARS + 1) }]),
    ).toThrow(/at most 200/i)
    expect(() =>
      validateBlocks([{ type: "map", label: "Hall", query: "Hall", zoom: 14 }]),
    ).toThrow(/unknown field/i)
  })

  test("countdown accepts valid ISO dates/datetimes, start < target, and note", () => {
    expect(
      validateBlocks([
        { type: "countdown", label: "  Renewal closes  ", target: "2027-01-15" },
        {
          type: "countdown",
          label: "Release cutoff",
          target: "2027-01-02T23:59:00Z",
          start: "2026-12-20T00:00:00Z",
          note: "  Freeze merges two hours prior.  ",
        },
        {
          type: "countdown",
          label: "Leap day target",
          target: "2028-02-29",
          start: "2028-02-01",
        },
      ]),
    ).toEqual([
      { type: "countdown", label: "Renewal closes", target: "2027-01-15" },
      {
        type: "countdown",
        label: "Release cutoff",
        target: "2027-01-02T23:59:00Z",
        start: "2026-12-20T00:00:00Z",
        note: "Freeze merges two hours prior.",
      },
      {
        type: "countdown",
        label: "Leap day target",
        target: "2028-02-29",
        start: "2028-02-01",
      },
    ])
  })

  test("countdown rejects invalid dates, start >= target, caps, and unknown fields", () => {
    expect(() => validateBlocks([{ type: "countdown", label: "Missing target" }])).toThrow(/missing required field "target"/i)
    expect(() => validateBlocks([{ type: "countdown", target: "2027-01-15" }])).toThrow(/missing required field "label"/i)
    expect(() => validateBlocks([{ type: "countdown", label: "Bad", target: "not-a-date" }])).toThrow(/valid ISO date/i)
    expect(() => validateBlocks([{ type: "countdown", label: "Human str", target: "January 15, 2027" }])).toThrow(/valid ISO date/i)
    expect(() => validateBlocks([{ type: "countdown", label: "No leap", target: "2026-02-29" }])).toThrow(/valid ISO date/i)
    expect(() => validateBlocks([{ type: "countdown", label: "Feb 30", target: "2026-02-30T12:00:00Z" }])).toThrow(/valid ISO date/i)
    expect(() => validateBlocks([{ type: "countdown", label: "Bad hour", target: "2026-12-31T25:00:00Z" }])).toThrow(/valid ISO date/i)

    expect(() =>
      validateBlocks([{ type: "countdown", label: "Bad start", target: "2027-01-15", start: "2026-02-30" }]),
    ).toThrow(/start must be a valid ISO date/i)
    expect(() =>
      validateBlocks([{ type: "countdown", label: "Empty start", target: "2027-01-15", start: "  " }]),
    ).toThrow(/start must be a valid ISO date/i)
    expect(() =>
      validateBlocks([{ type: "countdown", label: "Equal", target: "2027-01-15", start: "2027-01-15" }]),
    ).toThrow(/start must be before target/i)
    expect(() =>
      validateBlocks([
        { type: "countdown", label: "Reversed", target: "2027-01-15T10:00:00Z", start: "2027-01-15T12:00:00Z" },
      ]),
    ).toThrow(/start must be before target/i)

    expect(() =>
      validateBlocks([{ type: "countdown", label: "x".repeat(COUNTDOWN_LABEL_MAX_CHARS + 1), target: "2027-01-15" }]),
    ).toThrow(/at most 80/i)
    expect(() =>
      validateBlocks([
        { type: "countdown", label: "Cutoff", target: "2027-01-15", note: "x".repeat(COUNTDOWN_NOTE_MAX_CHARS + 1) },
      ]),
    ).toThrow(/at most 240/i)
    expect(() =>
      validateBlocks([{ type: "countdown", label: "Cutoff", target: "2027-01-15", tone: "warn" }]),
    ).toThrow(/unknown field/i)
  })

  test("quote accepts https and root-relative sources and enforces caps and unknown keys", () => {
    const exactBody = "q".repeat(QUOTE_BODY_MAX_CHARS)
    const exactAuthor = "a".repeat(QUOTE_AUTHOR_MAX_CHARS)
    const exactLabel = "s".repeat(QUOTE_SOURCE_LABEL_MAX_CHARS)

    expect(
      validateBlocks([
        {
          type: "quote",
          body: `  ${exactBody}  `,
          author: ` ${exactAuthor} `,
          source: { label: ` ${exactLabel} `, href: "https://relay.northwind.example/threads/412", kind: "board" },
        },
        {
          type: "quote",
          body: "Confirmed on the staging cluster.",
          author: "Alex Rivers",
          source: { label: "Card #412", href: "/cards/412?tab=details" },
        },
      ]),
    ).toEqual([
      {
        type: "quote",
        body: exactBody,
        author: exactAuthor,
        source: { label: exactLabel, href: "https://relay.northwind.example/threads/412", kind: "board" },
      },
      {
        type: "quote",
        body: "Confirmed on the staging cluster.",
        author: "Alex Rivers",
        source: { label: "Card #412", href: "/cards/412?tab=details" },
      },
    ])

    const validSource = { label: "Relay #412", href: "https://relay.northwind.example/threads/412" }

    expect(() => validateBlocks([{ type: "quote", body: "Hi", source: validSource }])).toThrow(/missing required field "author"/i)
    expect(() => validateBlocks([{ type: "quote", body: "Hi", author: "Orin" }])).toThrow(/missing required field "source"/i)
    expect(() => validateBlocks([{ type: "quote", body: "   ", author: "Orin", source: validSource }])).toThrow(/body/i)
    expect(() => validateBlocks([{ type: "quote", body: "Hi", author: "   ", source: validSource }])).toThrow(/author/i)
    expect(() =>
      validateBlocks([{ type: "quote", body: "x".repeat(QUOTE_BODY_MAX_CHARS + 1), author: "Orin", source: validSource }]),
    ).toThrow(/at most 1000/i)
    expect(() =>
      validateBlocks([{ type: "quote", body: "Hi", author: "x".repeat(QUOTE_AUTHOR_MAX_CHARS + 1), source: validSource }]),
    ).toThrow(/at most 80/i)
    expect(() =>
      validateBlocks([
        {
          type: "quote",
          body: "Hi",
          author: "Orin",
          source: { label: "x".repeat(QUOTE_SOURCE_LABEL_MAX_CHARS + 1), href: "/cards/1" },
        },
      ]),
    ).toThrow(/at most 80/i)

    for (const badHref of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "http://relay.northwind.example/412",
      "//evil.example/phish",
      "/\\evil.example",
      "#anchor",
      "relative/path",
      "mailto:orin@northwind.example",
    ]) {
      expect(() =>
        validateBlocks([{ type: "quote", body: "Hi", author: "Orin", source: { label: "Ref", href: badHref } }]),
      ).toThrow(/https URL or a root-relative path/i)
    }

    expect(() =>
      validateBlocks([
        { type: "quote", body: "Hi", author: "Orin", source: { label: "Ref", href: "/cards/1", kind: "wiki" } },
      ]),
    ).toThrow(/kind must be one of/i)
    expect(() =>
      validateBlocks([{ type: "quote", body: "Hi", author: "Orin", source: validSource, cite: "extra" }]),
    ).toThrow(/unknown field/i)
    expect(() =>
      validateBlocks([
        { type: "quote", body: "Hi", author: "Orin", source: { ...validSource, extra: true } },
      ]),
    ).toThrow(/unknown field/i)
  })
})

describe("validateBlocks poll and form", () => {
  test("poll accepts valid payloads, trims text, and rejects invalid shapes/caps/slugs/duplicates", () => {
    const blocks = validateBlocks([
      {
        type: "poll",
        id: "release-window_1",
        question: "  When should Sage deploy Northwind?  ",
        options: [
          { id: "tonight", label: "  Tonight  ", detail: "  Low traffic  " },
          { id: "tomorrow_am", label: "Tomorrow morning" },
        ],
        allow_change: false,
      },
    ])
    expect(blocks).toEqual([
      {
        type: "poll",
        id: "release-window_1",
        question: "When should Sage deploy Northwind?",
        options: [
          { id: "tonight", label: "Tonight", detail: "Low traffic" },
          { id: "tomorrow_am", label: "Tomorrow morning" },
        ],
        allow_change: false,
      },
    ])

    // Default allow_change omitted cleanly
    const defaultPoll = validateBlocks([
      {
        type: "poll",
        id: "p1",
        question: "Ship?",
        options: [
          { id: "yes", label: "Yes" },
          { id: "no", label: "No" },
        ],
      },
    ])
    expect(defaultPoll[0]).toEqual({
      type: "poll",
      id: "p1",
      question: "Ship?",
      options: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
    })

    // Bad slug ids
    for (const badId of ["", "UpperCase", "-leading", "_leading", "has space", "a".repeat(65)]) {
      expect(() =>
        validateBlocks([
          {
            type: "poll",
            id: badId,
            question: "Q?",
            options: [
              { id: "a", label: "A" },
              { id: "b", label: "B" },
            ],
          },
        ]),
      ).toThrow(/id must match/i)
    }

    // Option count bounds (2..8)
    expect(() =>
      validateBlocks([{ type: "poll", id: "p1", question: "Q?", options: [{ id: "a", label: "A" }] }]),
    ).toThrow(/2-8 items/i)
    expect(() =>
      validateBlocks([
        {
          type: "poll",
          id: "p1",
          question: "Q?",
          options: Array.from({ length: POLL_MAX_OPTIONS + 1 }, (_, i) => ({ id: `opt-${i}`, label: `Opt ${i}` })),
        },
      ]),
    ).toThrow(/at most 8/i)

    // Duplicate option id within poll
    expect(() =>
      validateBlocks([
        {
          type: "poll",
          id: "p1",
          question: "Q?",
          options: [
            { id: "same", label: "One" },
            { id: "same", label: "Two" },
          ],
        },
      ]),
    ).toThrow(/duplicate option id/i)

    // String length caps
    expect(() =>
      validateBlocks([
        {
          type: "poll",
          id: "p1",
          question: "x".repeat(POLL_QUESTION_MAX_CHARS + 1),
          options: [
            { id: "a", label: "A" },
            { id: "b", label: "B" },
          ],
        },
      ]),
    ).toThrow(/at most 200/i)
    expect(() =>
      validateBlocks([
        {
          type: "poll",
          id: "p1",
          question: "Q?",
          options: [
            { id: "a", label: "x".repeat(POLL_OPTION_LABEL_MAX_CHARS + 1) },
            { id: "b", label: "B" },
          ],
        },
      ]),
    ).toThrow(/at most 80/i)
    expect(() =>
      validateBlocks([
        {
          type: "poll",
          id: "p1",
          question: "Q?",
          options: [
            { id: "a", label: "A", detail: "x".repeat(POLL_OPTION_DETAIL_MAX_CHARS + 1) },
            { id: "b", label: "B" },
          ],
        },
      ]),
    ).toThrow(/at most 200/i)

    // Non-boolean allow_change & unknown keys
    expect(() =>
      validateBlocks([
        {
          type: "poll",
          id: "p1",
          question: "Q?",
          allow_change: "yes",
          options: [
            { id: "a", label: "A" },
            { id: "b", label: "B" },
          ],
        },
      ]),
    ).toThrow(/allow_change must be a boolean/i)
    expect(() =>
      validateBlocks([
        {
          type: "poll",
          id: "p1",
          question: "Q?",
          extra: 1,
          options: [
            { id: "a", label: "A" },
            { id: "b", label: "B" },
          ],
        },
      ]),
    ).toThrow(/unknown field/i)
    expect(() =>
      validateBlocks([
        {
          type: "poll",
          id: "p1",
          question: "Q?",
          options: [
            { id: "a", label: "A", votes: 3 },
            { id: "b", label: "B" },
          ],
        },
      ]),
    ).toThrow(/unknown field/i)
  })

  test("form accepts valid text/select/date fields and rejects invalid shapes/caps/types", () => {
    const blocks = validateBlocks([
      {
        type: "form",
        id: "handoff-form",
        title: "  Release handoff  ",
        fields: [
          { id: "target_date", label: "Target date", type: "date", required: true },
          {
            id: "region",
            label: "Region",
            type: "select",
            required: true,
            options: ["  us-east  ", "eu-central"],
            placeholder: "Choose region",
          },
          { id: "notes", label: "Notes", type: "text", placeholder: "Context", maxLength: 500 },
        ],
      },
    ])
    expect(blocks).toEqual([
      {
        type: "form",
        id: "handoff-form",
        title: "Release handoff",
        fields: [
          { id: "target_date", label: "Target date", type: "date", required: true },
          {
            id: "region",
            label: "Region",
            type: "select",
            required: true,
            options: ["us-east", "eu-central"],
            placeholder: "Choose region",
          },
          { id: "notes", label: "Notes", type: "text", placeholder: "Context", maxLength: 500 },
        ],
      },
    ])

    // Field count bounds (1..12)
    expect(() => validateBlocks([{ type: "form", id: "f1", fields: [] }])).toThrow(/1-12 items/i)
    expect(() =>
      validateBlocks([
        {
          type: "form",
          id: "f1",
          fields: Array.from({ length: FORM_MAX_FIELDS + 1 }, (_, i) => ({
            id: `f-${i}`,
            label: `Field ${i}`,
            type: "text",
          })),
        },
      ]),
    ).toThrow(/at most 12/i)

    // Duplicate field id, bad field type
    expect(() =>
      validateBlocks([
        {
          type: "form",
          id: "f1",
          fields: [
            { id: "dup", label: "One", type: "text" },
            { id: "dup", label: "Two", type: "date" },
          ],
        },
      ]),
    ).toThrow(/duplicate field id/i)
    expect(() =>
      validateBlocks([{ type: "form", id: "f1", fields: [{ id: "a", label: "A", type: "email" }] }]),
    ).toThrow(/type must be one of/i)

    // Select options rules
    expect(() =>
      validateBlocks([{ type: "form", id: "f1", fields: [{ id: "a", label: "A", type: "select", options: ["only-one"] }] }]),
    ).toThrow(/2-12 items/i)
    expect(() =>
      validateBlocks([
        {
          type: "form",
          id: "f1",
          fields: [
            {
              id: "a",
              label: "A",
              type: "select",
              options: Array.from({ length: FORM_SELECT_MAX_OPTIONS + 1 }, (_, i) => `Opt ${i}`),
            },
          ],
        },
      ]),
    ).toThrow(/at most 12/i)
    expect(() =>
      validateBlocks([
        {
          type: "form",
          id: "f1",
          fields: [{ id: "a", label: "A", type: "select", options: ["x".repeat(FORM_SELECT_OPTION_MAX_CHARS + 1), "B"] }],
        },
      ]),
    ).toThrow(/at most 80/i)
    expect(() =>
      validateBlocks([{ type: "form", id: "f1", fields: [{ id: "a", label: "A", type: "select", options: ["Same", "Same"] }] }]),
    ).toThrow(/duplicate select option/i)
    expect(() =>
      validateBlocks([{ type: "form", id: "f1", fields: [{ id: "a", label: "A", type: "text", options: ["A", "B"] }] }]),
    ).toThrow(/options is only allowed on select/i)

    // maxLength rules
    expect(() =>
      validateBlocks([{ type: "form", id: "f1", fields: [{ id: "a", label: "A", type: "text", maxLength: 0 }] }]),
    ).toThrow(/integer between 1 and 2000/i)
    expect(() =>
      validateBlocks([
        { type: "form", id: "f1", fields: [{ id: "a", label: "A", type: "text", maxLength: FORM_TEXT_ANSWER_MAX_CHARS + 1 }] },
      ]),
    ).toThrow(/integer between 1 and 2000/i)
    expect(() =>
      validateBlocks([{ type: "form", id: "f1", fields: [{ id: "a", label: "A", type: "date", maxLength: 10 }] }]),
    ).toThrow(/maxLength is only allowed on text/i)

    // Caps on title, field label, placeholder, unknown keys
    expect(() =>
      validateBlocks([
        { type: "form", id: "f1", title: "x".repeat(FORM_TITLE_MAX_CHARS + 1), fields: [{ id: "a", label: "A", type: "text" }] },
      ]),
    ).toThrow(/at most 120/i)
    expect(() =>
      validateBlocks([
        { type: "form", id: "f1", fields: [{ id: "a", label: "x".repeat(FORM_FIELD_LABEL_MAX_CHARS + 1), type: "text" }] },
      ]),
    ).toThrow(/at most 80/i)
    expect(() =>
      validateBlocks([
        {
          type: "form",
          id: "f1",
          fields: [{ id: "a", label: "A", type: "text", placeholder: "x".repeat(FORM_PLACEHOLDER_MAX_CHARS + 1) }],
        },
      ]),
    ).toThrow(/at most 120/i)
    expect(() =>
      validateBlocks([{ type: "form", id: "f1", submitLabel: "Go", fields: [{ id: "a", label: "A", type: "text" }] }]),
    ).toThrow(/unknown field/i)
    expect(() =>
      validateBlocks([{ type: "form", id: "f1", fields: [{ id: "a", label: "A", type: "text", defaultValue: "x" }] }]),
    ).toThrow(/unknown field/i)
  })

  test("rejects duplicate poll/form ids across card including accordion-nested blocks", () => {
    const poll = (id: string) => ({
      type: "poll",
      id,
      question: "Pick one",
      options: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
    })
    const form = (id: string) => ({
      type: "form",
      id,
      fields: [{ id: "note", label: "Note", type: "text" }],
    })

    // Top-level poll + form collision
    expect(() => validateBlocks([poll("shared-id"), form("shared-id")])).toThrow(/duplicate poll\/form block id/i)

    // Top-level + accordion-nested collision
    expect(() =>
      validateBlocks([
        poll("nested-dup"),
        { type: "accordion", items: [{ title: "More", blocks: [form("nested-dup")] }] },
      ]),
    ).toThrow(/duplicate poll\/form block id/i)

    // Two accordion items colliding
    expect(() =>
      validateBlocks([
        {
          type: "accordion",
          items: [
            { title: "One", blocks: [poll("acc-dup")] },
            { title: "Two", blocks: [form("acc-dup")] },
          ],
        },
      ]),
    ).toThrow(/duplicate poll\/form block id/i)

    // Distinct ids across top-level + accordion succeed and findInteractiveBlock locates both
    const valid = validateBlocks([
      poll("top-poll"),
      { type: "accordion", items: [{ title: "Details", blocks: [form("nested-form")] }] },
    ])
    expect(findInteractiveBlock(valid, "top-poll")?.type).toBe("poll")
    expect(findInteractiveBlock(valid, "nested-form")?.type).toBe("form")
    expect(findInteractiveBlock(valid, "missing")).toBeNull()
  })

  test("validatePollSubmission and validateFormSubmission enforce block definitions", () => {
    const poll = {
      type: "poll" as const,
      id: "window",
      question: "Deploy window?",
      options: [
        { id: "tonight", label: "Tonight" },
        { id: "tomorrow", label: "Tomorrow" },
      ],
    }
    expect(validatePollSubmission(poll, { optionId: "tonight" })).toEqual({
      optionId: "tonight",
      optionLabel: "Tonight",
    })
    expect(() => validatePollSubmission(poll, { optionId: "unknown" })).toThrow(/unknown optionId/i)
    expect(() => validatePollSubmission(poll, { answers: {} })).toThrow(/submit \{optionId\}/i)
    expect(() => validatePollSubmission(poll, { kind: "form", optionId: "tonight" })).toThrow(/is a poll/i)

    const form = {
      type: "form" as const,
      id: "handoff",
      fields: [
        { id: "when", label: "Date", type: "date" as const, required: true },
        { id: "region", label: "Region", type: "select" as const, required: true, options: ["us-east", "eu-central"] },
        { id: "note", label: "Note", type: "text" as const, maxLength: 20 },
      ],
    }
    expect(
      validateFormSubmission(form, { answers: { when: "2026-12-28", region: "us-east", note: "  Ready  " } }),
    ).toEqual({
      answers: { when: "2026-12-28", region: "us-east", note: "Ready" },
    })
    // Optional empty field omitted cleanly
    expect(validateFormSubmission(form, { answers: { when: "2024-02-29", region: "eu-central", note: "   " } })).toEqual({
      answers: { when: "2024-02-29", region: "eu-central" },
    })
    expect(() => validateFormSubmission(form, { answers: { region: "us-east" } })).toThrow(/missing required field "when"/i)
    expect(() => validateFormSubmission(form, { answers: { when: "2026-02-29", region: "us-east" } })).toThrow(/real YYYY-MM-DD/i)
    expect(() => validateFormSubmission(form, { answers: { when: "2026-12-28", region: "mars" } })).toThrow(/must be one of/i)
    expect(() =>
      validateFormSubmission(form, { answers: { when: "2026-12-28", region: "us-east", note: "x".repeat(21) } }),
    ).toThrow(/at most 20/i)
    expect(() =>
      validateFormSubmission(form, { answers: { when: "2026-12-28", region: "us-east", bogus: "1" } }),
    ).toThrow(/unknown field/i)
    expect(() => validateFormSubmission(form, { optionId: "tonight" })).toThrow(/submit \{answers\}/i)

    expect(isValidIsoDateOnly("2024-02-29")).toBe(true)
    expect(isValidIsoDateOnly("2026-02-29")).toBe(false)
    expect(isValidIsoDateOnly("2026-04-31")).toBe(false)
    expect(isValidIsoDateOnly("2026-13-01")).toBe(false)
    expect(isValidIsoDateOnly("2026-12-28T00:00:00Z")).toBe(false)
  })
})

describe("webhook validation", () => {
  test("validateWebhookUrl accepts https and exact loopback http URLs", () => {
    for (const url of [
      "https://receiver.northwind.example/webhooks/confucius",
      "https://receiver.northwind.example:8443/hook?source=relay",
      "http://localhost:18765/webhook",
      "http://127.0.0.1:8080/hook",
      "http://[::1]:9000/hook",
    ]) {
      expect(validateWebhookUrl(url)).toBe(url)
    }
    expect(validateWebhookUrl("  https://receiver.northwind.example/hook  ")).toBe(
      "https://receiver.northwind.example/hook",
    )
  })

  test("validateWebhookUrl rejects non-loopback http, subdomains, other schemes, and credentials", () => {
    for (const url of [
      "http://receiver.northwind.example/hook",
      "http://192.168.1.10:8080/hook",
      "http://10.0.0.5/hook",
      "http://.localhost:8080/hook",
      "http://foo.localhost:8080/hook",
      "http://localhost.evil.example/hook",
      "ftp://receiver.northwind.example/hook",
      "ws://receiver.northwind.example/hook",
      "file:///etc/passwd",
      "javascript:alert(1)",
    ]) {
      expect(() => validateWebhookUrl(url)).toThrow(/must use https/i)
    }

    for (const url of [
      "https://user:pass@receiver.northwind.example/hook",
      "https://user@receiver.northwind.example/hook",
      "https://:pass@receiver.northwind.example/hook",
      "http://user:pass@localhost:8080/hook",
      "http://user@127.0.0.1:8080/hook",
    ]) {
      expect(() => validateWebhookUrl(url)).toThrow(/embedded credentials/i)
    }

    expect(() => validateWebhookUrl("")).toThrow(/required/i)
    expect(() => validateWebhookUrl("not a url")).toThrow(/valid url/i)
    expect(() =>
      validateWebhookUrl(`https://receiver.northwind.example/${"a".repeat(WEBHOOK_URL_MAX_CHARS)}`),
    ).toThrow(/at most 2048/i)
  })

  test("validateWebhookUrl permits private/LAN http only when CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1", () => {
    const prev = process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE
    try {
      delete process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE
      expect(() => validateWebhookUrl("http://192.168.1.10:8080/hook")).toThrow(/must use https/i)
      expect(() => validateWebhookUrl("http://mac-mini.local:8080/hook")).toThrow(/must use https/i)
      expect(() => validateWebhookUrl("http://openclaw:8080/hook")).toThrow(/must use https/i)

      process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE = "1"
      for (const url of [
        "http://10.0.0.5:8080/hook",
        "http://172.16.4.2:8080/hook",
        "http://192.168.1.10:8080/hook",
        "http://169.254.1.2:8080/hook",
        "http://100.64.0.42:8080/hook",
        "http://[fe80::1]:8080/hook",
        "http://[fd7a:115c:a1e0::42]:8080/hook",
        "http://mac-mini.local:8080/hook",
        "http://host.docker.internal:8080/hook",
        "http://openclaw:8080/hook",
        "https://receiver.northwind.example/hook",
      ]) {
        expect(validateWebhookUrl(url)).toBe(url)
      }

      for (const url of [
        "http://receiver.northwind.example/hook",
        "http://8.8.8.8/hook",
        "http://100.128.0.1/hook",
        "http://.local:8080/hook",
      ]) {
        expect(() => validateWebhookUrl(url)).toThrow(/must use https/i)
      }
      expect(() => validateWebhookUrl("http://user:pass@192.168.1.10:8080/hook")).toThrow(/embedded credentials/i)
    } finally {
      if (prev === undefined) delete process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE
      else process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE = prev
    }
  })

  test("validateWebhookCreate and validateWebhookPatch validate fields, future events, and reject unknown keys", () => {
    const created = validateWebhookCreate({
      label: "  Northwind Relay  ",
      url: "https://relay.northwind.example/hooks",
      events: ["confucius.decide", "confucius.poll", "confucius.decide", "confucius.form"],
    })
    expect(created).toEqual({
      label: "Northwind Relay",
      url: "https://relay.northwind.example/hooks",
      events: ["confucius.decide", "confucius.poll", "confucius.form"],
      enabled: true,
    })

    expect(() =>
      validateWebhookCreate({
        url: "https://relay.northwind.example/hooks",
        events: ["confucius.decide"],
        secret: "cfs_caller_supplied",
      }),
    ).toThrow(/unknown field/i)

    expect(() =>
      validateWebhookCreate({
        url: "https://relay.northwind.example/hooks",
        events: [],
      }),
    ).toThrow(/non-empty array/i)

    expect(() =>
      validateWebhookCreate({
        url: "https://relay.northwind.example/hooks",
        events: ["bad event name!"],
      }),
    ).toThrow(/invalid characters/i)

    expect(() =>
      validateWebhookCreate({
        url: "https://relay.northwind.example/hooks",
        events: Array.from({ length: WEBHOOK_MAX_EVENTS + 1 }, (_, i) => `confucius.ev_${i}`),
      }),
    ).toThrow(/at most 20/i)

    expect(() =>
      validateWebhookCreate({
        label: "x".repeat(WEBHOOK_LABEL_MAX_CHARS + 1),
        url: "https://relay.northwind.example/hooks",
        events: ["confucius.decide"],
      }),
    ).toThrow(/at most 80/i)

    const patched = validateWebhookPatch({
      url: "http://127.0.0.1:4321/hook",
      enabled: false,
    })
    expect(patched).toEqual({
      url: "http://127.0.0.1:4321/hook",
      enabled: false,
    })

    expect(() => validateWebhookPatch({ enabled: "yes" })).toThrow(/boolean/i)
    expect(() => validateWebhookPatch({ secret: "cfs_nope" })).toThrow(/unknown field/i)
  })
})

describe("expires_at validation", () => {
  const basePush = {
    dedupe_key: "northwind-renewal",
    title: "Northwind server renewal",
    summary: "Renewal window closes tonight.",
  }

  test("accepts real ISO dates and datetimes on push and patch", () => {
    for (const valid of [
      "2026-12-26",
      "2024-02-29",
      "2026-12-26T18:30:00Z",
      "2026-12-26T18:30:00.250Z",
      "2026-12-26T18:30:00-05:00",
      "2026-12-26T18:30",
    ]) {
      expect(validatePush({ ...basePush, expires_at: valid }).expires_at).toBe(valid)
      expect(validatePatch({ expires_at: valid }).expires_at).toBe(valid)
    }
  })

  test("rejects garbage, non-ISO strings, and impossible calendar dates", () => {
    for (const bad of [
      "",
      "   ",
      "tomorrow",
      "not-a-date",
      "12/26/2026",
      "December 26, 2026",
      "2026",
      "2026-12",
      "2026-02-29",
      "2026-02-30",
      "2026-04-31T12:00:00Z",
      "2026-02-29T12:00:00Z",
      "2026-12-26T25:00:00Z",
      "2026-12-26T12:60:00Z",
      "2026-12-26T12:00:00+25:00",
      1234567890,
      {},
    ]) {
      expect(() => validatePush({ ...basePush, expires_at: bad })).toThrow(/expires_at/i)
      expect(() => validatePatch({ expires_at: bad })).toThrow(/expires_at/i)
    }
  })

  test("allows null to clear expires_at on patch and push, while omitted leaves it undefined", () => {
    expect(validatePatch({ expires_at: null }).expires_at).toBeNull()
    expect(validatePatch({ title: "No expiry change" }).expires_at).toBeUndefined()
    expect(validatePush({ ...basePush, expires_at: null }).expires_at).toBeNull()
    expect(validatePush(basePush).expires_at).toBeUndefined()
  })
})

describe("idempotency key validation", () => {
  test("accepts valid 8..128 printable ASCII keys without spaces", () => {
    expect(validateIdempotencyKey("12345678")).toBe("12345678")
    expect(validateIdempotencyKey("550e8400-e29b-41d4-a716-446655440000")).toBe(
      "550e8400-e29b-41d4-a716-446655440000",
    )
    const boundary = `!${"a".repeat(IDEMPOTENCY_KEY_MAX_LENGTH - 2)}~`
    expect(boundary.length).toBe(IDEMPOTENCY_KEY_MAX_LENGTH)
    expect(validateIdempotencyKey(boundary)).toBe(boundary)
  })

  test("rejects keys outside length bounds, with spaces, control chars, or non-ASCII", () => {
    for (const bad of [
      "",
      "a".repeat(IDEMPOTENCY_KEY_MIN_LENGTH - 1),
      "a".repeat(IDEMPOTENCY_KEY_MAX_LENGTH + 1),
      "has space123",
      " leading123",
      "trailing123 ",
      "tab\there123",
      "newline\n1234",
      "del\x7fchar1234",
      "café-key-1234",
      12345678,
      true,
    ]) {
      expect(() => validateIdempotencyKey(bad)).toThrow(/8-128 printable ASCII/i)
    }
  })

  test("extractIdempotencyKey prefers header over body and returns null when absent", () => {
    const reqNoHeader = new Request("http://localhost/api/cards", { method: "POST" })
    expect(extractIdempotencyKey(reqNoHeader, {})).toBeNull()
    expect(extractIdempotencyKey(reqNoHeader, { idempotency_key: null })).toBeNull()
    expect(extractIdempotencyKey(reqNoHeader, { idempotency_key: "body-key-1234" })).toBe("body-key-1234")

    const reqWithHeader = new Request("http://localhost/api/cards", {
      method: "POST",
      headers: { "Idempotency-Key": "header-key-1234" },
    })
    expect(extractIdempotencyKey(reqWithHeader, { idempotency_key: "body-key-1234" })).toBe("header-key-1234")
    expect(extractIdempotencyKey(reqWithHeader, { idempotency_key: "bad" })).toBe("header-key-1234")

    const reqBadHeader = new Request("http://localhost/api/cards", {
      method: "POST",
      headers: { "Idempotency-Key": "short" },
    })
    expect(() => extractIdempotencyKey(reqBadHeader, { idempotency_key: "body-key-1234" })).toThrow(
      /8-128 printable ASCII/i,
    )
  })

  test("validatePush excludes idempotency_key from provided fields", () => {
    const pushed = validatePush({
      idempotency_key: "body-key-1234",
      dedupe_key: "deploy-check",
      title: "Deploy check",
      summary: "All tests green.",
    })
    expect(pushed.provided).not.toContain("idempotency_key")
    expect(pushed.provided).toContain("title")
  })
})

describe("validateRelations", () => {
  test("accepts valid kinds, trims card_id, allows unknown target ids, and dedupes duplicates", () => {
    const out = validateRelations([
      { card_id: "  card-b  ", kind: "blocked_by" },
      { card_id: "card-b", kind: "blocked_by" },
      { card_id: "card-c", kind: "blocks" },
      { card_id: "future-unpushed-id", kind: "related" },
      { card_id: "card-b", kind: "related" },
    ])
    expect(out).toEqual([
      { card_id: "card-b", kind: "blocked_by" },
      { card_id: "card-c", kind: "blocks" },
      { card_id: "future-unpushed-id", kind: "related" },
      { card_id: "card-b", kind: "related" },
    ])
    expect(validateRelations(undefined)).toEqual([])
    expect(validateRelations(null)).toEqual([])
  })

  test("rejects self-relations on validateRelations, assertNoSelfRelations, and validatePatch", () => {
    expect(() =>
      validateRelations([{ card_id: "card-a", kind: "blocked_by" }], { selfCardId: "card-a" }),
    ).toThrow(/cannot relate to itself/i)
    expect(() =>
      assertNoSelfRelations("card-a", [{ card_id: "card-a", kind: "related" }]),
    ).toThrow(/cannot relate to itself/i)
    expect(() =>
      validatePatch({ relations: [{ card_id: "card-a", kind: "blocks" }] }, "card-a"),
    ).toThrow(/cannot relate to itself/i)
  })

  test("enforces cap of 20 relations", () => {
    const atCap = Array.from({ length: RELATIONS_MAX_ITEMS }, (_, i) => ({
      card_id: `card-${i}`,
      kind: "related",
    }))
    expect(validateRelations(atCap)).toHaveLength(RELATIONS_MAX_ITEMS)

    const overCap = [...atCap, { card_id: "card-overflow", kind: "related" }]
    expect(() => validateRelations(overCap)).toThrow(/at most 20/i)
  })

  test("rejects bad kind, unknown keys, missing/overlong card_id, and non-array payloads", () => {
    expect(() => validateRelations("card-b")).toThrow(/must be an array/i)
    expect(() => validateRelations(["card-b"])).toThrow(/must be an object/i)
    expect(() => validateRelations([{ card_id: "card-b", kind: "depends_on" }])).toThrow(
      /kind must be one of: blocked_by, blocks, related/i,
    )
    expect(() => validateRelations([{ card_id: "card-b", kind: "related", derived: true }])).toThrow(
      /unknown field/i,
    )
    expect(() => validateRelations([{ card_id: "   ", kind: "related" }])).toThrow(/card_id/i)
    expect(() =>
      validateRelations([{ card_id: "x".repeat(RELATION_CARD_ID_MAX_CHARS + 1), kind: "related" }]),
    ).toThrow(/at most/i)
  })

  test("integrates with validatePush and validatePatch", () => {
    const pushed = validatePush({
      dedupe_key: "rel-push",
      title: "Deploy Northwind API",
      summary: "Waiting on schema migration.",
      relations: [
        { card_id: "card-mig", kind: "blocked_by" },
        { card_id: "card-mig", kind: "blocked_by" },
      ],
    })
    expect(pushed.relations).toEqual([{ card_id: "card-mig", kind: "blocked_by" }])

    const patched = validatePatch({ relations: [{ card_id: "card-other", kind: "blocks" }] }, "card-self")
    expect(patched.relations).toEqual([{ card_id: "card-other", kind: "blocks" }])

    const untouched = validatePatch({ title: "Renamed" }, "card-self")
    expect(untouched.relations).toBeUndefined()
  })
})
