import { describe, expect, test } from "bun:test"
import {
  buildActivity,
  groupActivityByDay,
  humanizeActivityKind,
} from "./activity"
import type { Card, HistoryEntry } from "./types"

const NOW = new Date("2026-12-26T18:00:00.000Z").getTime()

function resolveName(id: string): string {
  const names: Record<string, string> = {
    owner: "Alex Rivers",
    system: "Confucius",
    sage: "Sage",
    atlas: "Atlas",
    wren: "Wren",
    orin: "Orin",
  }
  return names[id] ?? id
}

function makeFixtureCard(
  overrides: Partial<Pick<Card, "source_agent" | "history" | "responses" | "chat" | "events">> = {},
): Pick<Card, "source_agent" | "history" | "responses" | "chat" | "events"> {
  return {
    source_agent: "sage",
    history: [
      { at: "2026-12-24T10:00:00.000Z", who: "sage", kind: "created", note: "Card created from Relay #412" },
      { at: "2026-12-25T15:00:00.000Z", who: "sage", kind: "updated", note: "CI rerun finished on Northwind" },
      { at: "2026-12-26T14:00:00.000Z", who: "owner", kind: "responded", note: "Round 1: Keep merge hold" },
      { at: "2026-12-26T14:00:00.000Z", who: "system", kind: "delivered", note: "Sage fetched the decision" },
    ],
    responses: [
      {
        id: "dec-1",
        round: 1,
        at: "2026-12-26T14:00:00.000Z",
        optionId: "hold",
        optionLabel: "Keep merge hold",
        delivery: "acked",
        attempts: 1,
        lastAttemptAt: "2026-12-26T14:00:00.000Z",
        answers: [
          {
            questionId: "q1",
            prompt: "Hold PR #75 until CI passes?",
            optionId: "hold",
            optionLabel: "Keep merge hold",
            displayLabel: "Keep merge hold",
          },
        ],
      },
    ],
    chat: [
      {
        id: "msg-1",
        at: "2026-12-25T16:30:00.000Z",
        from: "orin",
        body: "Second rotation failed on staging.",
        suggestion: { by: "orin", summary: "Include the staging rotation trace." },
      },
      {
        id: "msg-2",
        at: "2026-12-26T16:00:00.000Z",
        from: "owner",
        body: "Ping me once the patch lands.",
      },
    ],
    events: [
      {
        id: "ev-past",
        card_id: "card-1",
        source_agent: "atlas",
        title: "Staging freeze",
        start_at: "2026-12-25T12:00:00.000Z",
        created_at: "2026-12-24T10:00:00.000Z",
        updated_at: "2026-12-24T10:00:00.000Z",
      },
      {
        id: "ev-future-late",
        card_id: "card-1",
        source_agent: "sage",
        title: "Northwind production cutover",
        start_at: "2026-12-30T17:00:00.000Z",
        end_at: "2026-12-30T18:30:00.000Z",
        created_at: "2026-12-24T10:00:00.000Z",
        updated_at: "2026-12-24T10:00:00.000Z",
      },
      {
        id: "ev-future-soon",
        card_id: "card-1",
        source_agent: "wren",
        title: "Release readiness check",
        start_at: "2026-12-28",
        created_at: "2026-12-24T10:00:00.000Z",
        updated_at: "2026-12-24T10:00:00.000Z",
      },
    ],
    ...overrides,
  }
}

describe("buildActivity", () => {
  test("merges history, responses, chat, and calendar events and dedupes paired responded entries", () => {
    const card = makeFixtureCard()
    const items = buildActivity(card, { now: NOW, resolveActorName: resolveName })

    // 4 history + 1 response (deduped with responded history) + 2 chat + 3 events = 9 items
    expect(items).toHaveLength(9)

    const respondedItems = items.filter((i) => i.kind === "responded")
    expect(respondedItems).toHaveLength(1)
    expect(respondedItems[0].id).toBe("response-dec-1")
    expect(respondedItems[0].label).toBe("Responded: Keep merge hold")
    expect(respondedItems[0].detail).toBe("Hold PR #75 until CI passes?")
    expect(respondedItems[0].actor).toEqual({ role: "owner", id: "owner", name: "Alex Rivers" })
    expect(respondedItems[0].delivery).toBe("acked")

    // Chat suggestion carries the suggesting agent and flag
    const suggestion = items.find((i) => i.id === "chat-msg-1")
    expect(suggestion?.kind).toBe("chat")
    expect(suggestion?.suggestion).toBe(true)
    expect(suggestion?.actor).toEqual({ role: "agent", id: "orin", name: "Orin" })
    expect(suggestion?.detail).toBe("Include the staging rotation trace.")

    // Calendar events carry title and formatted date/range detail
    const cutover = items.find((i) => i.id === "event-ev-future-late")
    expect(cutover?.kind).toBe("event")
    expect(cutover?.label).toBe("Northwind production cutover")
    expect(cutover?.upcoming).toBe(true)
    expect(cutover?.endAt).toBe("2026-12-30T18:30:00.000Z")
    expect(cutover?.detail).toBeTruthy()
  })

  test("places future events first (soonest-first) and past/present activity latest-first with stable causal tie-breaking", () => {
    const card = makeFixtureCard()
    const items = buildActivity(card, { now: NOW, resolveActorName: resolveName })

    expect(items.map((i) => i.id)).toEqual([
      // Upcoming calendar events pinned first, soonest-first
      "event-ev-future-soon",
      "event-ev-future-late",
      // Past/present items latest-first
      "chat-msg-2", // Dec 26 16:00
      "history-3-delivered-2026-12-26T14:00:00.000Z", // Dec 26 14:00 (later seq than responded)
      "response-dec-1", // Dec 26 14:00 (inherits history index 2 seq)
      "chat-msg-1", // Dec 25 16:30
      "history-1-updated-2026-12-25T15:00:00.000Z", // Dec 25 15:00
      "event-ev-past", // Dec 25 12:00
      "history-0-created-2026-12-24T10:00:00.000Z", // Dec 24 10:00
    ])
  })

  test("dedupes dismissal history entry with zero-answer dismissal response round", () => {
    const card = makeFixtureCard({
      events: [],
      chat: [],
      history: [
        { at: "2026-12-26T10:00:00.000Z", who: "sage", kind: "created", note: "Card created" },
        { at: "2026-12-26T11:00:00.000Z", who: "owner", kind: "dismissed", note: "Already handled in standup" },
      ],
      responses: [
        {
          id: "dec-dismiss",
          round: 1,
          at: "2026-12-26T11:00:01.000Z",
          answers: [],
          note: "Already handled in standup",
          delivery: "delivered",
          attempts: 1,
        },
      ],
    })

    const items = buildActivity(card, { now: NOW, resolveActorName: resolveName })
    expect(items).toHaveLength(2)
    expect(items[0].kind).toBe("dismissed")
    expect(items[0].label).toBe("Dismissed")
    expect(items[0].detail).toBe("Already handled in standup")
    expect(items[0].delivery).toBe("delivered")
  })

  test("preserves custom answer text and multi-question answers from response rounds", () => {
    const card = makeFixtureCard({
      events: [],
      chat: [],
      history: [],
      responses: [
        {
          id: "dec-multi",
          round: 2,
          at: "2026-12-26T15:00:00.000Z",
          delivery: "recorded",
          attempts: 1,
          answers: [
            {
              questionId: "q1",
              prompt: "Ship Friday?",
              optionId: "custom",
              optionLabel: "Custom",
              displayLabel: "Wait until Monday morning",
              value: "Wait until Monday morning",
            },
            {
              questionId: "q2",
              prompt: "Log hours?",
              optionId: "exact",
              optionLabel: "Log exact hours",
              value: "2.5",
            },
          ],
        },
      ],
    })

    const items = buildActivity(card, { now: NOW, resolveActorName: resolveName })
    expect(items).toHaveLength(1)
    expect(items[0].label).toBe("Responded (Round 2)")
    expect(items[0].detail).toContain("Ship Friday?: Wait until Monday morning")
    expect(items[0].detail).toContain("Log hours?: Log exact hours: 2.5")
  })

  test("handles unknown legacy history kinds and invalid timestamps safely without em dashes", () => {
    const unknownEntry = {
      at: "2026-12-26T12:00:00.000Z",
      who: "atlas",
      kind: "legacy_escalation_event" as HistoryEntry["kind"],
      note: "",
    }
    const badDateEntry: HistoryEntry = {
      at: "not-a-real-date",
      who: "system",
      kind: "stale",
      note: "Marked stale after 7 days",
    }

    const items = buildActivity(
      makeFixtureCard({
        events: [],
        chat: [],
        responses: [],
        history: [badDateEntry, unknownEntry],
      }),
      { now: NOW, resolveActorName: resolveName },
    )

    expect(items).toHaveLength(2)
    expect(items[0].kind).toBe("legacy_escalation_event")
    expect(items[0].label).toBe("Legacy escalation event")
    expect(items[1].id).toContain("stale")
    expect(Number.isFinite(items[1].atMs)).toBe(false)
    expect(humanizeActivityKind("  ")).toBe("Activity")

    for (const item of items) {
      expect(item.label).not.toContain("\u2014")
      expect(item.detail ?? "").not.toContain("\u2014")
    }
  })

  test("groups items into Upcoming, Today, Yesterday, and formatted dates", () => {
    // Use local midday for deterministic Today/Yesterday/earlier day boundaries.
    const localNow = new Date(2026, 11, 26, 14, 0, 0).getTime()
    const todayIso = new Date(2026, 11, 26, 10, 0, 0).toISOString()
    const yesterdayIso = new Date(2026, 11, 25, 11, 0, 0).toISOString()
    const earlierIso = new Date(2026, 11, 22, 9, 0, 0).toISOString()

    const card = makeFixtureCard({
      responses: [],
      chat: [],
      history: [
        { at: earlierIso, who: "sage", kind: "created", note: "Opened" },
        { at: yesterdayIso, who: "sage", kind: "updated", note: "Refreshed metrics" },
        { at: todayIso, who: "owner", kind: "status_check", note: "Asked agent to check status" },
      ],
      events: [
        {
          id: "ev-today-date-only",
          card_id: "card-1",
          source_agent: "sage",
          title: "All-day billing check",
          start_at: "2026-12-26",
          created_at: earlierIso,
          updated_at: earlierIso,
        },
        {
          id: "ev-future",
          card_id: "card-1",
          source_agent: "wren",
          title: "Northwind quarterly review",
          start_at: "2026-12-29",
          created_at: earlierIso,
          updated_at: earlierIso,
        },
      ],
    })

    const items = buildActivity(card, { now: localNow, resolveActorName: resolveName })
    const groups = groupActivityByDay(items, localNow)

    expect(groups.map((g) => g.label)).toEqual([
      "Upcoming",
      "Today",
      "Yesterday",
      expect.stringContaining("Dec 22"),
    ])
    expect(groups[0].upcoming).toBe(true)
    expect(groups[0].items.map((i) => i.id)).toEqual(["event-ev-future"])
    // Date-only event for today lands in Today (not Upcoming)
    expect(groups[1].items.map((i) => i.id)).toContain("event-ev-today-date-only")
    expect(groups[1].items.map((i) => i.id)).toContain(`history-2-status_check-${todayIso}`)
  })
})
