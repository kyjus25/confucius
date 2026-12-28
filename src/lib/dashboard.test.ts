import { describe, expect, test } from "bun:test"
import type { Card } from "./types"
import {
  buildYourDay,
  DASHBOARD_OVERVIEW_LABEL,
  DASHBOARD_OVERVIEW_TAB_ID,
  dashboardSpanClass,
  groupDashboardSections,
  isTodayCardFresh,
  normalizeDashboardSection,
  resolveActiveDashboardTab,
  resolveDashboardLayout,
  selectDashboardCards,
  sortDashboardCards,
} from "./dashboard"

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: overrides.id ?? "card-1",
    schema_version: 1,
    created_at: "2026-12-27T08:00:00",
    updated_at: "2026-12-27T10:00:00",
    events: [],
    source_agent: "sage",
    intent: "track",
    title: "Track card",
    summary: "Current state.",
    urgency: "normal",
    tags: [],
    status: "open",
    dedupe_key: overrides.dedupe_key ?? overrides.id ?? "track-1",
    links: [],
    relates_to: [],
    relations: [],
    components: [],
    questions: [],
    responses: [],
    provenance: { basis: "test", infoAge: "2026-12-27T10:00:00" },
    history: [],
    history_summary: [],
    chat: [],
    attachments: [],
    ...overrides,
  }
}

describe("resolveDashboardLayout", () => {
  test("infers full-width chart widget when chart is paired with stat_row or has >= 10 points", () => {
    const paired = makeCard({
      components: [
        { type: "stat_row", stats: [{ label: "Today", value: "1,840" }] },
        {
          type: "chart",
          variant: "line",
          x: "day",
          series: [{ key: "kcal", label: "Calories" }],
          data: [{ day: "Mon", kcal: 2100 }],
        },
      ],
    })
    expect(resolveDashboardLayout(paired)).toEqual({
      widget: "chart",
      span: "full",
      order: undefined,
      inferred: { span: true, widget: true },
    })

    const manyPoints = makeCard({
      components: [
        {
          type: "chart",
          variant: "line",
          x: "day",
          series: [{ key: "kcal", label: "Calories" }],
          data: Array.from({ length: 12 }, (_, i) => ({ day: `D${i + 1}`, kcal: 2000 + i * 10 })),
        },
      ],
    })
    expect(resolveDashboardLayout(manyPoints)).toEqual({
      widget: "chart",
      span: "full",
      order: undefined,
      inferred: { span: true, widget: true },
    })
  })

  test("infers two-thirds chart widget for a standalone shorter chart", () => {
    const weight = makeCard({
      components: [
        {
          type: "chart",
          variant: "line",
          x: "week",
          series: [{ key: "weight", label: "Weight" }],
          data: [
            { week: "W1", weight: 190 },
            { week: "W2", weight: 189 },
            { week: "W3", weight: 188 },
          ],
        },
      ],
    })
    expect(resolveDashboardLayout(weight)).toEqual({
      widget: "chart",
      span: "two-thirds",
      order: undefined,
      inferred: { span: true, widget: true },
    })
  })

  test("infers stat widget (third for 1-2 stats, half for 3+ stats)", () => {
    const singleMetric = makeCard({
      components: [{ type: "metric", label: "Steps", value: "9,420", delta: "+14%", tone: "ok" }],
    })
    expect(resolveDashboardLayout(singleMetric)).toEqual({
      widget: "stat",
      span: "third",
      order: undefined,
      inferred: { span: true, widget: true },
    })

    const threeStats = makeCard({
      components: [
        {
          type: "stat_row",
          stats: [
            { label: "A", value: "1" },
            { label: "B", value: "2" },
            { label: "C", value: "3" },
          ],
        },
      ],
    })
    expect(resolveDashboardLayout(threeStats)).toEqual({
      widget: "stat",
      span: "half",
      order: undefined,
      inferred: { span: true, widget: true },
    })
  })

  test("infers timeline and agenda widgets as half span", () => {
    const timeline = makeCard({
      components: [{ type: "timeline", events: [{ at: "2026-12-27T10:00:00Z", title: "Deployed" }] }],
    })
    expect(resolveDashboardLayout(timeline)).toMatchObject({ widget: "timeline", span: "half" })

    const agenda = makeCard({
      components: [{ type: "agenda", items: [{ at: "2027-01-22T20:00:00", title: "Concert" }] }],
    })
    expect(resolveDashboardLayout(agenda)).toMatchObject({ widget: "agenda", span: "half" })
  })

  test("infers compact standard third for single progress/countdown and half otherwise", () => {
    const reading = makeCard({
      components: [{ type: "progress", label: "Books", value: 4, max: 12 }],
    })
    expect(resolveDashboardLayout(reading)).toMatchObject({ widget: "standard", span: "third" })

    const batches = makeCard({
      components: [
        { type: "progress", label: "Batch 1", value: 10, max: 10 },
        { type: "progress", label: "Batch 2", value: 5, max: 10 },
      ],
    })
    expect(resolveDashboardLayout(batches)).toMatchObject({ widget: "standard", span: "half" })
  })

  test("honors explicit dashboard overrides while inferring omitted fields", () => {
    const partial = makeCard({
      dashboard: { span: "full", order: 2 },
      components: [
        {
          type: "chart",
          variant: "line",
          x: "w",
          series: [{ key: "v", label: "V" }],
          data: [{ w: "1", v: 10 }],
        },
      ],
    })
    expect(resolveDashboardLayout(partial)).toEqual({
      widget: "chart",
      span: "full",
      order: 2,
      inferred: { span: false, widget: true },
    })
  })

  test("maps spans to responsive 6-col desktop classes and sorts by order then date", () => {
    expect(dashboardSpanClass("full")).toBe("md:col-span-6")
    expect(dashboardSpanClass("two-thirds")).toBe("md:col-span-6 lg:col-span-4")
    expect(dashboardSpanClass("half")).toBe("md:col-span-3")
    expect(dashboardSpanClass("third")).toBe("md:col-span-3 lg:col-span-2")

    const now = new Date(2026, 11, 27, 12, 0).getTime()
    const a = makeCard({ id: "a", updated_at: "2026-12-27T09:00:00" })
    const b = makeCard({ id: "b", dashboard: { order: 2 }, updated_at: "2026-12-27T08:00:00" })
    const c = makeCard({ id: "c", dashboard: { order: 1 }, updated_at: "2026-12-26T08:00:00" })
    const d = makeCard({ id: "d", deadline: "2026-12-29", updated_at: "2026-12-25T08:00:00" })
    expect(sortDashboardCards([a, b, c, d], now).map((x) => x.id)).toEqual(["c", "b", "d", "a"])
  })
})

describe("buildYourDay and selectDashboardCards", () => {
  const now = new Date(2026, 11, 27, 12, 0, 0).getTime() // Dec 27, 2026 12:00 local

  test("excludes life-tagged future concerts card from Your day and keeps it in Dashboard", () => {
    const concerts = makeCard({
      id: "concerts-2027",
      dedupe_key: "concerts-2027",
      intent: "track",
      title: "Upcoming concerts",
      tags: ["life", "music"],
      updated_at: new Date(2026, 11, 27, 11, 0).toISOString(),
      events: [
        {
          id: "ev-2027",
          card_id: "concerts-2027",
          title: "Khruangbin",
          start_at: "2027-01-22T20:00:00",
          created_at: "2026-12-27T11:00:00",
          updated_at: "2026-12-27T11:00:00",
        },
      ],
      components: [
        {
          type: "agenda",
          items: [
            { at: "2027-01-22T20:00:00", title: "Khruangbin" },
            { at: "2027-05-08T19:00:00", title: "Spring festival" },
          ],
        },
      ],
    })

    const yourDay = buildYourDay([concerts], now)
    expect(yourDay.mode).toBe("summary")
    if (yourDay.mode === "summary") {
      expect(yourDay.events).toHaveLength(0)
      expect(yourDay.dueToday).toHaveLength(0)
      expect(yourDay.decisionsToday).toHaveLength(0)
      expect(yourDay.staleTodayCard).toBeUndefined()
    }

    const dashboard = selectDashboardCards([concerts], now)
    expect(dashboard.map((c) => c.id)).toEqual(["concerts-2027"])
  })

  test("selects a fresh dedupe_key='today' track card for Your day and excludes it from Dashboard", () => {
    const todayCard = makeCard({
      id: "today-card",
      dedupe_key: "today",
      intent: "track",
      title: "Today",
      updated_at: new Date(2026, 11, 27, 9, 30).toISOString(),
    })
    const calories = makeCard({ id: "cal", dedupe_key: "daily-calories", intent: "track" })

    const yourDay = buildYourDay([todayCard, calories], now)
    expect(yourDay).toEqual({ mode: "card", card: todayCard })
    expect(selectDashboardCards([todayCard, calories], now).map((c) => c.id)).toEqual(["cal"])
  })

  test("treats stale today card (updated on earlier day or dated for another day) as stale and falls back to real today data", () => {
    const staleToday = makeCard({
      id: "stale-today",
      dedupe_key: "today",
      intent: "track",
      title: "Today",
      updated_at: new Date(2026, 11, 24, 15, 0).toISOString(),
    })
    expect(isTodayCardFresh(staleToday, now)).toBe(false)

    const futureDatedToday = makeCard({
      id: "future-today",
      dedupe_key: "today",
      deadline: "2027-01-15",
      updated_at: new Date(2026, 11, 27, 11, 0).toISOString(),
    })
    expect(isTodayCardFresh(futureDatedToday, now)).toBe(false)

    const eventCard = makeCard({
      id: "dentist-note",
      intent: "note",
      title: "Dentist",
      events: [
        {
          id: "ev-today",
          card_id: "dentist-note",
          title: "Dentist checkup",
          start_at: new Date(2026, 11, 27, 15, 0).toISOString(),
          created_at: new Date(2026, 11, 20, 10, 0).toISOString(),
          updated_at: new Date(2026, 11, 20, 10, 0).toISOString(),
        },
        {
          id: "ev-next-year",
          card_id: "dentist-note",
          title: "Next year follow-up",
          start_at: "2027-06-15T14:00:00",
          created_at: new Date(2026, 11, 20, 10, 0).toISOString(),
          updated_at: new Date(2026, 11, 20, 10, 0).toISOString(),
        },
      ],
    })

    const dueCard = makeCard({
      id: "due-today",
      intent: "decide",
      urgency: "urgent",
      title: "Approve server renewal",
      deadline: "2026-12-27",
      created_at: new Date(2026, 11, 27, 8, 0).toISOString(),
      updated_at: new Date(2026, 11, 27, 8, 0).toISOString(),
    })

    const decisionCard = makeCard({
      id: "decision-today",
      intent: "decide",
      urgency: "today",
      title: "Review PR #81",
      created_at: new Date(2026, 11, 27, 9, 0).toISOString(),
      updated_at: new Date(2026, 11, 27, 9, 0).toISOString(),
    })

    const futureDue = makeCard({
      id: "due-later",
      intent: "act",
      urgency: "normal",
      title: "Renew domain",
      deadline: "2027-02-02",
      created_at: new Date(2026, 11, 27, 9, 0).toISOString(),
      updated_at: new Date(2026, 11, 27, 9, 0).toISOString(),
    })

    const yourDay = buildYourDay([staleToday, eventCard, dueCard, decisionCard, futureDue], now)
    expect(yourDay.mode).toBe("summary")
    if (yourDay.mode === "summary") {
      expect(yourDay.staleTodayCard?.id).toBe("stale-today")
      expect(yourDay.events.map((e) => e.event.id)).toEqual(["ev-today"])
      expect(yourDay.dueToday.map((c) => c.id)).toEqual(["due-today"])
      // due-today is deduped out of decisionsToday so it isn't listed twice
      expect(yourDay.decisionsToday.map((c) => c.id)).toEqual(["decision-today"])
    }
  })

  test("includes multi-day calendar events spanning today and excludes closed cards", () => {
    const spanning = makeCard({
      id: "trip",
      intent: "track",
      events: [
        {
          id: "ev-span",
          card_id: "trip",
          title: "Winter break trip",
          start_at: "2026-12-25",
          end_at: "2026-12-29",
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      ],
    })
    const closed = makeCard({
      id: "closed-card",
      intent: "decide",
      status: "done",
      deadline: "2026-12-27",
      events: [
        {
          id: "ev-closed",
          card_id: "closed-card",
          title: "Already done",
          start_at: "2026-12-27",
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      ],
    })

    const yourDay = buildYourDay([spanning, closed], now)
    expect(yourDay.mode).toBe("summary")
    if (yourDay.mode === "summary") {
      expect(yourDay.events.map((e) => e.event.id)).toEqual(["ev-span"])
      expect(yourDay.dueToday).toHaveLength(0)
    }
  })
})

describe("dashboard section tabs grouping, ordering, and fallback", () => {
  const now = new Date(2026, 11, 27, 12, 0, 0).getTime()

  test("returns hasSections=false and keeps all cards in Work when no card declares a section", () => {
    const a = makeCard({ id: "a", dashboard: { order: 2 } })
    const b = makeCard({ id: "b", dashboard: { order: 1 } })
    const model = groupDashboardSections([a, b], now)

    expect(model.hasSections).toBe(false)
    expect(model.defaultTabId).toBe(DASHBOARD_OVERVIEW_TAB_ID)
    expect(model.tabs).toHaveLength(1)
    expect(model.tabs[0]).toMatchObject({
      id: DASHBOARD_OVERVIEW_TAB_ID,
      label: DASHBOARD_OVERVIEW_LABEL,
      isOverview: true,
    })
    expect(model.tabs[0].cards.map((c) => c.id)).toEqual(["b", "a"])
    expect(resolveActiveDashboardTab(model, "Money").id).toBe(DASHBOARD_OVERVIEW_TAB_ID)
  })

  test("groups unsectioned cards into Work first and orders sections deterministically by min card order then name", () => {
    const overview2 = makeCard({ id: "ov-2", dashboard: { order: 5 } })
    const overview1 = makeCard({ id: "ov-1", dashboard: { order: 2 } })
    const money2 = makeCard({ id: "m-2", dashboard: { section: "Money", order: 20 } })
    const money1 = makeCard({ id: "m-1", dashboard: { section: "Money", order: 4 } })
    const health = makeCard({ id: "h-1", dashboard: { section: "Health", order: 1 } })
    const home = makeCard({ id: "ho-1", dashboard: { section: "Home", order: 4 } })
    const trips = makeCard({ id: "t-1", dashboard: { section: "Trips" } })
    const goals = makeCard({ id: "g-1", dashboard: { section: "Goals" } })

    // Shuffle order of inputs to prove determinism.
    const input = [trips, money2, overview2, home, goals, health, overview1, money1]
    const model = groupDashboardSections(input, now)

    expect(model.hasSections).toBe(true)
    expect(model.defaultTabId).toBe(DASHBOARD_OVERVIEW_TAB_ID)
    expect(model.tabs.map((t) => t.label)).toEqual([
      "Work",
      "Health", // minOrder 1
      "Home", // minOrder 4, "Home" < "Money"
      "Money", // minOrder 4
      "Goals", // unordered, "Goals" < "Trips"
      "Trips", // unordered
    ])
    expect(model.tabs[0].cards.map((c) => c.id)).toEqual(["ov-1", "ov-2"])
    expect(model.tabs.find((t) => t.label === "Money")?.cards.map((c) => c.id)).toEqual(["m-1", "m-2"])
  })

  test("merges sections case-insensitively, normalizes Work/Overview, and omits Work when all cards have sections", () => {
    expect(normalizeDashboardSection("  Health  ")).toBe("Health")
    expect(normalizeDashboardSection("   ")).toBeUndefined()
    expect(normalizeDashboardSection("Overview")).toBeUndefined()
    expect(normalizeDashboardSection("overview")).toBeUndefined()
    expect(normalizeDashboardSection("Work")).toBeUndefined()

    const h1 = makeCard({ id: "h-1", dashboard: { section: "Health", order: 1 } })
    const h2 = makeCard({ id: "h-2", dashboard: { section: "health", order: 2 } })
    const m1 = makeCard({ id: "m-1", dashboard: { section: "Money", order: 3 } })

    const model = groupDashboardSections([m1, h2, h1], now)
    expect(model.hasSections).toBe(true)
    expect(model.tabs.map((t) => t.label)).toEqual(["Health", "Money"])
    expect(model.defaultTabId).toBe("health")
    expect(model.tabs[0].cards.map((c) => c.id)).toEqual(["h-1", "h-2"])
    expect(resolveDashboardLayout(h1).section).toBe("Health")
  })

  test("falls back to Work when a selected section disappears after a live update", () => {
    const overview = makeCard({ id: "ov-1" })
    const health = makeCard({ id: "h-1", dashboard: { section: "Health", order: 1 } })
    const money = makeCard({ id: "m-1", dashboard: { section: "Money", order: 2 } })

    const before = groupDashboardSections([overview, health, money], now)
    expect(resolveActiveDashboardTab(before, "Money").label).toBe("Money")
    expect(resolveActiveDashboardTab(before, "money").label).toBe("Money")
    expect(resolveActiveDashboardTab(before, "overview").label).toBe("Work")

    // Money card closed/removed -> Money tab disappears; selection falls back to Work.
    const after = groupDashboardSections([overview, health], now)
    expect(after.tabs.map((t) => t.label)).toEqual(["Work", "Health"])
    expect(resolveActiveDashboardTab(after, "Money").label).toBe("Work")
    expect(resolveActiveDashboardTab(after, "money").id).toBe(DASHBOARD_OVERVIEW_TAB_ID)
  })
})
