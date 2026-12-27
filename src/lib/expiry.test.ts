import { describe, expect, test } from "bun:test"
import {
  EXPIRING_SOON_MS,
  expiredLabel,
  expiryRelative,
  expiryState,
  formatExpiryDate,
  isExpired,
  parseExpiryMs,
} from "./expiry"
import { groupInbox, isInboxView, needsAnswerCount } from "./selectors"
import type { Card, CardStatus } from "./types"

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const NOW = Date.parse("2026-12-26T12:00:00.000Z")

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: overrides.id ?? "card-1",
    schema_version: 1,
    created_at: new Date(NOW - 2 * HOUR).toISOString(),
    updated_at: new Date(NOW - HOUR).toISOString(),
    events: [],
    source_agent: "sage",
    intent: "decide",
    title: "Northwind renewal quote",
    summary: "Vendor quote holds until Friday.",
    urgency: "normal",
    tags: [],
    status: "open",
    dedupe_key: "northwind-quote",
    links: [],
    relates_to: [],
    relations: [],
    components: [],
    questions: [],
    responses: [],
    provenance: { basis: "Relay thread #412", infoAge: new Date(NOW - HOUR).toISOString() },
    history: [],
    history_summary: [],
    chat: [],
    attachments: [],
    ...overrides,
  }
}

describe("expiry helpers (parseExpiryMs, expiryState, isExpired)", () => {
  test("classifies open card boundaries: active, soon, exact instant expired, past expired", () => {
    const active = makeCard({ expires_at: new Date(NOW + EXPIRING_SOON_MS + 60_000).toISOString() })
    expect(expiryState(active, NOW)).toBe("active")
    expect(isExpired(active, NOW)).toBe(false)

    const soon = makeCard({ expires_at: new Date(NOW + EXPIRING_SOON_MS).toISOString() })
    expect(expiryState(soon, NOW)).toBe("soon")
    expect(isExpired(soon, NOW)).toBe(false)

    const exact = makeCard({ expires_at: new Date(NOW).toISOString() })
    expect(expiryState(exact, NOW)).toBe("expired")
    expect(isExpired(exact, NOW)).toBe(true)

    const past = makeCard({ expires_at: new Date(NOW - 1).toISOString() })
    expect(expiryState(past, NOW)).toBe("expired")
    expect(isExpired(past, NOW)).toBe(true)
  })

  test("handles date-only YYYY-MM-DD as end of that local calendar day", () => {
    const dayStart = new Date(2026, 11, 26, 0, 0, 0, 0).getTime()
    const dayEnd = new Date(2026, 11, 26, 23, 59, 59, 999).getTime()
    const nextDayStart = new Date(2026, 11, 27, 0, 0, 0, 0).getTime()

    const card = makeCard({ expires_at: "2026-12-26" })
    expect(parseExpiryMs("2026-12-26")).toBe(nextDayStart)
    expect(isExpired(card, dayStart)).toBe(false)
    expect(isExpired(card, dayEnd)).toBe(false)
    expect(expiryState(card, dayEnd)).toBe("soon")
    expect(isExpired(card, nextDayStart)).toBe(true)
    expect(expiryState(card, nextDayStart)).toBe("expired")
  })

  test("flags snoozed cards past expires_at, excludes responded and all frozen statuses", () => {
    const pastIso = new Date(NOW - DAY).toISOString()

    expect(isExpired(makeCard({ status: "snoozed", expires_at: pastIso }), NOW)).toBe(true)
    expect(expiryState(makeCard({ status: "snoozed", expires_at: pastIso }), NOW)).toBe("expired")

    // Responded cards await the agent, not owner debt, so they are not expired-flagged.
    expect(isExpired(makeCard({ status: "responded", expires_at: pastIso }), NOW)).toBe(false)
    expect(expiryState(makeCard({ status: "responded", expires_at: pastIso }), NOW)).toBe("none")

    const frozen: CardStatus[] = ["done", "dismissed", "resolved", "withdrawn", "acknowledged"]
    for (const status of frozen) {
      expect(isExpired(makeCard({ status, expires_at: pastIso }), NOW)).toBe(false)
      expect(expiryState(makeCard({ status, expires_at: pastIso }), NOW)).toBe("none")
    }

    // Unknown legacy status never crashes or flags.
    expect(isExpired({ status: "legacy_unknown" as CardStatus, expires_at: pastIso }, NOW)).toBe(false)
  })

  test("falls back safely on missing or corrupt legacy expires_at values", () => {
    for (const bad of [undefined, "", "   ", "not-a-date", "2026-02-30"]) {
      expect(parseExpiryMs(bad)).toBeNull()
      expect(isExpired(makeCard({ expires_at: bad }), NOW)).toBe(false)
      expect(expiryState(makeCard({ expires_at: bad }), NOW)).toBe("none")
      expect(expiryRelative(bad, NOW)).toBeNull()
    }
    expect(formatExpiryDate(undefined, NOW)).toBe("")
    expect(expiredLabel(undefined, NOW)).toBe("Expired")
    expect(expiredLabel("2026-12-24T18:00:00.000Z", NOW)).toMatch(/^Expired Dec 24/)
    expect(expiredLabel("2026-12-24T18:00:00.000Z", NOW)).not.toContain("\u2014")
  })
})

describe("groupInbox and needsAnswerCount with expired cards", () => {
  test("moves expired open cards out of Today/Needs Review/Stale/Know and excludes them from review counts", () => {
    const pastIso = new Date(NOW - 3 * HOUR).toISOString()
    const futureIso = new Date(NOW + 2 * DAY).toISOString()
    const staleCreated = new Date(NOW - 10 * DAY).toISOString()

    const cards: Card[] = [
      makeCard({ id: "today-active", urgency: "today", expires_at: futureIso }),
      makeCard({ id: "review-active", urgency: "normal" }),
      makeCard({ id: "stale-active", urgency: "normal", created_at: staleCreated }),
      makeCard({ id: "fyi-active", intent: "know" }),
      // Expired open cards across urgency, stale age, and know intent:
      makeCard({ id: "expired-urgent", urgency: "urgent", expires_at: pastIso }),
      makeCard({ id: "expired-stale", urgency: "normal", created_at: staleCreated, expires_at: pastIso }),
      makeCard({ id: "expired-fyi", intent: "know", expires_at: pastIso }),
      // Snoozed (still in future) + expired stays in snoozed (no double count).
      makeCard({
        id: "snoozed-expired",
        status: "snoozed",
        snoozed_until: new Date(NOW + DAY).toISOString(),
        expires_at: pastIso,
      }),
      // Overdue snooze + expired returns directly into expired (not review).
      makeCard({
        id: "snooze-overdue-expired",
        status: "snoozed",
        snoozed_until: new Date(NOW - HOUR).toISOString(),
        expires_at: pastIso,
      }),
      // Responded and done with past expires_at stay in their own buckets.
      makeCard({ id: "responded-past", status: "responded", expires_at: pastIso }),
      makeCard({ id: "done-past", status: "done", expires_at: pastIso }),
      // Track card never enters inbox groups.
      makeCard({ id: "track-expired", intent: "track", expires_at: pastIso }),
    ]

    const g = groupInbox(cards, NOW)

    expect(isInboxView("expired")).toBe(true)
    expect(g.today.map((c) => c.id)).toEqual(["today-active"])
    expect(g.review.map((c) => c.id)).toEqual(["review-active"])
    expect(g.stale.map((c) => c.id)).toEqual(["stale-active"])
    expect(g.fyi.map((c) => c.id)).toEqual(["fyi-active"])
    expect(g.expired.map((c) => c.id)).toEqual([
      "expired-urgent",
      "expired-stale",
      "expired-fyi",
      "snooze-overdue-expired",
    ])
    expect(g.snoozed.map((c) => c.id)).toEqual(["snoozed-expired"])
    expect(g.responded.map((c) => c.id)).toEqual(["responded-past"])
    expect(g.done.map((c) => c.id)).toEqual(["done-past"])

    // No double counting: active review total and needsAnswerCount exclude expired cards.
    expect(g.total).toBe(4) // today + review + stale + fyi
    expect(needsAnswerCount(cards, NOW)).toBe(3) // today + review + stale (excludes fyi & expired)
  })
})
