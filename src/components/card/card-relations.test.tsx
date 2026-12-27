import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "bun:test"
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router"
import type { Card, CardRelation } from "@/lib/types"
import { CardRelationsSection } from "./card-relations"
import { BlockedChip } from "./meta"

function makeCard(id: string, overrides: Partial<Card> = {}): Card {
  return {
    id,
    schema_version: 1,
    created_at: "2026-12-26T10:00:00.000Z",
    updated_at: "2026-12-26T10:00:00.000Z",
    events: [],
    source_agent: "sage",
    intent: "decide",
    title: `Card ${id}`,
    summary: "Short summary.",
    urgency: "today",
    tags: [],
    status: "open",
    dedupe_key: id,
    links: [],
    relates_to: [],
    relations: [],
    components: [],
    questions: [],
    responses: [],
    provenance: { basis: "Relay", infoAge: "2026-12-26T10:00:00.000Z", confidence: "high" },
    history: [],
    history_summary: [],
    chat: [],
    attachments: [],
    ...overrides,
  }
}

async function renderWithRouter(node: React.ReactElement) {
  const rootRoute = createRootRoute({ component: () => node })
  const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: () => null })
  const cardRoute = createRoute({ getParentRoute: () => rootRoute, path: "/cards/$cardId", component: () => null })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, cardRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  })
  await router.load()
  return renderToStaticMarkup(<RouterProvider router={router} />)
}

describe("CardRelationsSection", () => {
  test("renders Blocked by, Blocks, Related groups, multi-hop indented chain, and drawer buttons", async () => {
    const c = makeCard("card-c", { title: "Provision Northwind replica", status: "open", intent: "act" })
    const b = makeCard("card-b", {
      title: "Run Northwind DB migration",
      status: "responded",
      intent: "decide",
      relations: [{ card_id: "card-c", kind: "blocked_by" }],
    })
    const d = makeCard("card-d", { title: "Enable Relay webhooks", status: "open", intent: "act" })
    const r = makeCard("card-r", { title: "Release checklist", status: "done", intent: "track" })
    const a = makeCard("card-a", {
      title: "Deploy Northwind API",
      relations: [
        { card_id: "card-b", kind: "blocked_by" },
        { card_id: "card-d", kind: "blocks" },
        { card_id: "card-r", kind: "related" },
        { card_id: "card-missing", kind: "related" },
      ],
      relation_targets: {
        "card-b": { id: b.id, title: b.title, status: b.status, intent: b.intent, urgency: b.urgency },
        "card-d": { id: d.id, title: d.title, status: d.status, intent: d.intent, urgency: d.urgency },
        "card-r": { id: r.id, title: r.title, status: r.status, intent: r.intent, urgency: r.urgency },
      },
    })

    const drawerHtml = await renderWithRouter(
      <CardRelationsSection card={a} allCards={[a, b, c, d, r]} onOpenCard={() => {}} />,
    )

    expect(drawerHtml).toContain("Relations (4)")
    expect(drawerHtml).toContain("Blocked by")
    expect(drawerHtml).toContain("Blocks")
    expect(drawerHtml).toContain("Related")
    expect(drawerHtml).toContain("Run Northwind DB migration")
    expect(drawerHtml).toContain("Provision Northwind replica")
    expect(drawerHtml).toContain("Enable Relay webhooks")
    expect(drawerHtml).toContain("Release checklist")
    expect(drawerHtml).toContain("Responded")
    expect(drawerHtml).toContain("Done")
    expect(drawerHtml).toContain("card-missing")
    expect(drawerHtml).toContain("Unavailable")
    // Drawer mode uses buttons to switch drawer card without navigating away.
    expect(drawerHtml).toContain("<button")
    expect(drawerHtml).not.toContain("—")

    // Page mode (no onOpenCard) links to /cards/$cardId.
    const pageHtml = await renderWithRouter(<CardRelationsSection card={a} allCards={[a, b, c, d, r]} />)
    expect(pageHtml).toContain('href="/cards/card-b"')
    expect(pageHtml).toContain('href="/cards/card-c"')
  })

  test("renders cycle badge and cycle note without infinite recursion", async () => {
    const a = makeCard("card-a", {
      title: "Card A",
      relations: [{ card_id: "card-b", kind: "blocked_by" }],
    })
    const b = makeCard("card-b", {
      title: "Card B",
      relations: [{ card_id: "card-a", kind: "blocked_by" }],
    })

    const html = await renderWithRouter(<CardRelationsSection card={a} allCards={[a, b]} onOpenCard={() => {}} />)
    expect(html).toContain("Cycle")
    expect(html).toContain("Cycle detected. Stopped at repeated card.")
  })

  test("handles unknown legacy relation kinds and statuses safely", async () => {
    const a = makeCard("card-a", {
      relations: [{ card_id: "card-legacy", kind: "mystery" as unknown as CardRelation["kind"] }],
      relation_targets: {
        "card-legacy": {
          id: "card-legacy",
          title: "Legacy target",
          status: "custom_status" as unknown as Card["status"],
          intent: "unknown_intent" as unknown as Card["intent"],
          urgency: "normal",
        },
      },
    })

    const html = await renderWithRouter(<CardRelationsSection card={a} onOpenCard={() => {}} />)
    expect(html).toContain("Legacy target")
    expect(html).toContain("custom_status")
    expect(html).toContain("Related")
  })
})

describe("BlockedChip", () => {
  test("renders Blocked only for non-terminal cards with open blockers", () => {
    const openBlockerCard = makeCard("a", {
      status: "open",
      relations: [{ card_id: "b", kind: "blocked_by" }],
      relation_targets: {
        b: { id: "b", title: "Blocker", status: "snoozed", intent: "act", urgency: "today" },
      },
    })
    expect(renderToStaticMarkup(<BlockedChip card={openBlockerCard} />)).toContain("Blocked")

    const resolvedBlockerCard = makeCard("a", {
      status: "open",
      relations: [{ card_id: "b", kind: "blocked_by" }],
      relation_targets: {
        b: { id: "b", title: "Blocker", status: "resolved", intent: "act", urgency: "today" },
      },
    })
    expect(renderToStaticMarkup(<BlockedChip card={resolvedBlockerCard} />)).toBe("")

    const closedSelfCard = makeCard("a", {
      status: "done",
      relations: [{ card_id: "b", kind: "blocked_by" }],
      relation_targets: {
        b: { id: "b", title: "Blocker", status: "open", intent: "act", urgency: "today" },
      },
    })
    expect(renderToStaticMarkup(<BlockedChip card={closedSelfCard} />)).toBe("")
  })
})
