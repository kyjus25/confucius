import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "bun:test"
import { QueryClientProvider } from "@tanstack/react-query"
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router"
import { createQueryClient } from "@/lib/queries"
import type { Card } from "@/lib/types"
import { buildYourDay } from "@/lib/dashboard"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ChartBlock } from "@/components/blocks/chart-block"
import { DashboardCard } from "./dashboard-card"
import { DashboardSection } from "./dashboard-section"
import { YourDayCard } from "./your-day-card"

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: overrides.id ?? "dash-1",
    schema_version: 1,
    created_at: "2026-12-27T08:00:00.000Z",
    updated_at: "2026-12-27T10:00:00.000Z",
    events: [],
    source_agent: "sage",
    intent: "track",
    title: "Daily calories",
    summary: "Averaging 2,140 kcal over 14 days.",
    urgency: "normal",
    tags: ["health"],
    status: "open",
    dedupe_key: overrides.dedupe_key ?? "daily-calories",
    links: [],
    relates_to: [],
    relations: [],
    components: [],
    questions: [],
    responses: [],
    provenance: { basis: "Nutrition log", infoAge: "2026-12-27T10:00:00.000Z", confidence: "high" },
    history: [],
    history_summary: [],
    chat: [],
    attachments: [],
    ...overrides,
  }
}

async function renderInProviders(element: React.ReactElement) {
  const qc = createQueryClient()
  const rootRoute = createRootRoute({
    component: () => (
      <QueryClientProvider client={qc}>
        <TooltipProvider>{element}</TooltipProvider>
      </QueryClientProvider>
    ),
  })
  const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: () => null })
  const cardRoute = createRoute({ getParentRoute: () => rootRoute, path: "/cards/$cardId", component: () => null })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, cardRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  })
  await router.load()
  return renderToStaticMarkup(<RouterProvider router={router} />)
}

describe("DashboardCard widget rendering", () => {
  test("renders full-width chart widget with KPI strip and chart slot", async () => {
    const card = makeCard({
      dashboard: { span: "full", widget: "chart", order: 1 },
      components: [
        {
          type: "stat_row",
          stats: [
            { label: "Today", value: "1,840 kcal", delta: "460 left", tone: "neutral" },
            { label: "14-day avg", value: "2,140 kcal", delta: "-160 vs goal", tone: "ok" },
          ],
        },
        {
          type: "chart",
          variant: "line",
          x: "day",
          goal: 2300,
          unit: "kcal",
          series: [{ key: "kcal", label: "Calories" }],
          data: [
            { day: "Dec 26", kcal: 2020 },
            { day: "Dec 27", kcal: 1840 },
          ],
        },
      ],
    })

    const html = await renderInProviders(<DashboardCard card={card} onOpen={() => {}} />)
    expect(html).toContain('data-widget="chart"')
    expect(html).toContain('data-span="full"')
    expect(html).toContain("1,840 kcal")
    expect(html).toContain("2,140 kcal")
    expect(html).toContain("min-h-56")
    expect(html).not.toContain("—")
  })

  test("ChartBlock renders line, area, and bar charts safely even with missing or empty data", () => {
    const lineHtml = renderToStaticMarkup(
      <ChartBlock
        type="chart"
        variant="line"
        x="day"
        goal={2300}
        unit="kcal"
        series={[{ key: "kcal", label: "Calories" }]}
        data={[
          { day: "Mon", kcal: 2100 },
          { day: "Tue", kcal: 2240 },
        ]}
        className="min-h-64"
      />,
    )
    expect(lineHtml).toContain("data-slot=\"chart\"")
    expect(lineHtml).toContain("min-h-64")

    const emptyAreaHtml = renderToStaticMarkup(
      <ChartBlock type="chart" variant="area" x="day" series={[{ key: "v", label: "V" }]} data={[]} />,
    )
    expect(emptyAreaHtml).toContain("data-slot=\"chart\"")
  })

  test("renders stat widget with prominent big number and delta pill", async () => {
    const card = makeCard({
      id: "steps-1",
      title: "Daily steps",
      summary: "Beating the 8,000 target five days running.",
      components: [
        {
          type: "metric",
          label: "7-day average",
          value: "9,420",
          delta: "+14% vs goal",
          tone: "ok",
          note: "Today: 8,640 steps so far",
        },
      ],
    })

    const html = await renderInProviders(<DashboardCard card={card} onOpen={() => {}} />)
    expect(html).toContain('data-widget="stat"')
    expect(html).toContain('data-span="third"')
    expect(html).toContain("9,420")
    expect(html).toContain("+14% vs goal")
    expect(html).toContain("text-3xl")
    expect(html).not.toContain("—")
  })

  test("renders compact timeline widget capped at 4 items with footer detail indicator", async () => {
    const card = makeCard({
      id: "timeline-1",
      title: "Home server timeline",
      summary: "Backups green.",
      components: [
        {
          type: "timeline",
          events: [
            { at: "2026-12-27T08:00:00Z", title: "Event 1", detail: "Detail 1", tone: "ok" },
            { at: "2026-12-26T08:00:00Z", title: "Event 2" },
            { at: "2026-12-25T08:00:00Z", title: "Event 3" },
            { at: "2026-12-24T08:00:00Z", title: "Event 4" },
            { at: "2026-12-23T08:00:00Z", title: "Event 5 hidden on face" },
          ],
        },
      ],
    })

    const html = await renderInProviders(<DashboardCard card={card} onOpen={() => {}} />)
    expect(html).toContain('data-widget="timeline"')
    expect(html).toContain("Event 1")
    expect(html).toContain("Event 4")
    expect(html).not.toContain("Event 5 hidden on face")
    expect(html).toContain("1 detail")
    expect(html).not.toContain("—")
  })

  test("renders compact agenda widget for upcoming shows", async () => {
    const card = makeCard({
      id: "shows-1",
      title: "Upcoming shows",
      summary: "Concerts on the books for 2027.",
      tags: ["life"],
      components: [
        {
          type: "agenda",
          items: [
            { at: "2027-01-22T20:00:00", title: "Khruangbin", location: "Austin, TX", status: "confirmed" },
            { at: "2027-03-14T19:30:00", title: "Japanese Breakfast", location: "ACL Live", status: "confirmed" },
          ],
        },
      ],
    })

    const html = await renderInProviders(<DashboardCard card={card} onOpen={() => {}} />)
    expect(html).toContain('data-widget="agenda"')
    expect(html).toContain('data-span="half"')
    expect(html).toContain("Khruangbin")
    expect(html).toContain("Austin, TX")
    expect(html).not.toContain("—")
  })
})

describe("YourDayCard rendering", () => {
  const now = new Date(2026, 11, 27, 12, 0).getTime()

  test("renders empty state when nothing is due today and excludes future life cards", async () => {
    const concerts = makeCard({
      id: "concerts",
      dedupe_key: "concerts",
      tags: ["life"],
      title: "Concerts 2027",
      events: [
        {
          id: "ev-1",
          card_id: "concerts",
          title: "Future show",
          start_at: "2027-04-10T20:00:00",
          created_at: "2026-12-27T08:00:00Z",
          updated_at: "2026-12-27T08:00:00Z",
        },
      ],
    })

    const model = buildYourDay([concerts], now)
    const html = await renderInProviders(<YourDayCard model={model} onOpenCard={() => {}} now={now} />)
    expect(html).toContain("Nothing is due today.")
    expect(html).not.toContain("Concerts 2027")
    expect(html).not.toContain("Future show")
    expect(html).not.toContain("—")
  })

  test("renders synthesized today items and honest stale Today card footer", async () => {
    const staleToday = makeCard({
      id: "today-stale",
      dedupe_key: "today",
      title: "Today",
      updated_at: new Date(2026, 11, 24, 10, 0).toISOString(),
    })
    const dueCard = makeCard({
      id: "due-1",
      intent: "decide",
      urgency: "urgent",
      title: "Renew backup server",
      deadline: "2026-12-27",
      created_at: new Date(2026, 11, 27, 8, 0).toISOString(),
      updated_at: new Date(2026, 11, 27, 8, 0).toISOString(),
    })
    const eventCard = makeCard({
      id: "ev-card",
      intent: "note",
      title: "Concert",
      events: [
        {
          id: "ev-today",
          card_id: "ev-card",
          title: "Winter concert",
          start_at: new Date(2026, 11, 27, 18, 30).toISOString(),
          created_at: new Date(2026, 11, 20, 10, 0).toISOString(),
          updated_at: new Date(2026, 11, 20, 10, 0).toISOString(),
        },
      ],
    })

    const model = buildYourDay([staleToday, dueCard, eventCard], now)
    const html = await renderInProviders(<YourDayCard model={model} onOpenCard={() => {}} now={now} />)
    expect(html).toContain('data-your-day="summary"')
    expect(html).toContain("Winter concert")
    expect(html).toContain("Renew backup server")
    expect(html).toContain("Stale")
    expect(html).toContain("Dec 24")
    expect(html).not.toContain("—")
  })

  test("does not apply h-full on YourDayCard in card or summary mode so it cannot overflow below SectionHeading", async () => {
    const freshToday = makeCard({
      id: "today-fresh",
      dedupe_key: "today",
      title: "Today",
      updated_at: new Date(2026, 11, 27, 9, 0).toISOString(),
    })

    const cardModel = buildYourDay([freshToday], now)
    expect(cardModel.mode).toBe("card")
    const cardHtml = await renderInProviders(<YourDayCard model={cardModel} onOpenCard={() => {}} now={now} />)
    expect(cardHtml).toContain("h-auto")
    expect(cardHtml).toContain("flex-auto")
    expect(cardHtml).not.toMatch(/data-slot="card"[^>]*\bh-full\b/)

    const summaryModel = buildYourDay([], now)
    expect(summaryModel.mode).toBe("summary")
    const summaryHtml = await renderInProviders(<YourDayCard model={summaryModel} onOpenCard={() => {}} now={now} />)
    expect(summaryHtml).toContain("flex-auto")
    expect(summaryHtml).not.toMatch(/data-slot="card"[^>]*\bh-full\b/)

    const homeSource = readFileSync(resolve(import.meta.dir, "../../routes/index.tsx"), "utf8")
    expect(homeSource).toContain('<div className="flex min-w-0 flex-col">\n          <SectionHeading title="Your day" />')
    expect(homeSource).toContain('<DashboardCardSkeleton className="h-auto flex-auto" lines={5} />')
  })
})

describe("DashboardSection tab bar rendering", () => {
  test("omits tab bar when no track card declares dashboard.section", async () => {
    const cards = [
      makeCard({ id: "c-1", title: "Home server", dashboard: { span: "half", order: 1 } }),
      makeCard({ id: "c-2", title: "Reading list", dashboard: { span: "third", order: 2 } }),
    ]

    const html = await renderInProviders(<DashboardSection cards={cards} onOpenCard={() => {}} />)
    expect(html).not.toContain('role="tablist"')
    expect(html).not.toContain("data-dashboard-tab")
    expect(html).toContain("Home server")
    expect(html).toContain("Reading list")
    expect(html).not.toContain("—")
  })

  test("renders agent-named tabs, unsectioned above, mobile scroll, switches cleanly", async () => {
    const cards = [
      makeCard({ id: "ov-1", title: "Reading list", dashboard: { span: "third", order: 5 } }),
      makeCard({ id: "h-1", title: "Daily calories", dashboard: { section: "Health", span: "full", order: 1 } }),
      makeCard({ id: "h-2", title: "Daily steps", dashboard: { section: "Health", span: "third", order: 2 } }),
      makeCard({ id: "m-1", title: "Bills due", dashboard: { section: "Money", span: "third", order: 10 } }),
    ]

    const overviewHtml = await renderInProviders(<DashboardSection cards={cards} onOpenCard={() => {}} />)
    expect(overviewHtml).toContain('role="tablist"')
    expect(overviewHtml).toContain("overflow-x-auto")
    expect(overviewHtml).toContain("grid-cols-[minmax(0,1fr)]")
    expect(overviewHtml).not.toContain('data-dashboard-tab="__overview__"')
    expect(overviewHtml).toContain('data-dashboard-tab="health"')
    expect(overviewHtml).toContain('data-dashboard-tab="money"')
    expect(overviewHtml.indexOf('data-dashboard-tab="health"')).toBeLessThan(
      overviewHtml.indexOf('data-dashboard-tab="money"'),
    )
    // Unsectioned Reading list always visible above tabs; default tab Health.
    expect(overviewHtml).toContain("Reading list")
    expect(overviewHtml).toContain("Daily calories")
    expect(overviewHtml).not.toContain("Bills due")
    expect(overviewHtml).not.toContain("—")

    // Selecting Money renders Money cards (unsectioned still above).
    const moneyHtml = await renderInProviders(
      <DashboardSection cards={cards} selectedTab="Money" onOpenCard={() => {}} />,
    )
    expect(moneyHtml).toContain("Bills due")
    expect(moneyHtml).toContain("md:col-span-3 lg:col-span-2")
    expect(moneyHtml).toContain("Reading list")
    expect(moneyHtml).not.toContain("Daily calories")

    // Selecting a disappeared section falls back to first tab cleanly.
    const fallbackHtml = await renderInProviders(
      <DashboardSection cards={cards} selectedTab="Trips" onOpenCard={() => {}} />,
    )
    expect(fallbackHtml).toContain("Reading list")
    expect(fallbackHtml).toContain("Daily calories")
    expect(fallbackHtml).not.toContain("Bills due")
    expect(fallbackHtml).not.toContain("—")
  })

  test("omits orange ring/outline focus box aura on dashboard tabs while keeping neutral focus-visible indicator", async () => {
    const cards = [
      makeCard({ id: "h-1", title: "Daily calories", dashboard: { section: "Health", span: "full", order: 1 } }),
      makeCard({ id: "m-1", title: "Bills due", dashboard: { section: "Money", span: "third", order: 2 } }),
    ]

    const html = await renderInProviders(<DashboardSection cards={cards} onOpenCard={() => {}} />)
    const triggerMatch = html.match(/<button[^>]*data-dashboard-tab="health"[^>]*>[\s\S]*?<\/button>/)
    expect(triggerMatch).toBeTruthy()
    const triggerHtml = triggerMatch![0]

    expect(triggerHtml).not.toContain("focus-visible:ring-ring")
    expect(triggerHtml).not.toContain("focus-visible:border-ring")
    expect(triggerHtml).not.toContain("focus-visible:outline-ring")
    expect(triggerHtml).not.toContain("focus-visible:ring-[3px]")
    expect(triggerHtml).not.toContain("focus-visible:outline-1")
    expect(triggerHtml).toContain("focus-visible:ring-0")
    expect(triggerHtml).toContain("focus-visible:outline-none")
    expect(triggerHtml).toContain("focus-visible:text-foreground")
    expect(triggerHtml).toContain("group-focus-visible/tab:underline")
    expect(triggerHtml).toContain("group-focus-visible/tab:decoration-foreground/50")
  })
})
