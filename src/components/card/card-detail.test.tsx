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
import { TooltipProvider } from "@/components/ui/tooltip"
import { CardDetailContent, getCardDetailCounts, type CardDetailTab } from "./card-detail"

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: "card-cal-1",
    schema_version: 2,
    intent: "decide",
    source_agent: "aria",
    dedupe_key: "cal:dentist",
    title: "Confirm dentist appointment",
    summary: "Dr. Patel has an opening on Thursday at 2pm.",
    urgency: "urgent",
    status: "open",
    created_at: "2026-12-26T10:00:00.000Z",
    updated_at: "2026-12-26T10:00:00.000Z",
    tags: ["health"],
    deadline: "2026-12-27T18:00:00.000Z",
    events: [
      {
        id: "ev-1",
        card_id: "card-cal-1",
        title: "Dentist appointment",
        start_at: "2026-12-31T14:00:00.000Z",
        created_at: "2026-12-26T10:00:00.000Z",
        updated_at: "2026-12-26T10:00:00.000Z",
      },
    ],
    components: [{ type: "text", body: "Confirmation closes tomorrow." }],
    questions: [],
    responses: [],
    attachments: [
      {
        id: "att-1",
        name: "intake.pdf",
        mime: "application/pdf",
        size: "42 KB",
        from: "aria",
      },
    ],
    links: [{ label: "Clinic portal", href: "https://example.com/clinic", kind: "doc" }],
    relates_to: [{ label: "Insurance check", href: "/cards/card-ins-2", kind: "ticket" }],
    relations: [],
    chat: [
      { id: "m-1", from: "aria", at: "2026-12-26T10:05:00.000Z", body: "Should I book this slot?" },
      { id: "m-2", from: "owner", at: "2026-12-26T10:06:00.000Z", body: "Checking my afternoon." },
    ],
    provenance: {
      basis: "Email from clinic front desk",
      infoAge: "2026-12-26T09:55:00.000Z",
      confidence: "high",
    },
    history_summary: ["Card opened"],
    history: [{ at: "2026-12-26T10:00:00.000Z", who: "aria", kind: "created", note: "Opened card" }],
    ...overrides,
  }
}

async function renderCardDetail(card: Card, variant: "page" | "drawer", initialTab: CardDetailTab = "overview") {
  const qc = createQueryClient()
  const rootRoute = createRootRoute({
    component: () => (
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <CardDetailContent card={card} variant={variant} initialTab={initialTab} onClose={() => {}} />
        </TooltipProvider>
      </QueryClientProvider>
    ),
  })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => null,
  })
  const cardRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/cards/$cardId",
    component: () => null,
  })
  const inboxRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/inbox",
    component: () => null,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, cardRoute, inboxRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  })
  await router.load()
  return renderToStaticMarkup(<RouterProvider router={router} />)
}

describe("getCardDetailCounts", () => {
  test("counts thread messages and attachments separately from details across links, relates_to, and events", () => {
    const card = makeCard()
    expect(getCardDetailCounts(card)).toEqual({
      thread: 2,
      attachments: 1,
      details: 3,
    })
  })

  test("handles empty metadata collections", () => {
    const card = makeCard({
      chat: [],
      attachments: [],
      links: [],
      relates_to: [],
      relations: [],
      events: [],
    })
    expect(getCardDetailCounts(card)).toEqual({
      thread: 0,
      attachments: 0,
      details: 0,
    })
  })

  test("includes card relations in details tab count", () => {
    const card = makeCard({
      relations: [
        { card_id: "card-b", kind: "blocked_by" },
        { card_id: "card-c", kind: "related" },
      ],
    })
    expect(getCardDetailCounts(card)).toEqual({
      thread: 2,
      attachments: 1,
      details: 5,
    })
  })
})

describe("Attachments tab", () => {
  test("shows with an empty state and drop area when the card has no files", async () => {
    const html = await renderCardDetail(makeCard({ attachments: [] }), "drawer", "attachments")
    expect(html).toContain("No attachments yet")
    expect(html).toContain("Drop files here")
  })

  test("lists card files and thread files together", async () => {
    const card = makeCard({
      chat: [
        {
          id: "m-1",
          from: "owner",
          at: "2026-12-26T10:05:00.000Z",
          body: "Here it is",
          attachments: [{ id: "att-2", name: "form.csv", mime: "text/csv", size: "2 KB", from: "owner" }],
        },
      ],
    })
    expect(getCardDetailCounts(card).attachments).toBe(2)
    const html = await renderCardDetail(card, "page", "attachments")
    expect(html).toContain("intake.pdf")
    expect(html).toContain("form.csv")
    expect(html).toContain("in thread")
  })

  test("closed cards keep the tab but take no new files", async () => {
    const html = await renderCardDetail(makeCard({ attachments: [], status: "done" }), "page", "attachments")
    expect(html).toContain("No attachments yet")
    expect(html).not.toContain("Drop files here")
  })
})

describe("CardDetailContent shared tabbed workspace", () => {
  test("renders the same overview/thread/details tabs in both page and drawer variants", async () => {
    const card = makeCard()
    const [pageHtml, drawerHtml] = await Promise.all([
      renderCardDetail(card, "page"),
      renderCardDetail(card, "drawer"),
    ])

    for (const html of [pageHtml, drawerHtml]) {
      expect(html).toContain('role="tablist"')
      expect(html).toContain("Overview")
      expect(html).toContain("Thread")
      expect(html).toContain("Details")
      expect(html).toContain(">2<")
      expect(html).toContain("Attachments")
      expect(html).toContain(">3<")
      expect(html).toContain(card.title)
      expect(html).toContain("2 messages")
      expect(html).toContain("Urgent")
    }

    // Drawer keeps open-full-page and close controls; page omits drawer-only chrome.
    expect(drawerHtml).toContain('aria-label="Open full page"')
    expect(drawerHtml).toContain('aria-label="Close drawer"')
    expect(drawerHtml).toContain(`/cards/${card.id}`)
    expect(pageHtml).not.toContain('aria-label="Open full page"')
    expect(pageHtml).not.toContain('aria-label="Close drawer"')
  })

  test("omits action bar for closed cards in both variants", async () => {
    const closedCard = makeCard({
      status: "done",
      resolution: {
        kind: "Done",
        at: "2026-12-26T11:00:00.000Z",
        detail: "Booked Thursday 2pm.",
      },
    })
    const [pageHtml, drawerHtml] = await Promise.all([
      renderCardDetail(closedCard, "page"),
      renderCardDetail(closedCard, "drawer"),
    ])

    for (const html of [pageHtml, drawerHtml]) {
      expect(html).toContain('role="tablist"')
      expect(html).toContain("Booked Thursday 2pm.")
      expect(html).not.toContain("Dismiss")
    }
  })

  test("renders Expired chip and banner on open expired card while keeping owner actions available", async () => {
    const expiredCard = makeCard({
      id: "card-exp-1",
      source_agent: "sage",
      title: "Approve Northwind renewal quote",
      expires_at: "2020-05-10T18:00:00.000Z",
      status: "open",
    })
    const html = await renderCardDetail(expiredCard, "page")
    expect(html).toContain("Expired")
    expect(html).toContain("Decision window lapsed")
    expect(html).toContain("Dismiss")
    expect(html).toContain("Snooze")
    expect(html).not.toContain("\u2014")
  })

  test("never renders Expired banner on frozen cards or crashes on legacy corrupt expires_at", async () => {
    const frozenExpired = makeCard({
      status: "dismissed",
      expires_at: "2020-05-10T18:00:00.000Z",
      resolution: {
        kind: "Dismissed",
        at: "2026-12-26T11:00:00.000Z",
        detail: "Skipped.",
      },
    })
    const frozenHtml = await renderCardDetail(frozenExpired, "page")
    expect(frozenHtml).not.toContain("Decision window lapsed")

    const corruptExpired = makeCard({
      status: "open",
      expires_at: "not-a-real-date",
    })
    const corruptHtml = await renderCardDetail(corruptExpired, "page")
    expect(corruptHtml).toContain(corruptExpired.title)
    expect(corruptHtml).not.toContain("Decision window lapsed")
  })

  test("shows Blocked chip in detail header when an open blocker exists and hides it once resolved", async () => {
    const blockedCard = makeCard({
      relations: [{ card_id: "card-blocker", kind: "blocked_by" }],
      relation_targets: {
        "card-blocker": {
          id: "card-blocker",
          title: "Run Northwind DB migration",
          status: "open",
          intent: "act",
          urgency: "today",
        },
      },
    })
    const unblockedCard = makeCard({
      relations: [{ card_id: "card-blocker", kind: "blocked_by" }],
      relation_targets: {
        "card-blocker": {
          id: "card-blocker",
          title: "Run Northwind DB migration",
          status: "done",
          intent: "act",
          urgency: "today",
        },
      },
    })

    const [blockedHtml, unblockedHtml] = await Promise.all([
      renderCardDetail(blockedCard, "drawer"),
      renderCardDetail(unblockedCard, "drawer"),
    ])

    expect(blockedHtml).toContain("Blocked")
    expect(unblockedHtml).not.toContain(">Blocked<")
  })

  test("renders unified Activity stream in Details tab without separate Events or Audit log sections", async () => {
    const card = makeCard()
    const detailsHtml = await renderCardDetail(card, "page", "details")

    expect(detailsHtml).toContain("Activity (4)")
    expect(detailsHtml).toContain("Dentist appointment")
    expect(detailsHtml).toContain("Opened card")
    expect(detailsHtml).toContain("Should I book this slot?")
    expect(detailsHtml).not.toContain("Events (1)")
    expect(detailsHtml).not.toContain("Audit log (")
    expect(detailsHtml).not.toContain("\u2014")
  })
})
