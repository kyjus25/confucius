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
import { SidebarProvider } from "@/components/ui/sidebar"
import { UserMenuPlaceholder } from "./app-sidebar"
import { DashboardCardMenu } from "./card/dashboard-card-menu"
import { DashboardCardMenuTrigger } from "./card/dashboard-card"
import { CardDrawerLoadingShell } from "./card/card-drawer"
import {
  ConfirmAnswersDialogFallback,
  ConfirmPickDialogFallback,
  DismissDialogFallback,
  SnoozeCalendarDialogFallback,
} from "./card/lazy-dialogs"
import { CommandMenuLoadingShell, ShortcutsDialogLoadingShell } from "./lazy-overlays"
import { LazyDialogShell, LazySheetShell } from "./lazy-shell"

const sampleCard: Card = {
  id: "card-1",
  schema_version: 1,
  created_at: "2026-12-27T12:00:00Z",
  updated_at: "2026-12-27T12:00:00Z",
  source_agent: "sage",
  intent: "track",
  title: "Daily calories",
  summary: "2,140 kcal average over 14 days.",
  urgency: "normal",
  tags: [],
  status: "open",
  dedupe_key: "daily-calories",
  links: [],
  relates_to: [],
  relations: [],
  components: [],
  questions: [],
  provenance: { basis: "Nutrition log", infoAge: "2026-12-27T12:00:00Z", confidence: "high" },
  attachments: [],
  responses: [],
  chat: [],
  history: [],
  history_summary: [],
  events: [],
}

async function renderCardMenu(open: boolean) {
  const qc = createQueryClient()
  const rootRoute = createRootRoute({
    component: () => (
      <QueryClientProvider client={qc}>
        <DashboardCardMenu
          card={sampleCard}
          open={open}
          onOpenChange={() => {}}
          onRecalculate={() => {}}
          onDismiss={() => {}}
        />
      </QueryClientProvider>
    ),
  })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => null,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  })
  await router.load()
  return renderToStaticMarkup(<RouterProvider router={router} />)
}

describe("Suspense trigger stability for lazy menus", () => {
  test("DashboardCardMenuTrigger renders a labelled icon-sm trigger in idle and busy states matching DashboardCardMenu", async () => {
    const idleHtml = renderToStaticMarkup(<DashboardCardMenuTrigger />)
    const busyHtml = renderToStaticMarkup(<DashboardCardMenuTrigger busy />)
    const realClosedHtml = await renderCardMenu(false)

    // Idle placeholder matches the closed Radix trigger semantics and size without horizontal shift.
    expect(idleHtml).toContain('aria-label="Card actions"')
    expect(idleHtml).toContain('aria-haspopup="menu"')
    expect(idleHtml).toContain('aria-expanded="false"')
    expect(idleHtml).toContain('data-state="closed"')
    expect(idleHtml).toContain('data-size="icon-sm"')
    expect(idleHtml).not.toContain("-mr-2")

    // Busy Suspense fallback keeps the same labelled trigger visible with open/busy semantics.
    expect(busyHtml).toContain('aria-label="Card actions"')
    expect(busyHtml).toContain('aria-haspopup="menu"')
    expect(busyHtml).toContain('aria-expanded="true"')
    expect(busyHtml).toContain('aria-busy="true"')
    expect(busyHtml).toContain('data-state="open"')
    expect(busyHtml).toContain('data-size="icon-sm"')
    expect(busyHtml).not.toContain("-mr-2")

    // Mounted Radix trigger matches size and alignment (no -mr-2 shift on swap).
    expect(realClosedHtml).toContain('aria-label="Card actions"')
    expect(realClosedHtml).toContain('data-size="icon-sm"')
    expect(realClosedHtml).not.toContain("-mr-2")
  })

  test("DashboardCard uses DashboardCardMenuTrigger as its Suspense fallback instead of null", () => {
    const src = readFileSync(resolve(import.meta.dir, "./card/dashboard-card.tsx"), "utf8")
    expect(src).not.toContain("Suspense fallback={null}")
    expect(src).toContain("<DashboardCardMenuTrigger")
    expect(src).toContain("onPointerDown={preloadDashboardCardMenu}")
    expect(src).toContain("onTouchStart={preloadDashboardCardMenu}")
  })

  test("UserMenuPlaceholder preserves menu ARIA semantics and busy open state", () => {
    const idleHtml = renderToStaticMarkup(
      <SidebarProvider>
        <UserMenuPlaceholder me={{ name: "Justin", pfpUrl: null }} />
      </SidebarProvider>,
    )
    const busyHtml = renderToStaticMarkup(
      <SidebarProvider>
        <UserMenuPlaceholder me={{ name: "Justin", pfpUrl: null }} busy />
      </SidebarProvider>,
    )

    expect(idleHtml).toContain('aria-haspopup="menu"')
    expect(idleHtml).toContain('aria-expanded="false"')
    expect(idleHtml).toContain('data-state="closed"')
    expect(idleHtml).toContain('data-size="lg"')

    expect(busyHtml).toContain('aria-haspopup="menu"')
    expect(busyHtml).toContain('aria-expanded="true"')
    expect(busyHtml).toContain('aria-busy="true"')
    expect(busyHtml).toContain('data-state="open"')
    expect(busyHtml).toContain('data-size="lg"')
  })
})

describe("Immediate loading shells for lazy drawers, dialogs, and overlays", () => {
  test("LazyDialogShell and LazySheetShell render accessible overlay frames", () => {
    const dialogHtml = renderToStaticMarkup(
      <LazyDialogShell title="Confirm action" description="Hold on" onClose={() => {}}>
        <p>Body</p>
      </LazyDialogShell>,
    )
    expect(dialogHtml).toContain('role="dialog"')
    expect(dialogHtml).toContain('aria-modal="true"')
    expect(dialogHtml).toContain('aria-busy="true"')
    expect(dialogHtml).toContain("Confirm action")
    expect(dialogHtml).toContain("Hold on")
    expect(dialogHtml).toContain('aria-label="Close"')

    const sheetHtml = renderToStaticMarkup(
      <LazySheetShell side="left" ariaLabel="Sidebar" onClose={() => {}}>
        <nav>Links</nav>
      </LazySheetShell>,
    )
    expect(sheetHtml).toContain('role="dialog"')
    expect(sheetHtml).toContain('aria-modal="true"')
    expect(sheetHtml).toContain('aria-busy="true"')
    expect(sheetHtml).toContain('aria-label="Sidebar"')
    expect(sheetHtml).toContain("Links")
  })

  test("CardDrawerLoadingShell renders real card title, tabs, close button, and neutral skeletons", () => {
    const html = renderToStaticMarkup(<CardDrawerLoadingShell card={sampleCard} onClose={() => {}} />)
    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-modal="true"')
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain("Daily calories")
    expect(html).toContain("Overview")
    expect(html).toContain("Thread")
    expect(html).toContain("Details")
    expect(html).toContain('aria-label="Close drawer"')
    expect(html).toContain('data-slot="skeleton"')
  })

  test("lazy dialog fallbacks render known titles immediately instead of null", () => {
    const pickHtml = renderToStaticMarkup(
      <ConfirmPickDialogFallback
        pending={{ option: { id: "approve", label: "Approve merge" } }}
        onCancel={() => {}}
      />,
    )
    expect(pickHtml).toContain('role="alertdialog"')
    expect(pickHtml).toContain("Confirm: Approve merge")
    expect(pickHtml).toContain('data-slot="skeleton"')

    const destructiveHtml = renderToStaticMarkup(
      <ConfirmPickDialogFallback
        pending={{ option: { id: "drop", label: "Drop branch", destructive: true } }}
        onCancel={() => {}}
      />,
    )
    expect(destructiveHtml).toContain("Drop branch?")

    const answersHtml = renderToStaticMarkup(
      <ConfirmAnswersDialogFallback count={3} onCancel={() => {}} />,
    )
    expect(answersHtml).toContain('role="alertdialog"')
    expect(answersHtml).toContain("Send 3 answers?")

    const dismissHtml = renderToStaticMarkup(<DismissDialogFallback onClose={() => {}} />)
    expect(dismissHtml).toContain("Why dismiss this?")
    expect(dismissHtml).toContain('aria-label="Close"')

    const snoozeHtml = renderToStaticMarkup(<SnoozeCalendarDialogFallback onClose={() => {}} />)
    expect(snoozeHtml).toContain("Snooze until")
    expect(snoozeHtml).toContain("Returns at 8 AM.")
  })

  test("CommandMenu and ShortcutsDialog loading shells render real frames and preload without premature mount race", () => {
    const cmdHtml = renderToStaticMarkup(<CommandMenuLoadingShell onClose={() => {}} />)
    expect(cmdHtml).toContain('role="dialog"')
    expect(cmdHtml).toContain("Search cards or jump to a page...")
    expect(cmdHtml).toContain('data-slot="skeleton"')

    const shortcutsHtml = renderToStaticMarkup(<ShortcutsDialogLoadingShell onClose={() => {}} />)
    expect(shortcutsHtml).toContain("Keyboard shortcuts")
    expect(shortcutsHtml).toContain('data-slot="skeleton"')

    const overlaysSrc = readFileSync(resolve(import.meta.dir, "./lazy-overlays.tsx"), "utf8")
    expect(overlaysSrc).toContain("<CommandMenuLoadingShell")
    expect(overlaysSrc).toContain("<ShortcutsDialogLoadingShell")
    expect(overlaysSrc).toMatch(/const preloadCommand = \(\) => \{\s*void loadCommand\(\)\s*\}/)
    expect(overlaysSrc).toMatch(/const preloadShortcuts = \(\) => \{\s*void loadCommand\(\)\s*\}/)
  })

  test("Sidebar mobile sheet and CardRow avoid blank Suspense drops and preload on pointer/touch intent", () => {
    const sidebarSrc = readFileSync(resolve(import.meta.dir, "./ui/sidebar.tsx"), "utf8")
    expect(sidebarSrc).not.toContain("Suspense fallback={null}")
    expect(sidebarSrc).toContain("<LazySheetShell")
    expect(sidebarSrc).toContain("onPointerDown={preloadMobileSheet}")
    expect(sidebarSrc).toContain("onTouchStart={preloadMobileSheet}")

    const drawerSrc = readFileSync(resolve(import.meta.dir, "./card/card-drawer.tsx"), "utf8")
    expect(drawerSrc).not.toContain("Suspense fallback={null}")
    expect(drawerSrc).toContain("<CardDrawerLoadingShell")

    const rowSrc = readFileSync(resolve(import.meta.dir, "./card/card-row.tsx"), "utf8")
    expect(rowSrc).toContain("void loadExpanded()")
    expect(rowSrc).toContain("onPointerDown={preloadCardRow}")
    expect(rowSrc).toContain("onTouchStart={preloadCardRow}")
  })
})
