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
import { ThemeProvider } from "next-themes"
import { createQueryClient, queryKeys } from "@/lib/queries"
import { SidebarProvider } from "@/components/ui/sidebar"
import {
  AppSidebar,
  closeMobileDrawerOnNavigate,
  INITIAL_USER_MENU_STATE,
  shouldResetUserMenu,
  sidebarUserMenuReducer,
  type SidebarSurface,
  type SidebarUserMenuState,
} from "./app-sidebar"
import { AppSidebarUserMenu } from "./app-sidebar-user-menu"

function syncSurface(
  state: SidebarUserMenuState,
  prev: SidebarSurface,
  next: SidebarSurface,
): SidebarUserMenuState {
  return shouldResetUserMenu(prev, next, state.open)
    ? sidebarUserMenuReducer(state, { type: "reset-open" })
    : state
}

async function renderUserMenu(open: boolean) {
  const qc = createQueryClient()
  qc.setQueryData(queryKeys.me, {
    id: "owner-1",
    name: "Justin",
    role: "owner",
    pfpUrl: null,
  })
  const rootRoute = createRootRoute({
    component: () => (
      <ThemeProvider attribute="class" defaultTheme="light">
        <QueryClientProvider client={qc}>
          <SidebarProvider>
            <AppSidebarUserMenu open={open} onOpenChange={() => {}} />
          </SidebarProvider>
        </QueryClientProvider>
      </ThemeProvider>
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

describe("sidebarUserMenuReducer and mobile drawer sync", () => {
  test("first activate mounts and opens, and close reports closed while keeping chunk mounted", () => {
    const opened = sidebarUserMenuReducer(INITIAL_USER_MENU_STATE, { type: "activate" })
    expect(opened).toEqual({ mounted: true, open: true })

    const closed = sidebarUserMenuReducer(opened, { type: "set-open", open: false })
    expect(closed).toEqual({ mounted: true, open: false })

    // Reopening after close works on direct tap.
    const reopened = sidebarUserMenuReducer(closed, { type: "set-open", open: true })
    expect(reopened).toEqual({ mounted: true, open: true })
  })

  test("mobile repro sequence: close menu, close drawer, reopen drawer stays closed until profile tap", () => {
    const mobileClosed: SidebarSurface = { isMobile: true, openMobile: false }
    const mobileOpen: SidebarSurface = { isMobile: true, openMobile: true }

    // 1. Open mobile drawer
    let state = syncSurface(INITIAL_USER_MENU_STATE, mobileClosed, mobileOpen)
    expect(state).toEqual({ mounted: false, open: false })

    // 2. First profile tap mounts chunk and opens menu
    state = sidebarUserMenuReducer(state, { type: "activate", allowOpen: true })
    expect(state).toEqual({ mounted: true, open: true })

    // 3. Close menu (outside tap / Escape / route change / Settings)
    state = sidebarUserMenuReducer(state, { type: "set-open", open: false, allowOpen: true })
    expect(state).toEqual({ mounted: true, open: false })

    // 4. Close drawer (Sheet unmounts AppSidebarUserMenu)
    state = syncSurface(state, mobileOpen, mobileClosed)
    expect(state).toEqual({ mounted: true, open: false })

    // 5. Reopen drawer (Sheet remounts AppSidebarUserMenu): must start closed
    state = syncSurface(state, mobileClosed, mobileOpen)
    expect(state).toEqual({ mounted: true, open: false })

    // 6. Tapping profile button after drawer reopen opens normally
    state = sidebarUserMenuReducer(state, { type: "set-open", open: true, allowOpen: true })
    expect(state).toEqual({ mounted: true, open: true })
  })

  test("closing mobile drawer while menu is still open resets open so reopen never resurrects it", () => {
    const mobileClosed: SidebarSurface = { isMobile: true, openMobile: false }
    const mobileOpen: SidebarSurface = { isMobile: true, openMobile: true }

    let state = sidebarUserMenuReducer(INITIAL_USER_MENU_STATE, { type: "activate", allowOpen: true })
    expect(state).toEqual({ mounted: true, open: true })

    // Drawer closes directly (e.g. overlay tap or Escape ordering) while menu is still open
    state = syncSurface(state, mobileOpen, mobileClosed)
    expect(state).toEqual({ mounted: true, open: false })

    // Reopening drawer starts closed
    state = syncSurface(state, mobileClosed, mobileOpen)
    expect(state).toEqual({ mounted: true, open: false })
  })

  test("opening mobile drawer clears any stale open=true and blocks opens while drawer is closed", () => {
    const mobileClosed: SidebarSurface = { isMobile: true, openMobile: false }
    const mobileOpen: SidebarSurface = { isMobile: true, openMobile: true }

    // Even if state somehow entered open=true before drawer open, opening resets it
    const staleOpen: SidebarUserMenuState = { mounted: true, open: true }
    expect(syncSurface(staleOpen, mobileClosed, mobileOpen)).toEqual({ mounted: true, open: false })

    // Late activate or set-open(true) while drawer is closed cannot open the menu
    expect(
      sidebarUserMenuReducer(INITIAL_USER_MENU_STATE, { type: "activate", allowOpen: false }),
    ).toEqual({ mounted: false, open: false })
    expect(
      sidebarUserMenuReducer({ mounted: true, open: false }, { type: "set-open", open: true, allowOpen: false }),
    ).toEqual({ mounted: true, open: false })
  })

  test("viewport switch between desktop and mobile closes open menu, while desktop stays unaffected", () => {
    const desktop: SidebarSurface = { isMobile: false, openMobile: false }
    const mobileClosed: SidebarSurface = { isMobile: true, openMobile: false }
    const mobileOpen: SidebarSurface = { isMobile: true, openMobile: true }

    expect(shouldResetUserMenu(desktop, desktop, true)).toBe(false)
    expect(shouldResetUserMenu(mobileOpen, mobileOpen, true)).toBe(false)
    expect(shouldResetUserMenu(desktop, mobileClosed, true)).toBe(true)
    expect(shouldResetUserMenu(mobileOpen, desktop, true)).toBe(true)
  })
})

describe("AppSidebarUserMenu controlled open prop", () => {
  test("reflects controlled open state on trigger without internal initialOpen copy", async () => {
    const [closedHtml, openHtml] = await Promise.all([
      renderUserMenu(false),
      renderUserMenu(true),
    ])

    expect(closedHtml).toContain('data-state="closed"')
    expect(closedHtml).toContain('aria-expanded="false"')
    expect(closedHtml).not.toContain('data-state="open"')

    expect(openHtml).toContain('data-state="open"')
    expect(openHtml).toContain('aria-expanded="true"')
  })
})

async function renderAppSidebar(initialPath = "/") {
  const qc = createQueryClient()
  qc.setQueryData(queryKeys.me, {
    id: "owner-1",
    name: "Justin",
    role: "owner",
    pfpUrl: null,
  })
  qc.setQueryData(queryKeys.cards, [])
  qc.setQueryData(queryKeys.agents, [])
  const rootRoute = createRootRoute({
    component: () => (
      <ThemeProvider attribute="class" defaultTheme="light">
        <QueryClientProvider client={qc}>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </QueryClientProvider>
      </ThemeProvider>
    ),
  })
  const childPaths = ["/", "/inbox", "/calendar", "/attachments", "/history", "/agents", "/components"] as const
  const children = childPaths.map((path) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path,
      component: () => null,
    }),
  )
  const router = createRouter({
    routeTree: rootRoute.addChildren(children),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  })
  await router.load()
  return renderToStaticMarkup(<RouterProvider router={router} />)
}

describe("AppSidebar primary nav", () => {
  test("renders Home first and omits the Search item from the left sidebar", async () => {
    const html = await renderAppSidebar("/")

    expect(html).not.toContain("<span>Search</span>")
    expect(html).not.toContain("⌘K")

    // Slice the sidebar content region so we inspect the primary nav menu rather than the brand header.
    const contentStart = html.indexOf('data-sidebar="content"')
    expect(contentStart).toBeGreaterThan(-1)
    const contentHtml = html.slice(contentStart)

    const primaryMenuStart = contentHtml.indexOf('data-sidebar="menu"')
    expect(primaryMenuStart).toBeGreaterThan(-1)
    const primaryMenuHtml = contentHtml.slice(primaryMenuStart)

    // The very first sidebar menu item in the primary nav must be Home (to "/").
    const firstMenuItemMatch = primaryMenuHtml.match(/<li[^>]*data-sidebar="menu-item"[^>]*>([\s\S]*?)<\/li>/)
    expect(firstMenuItemMatch).not.toBeNull()
    expect(firstMenuItemMatch![1]).toContain('href="/"')
    expect(firstMenuItemMatch![1]).toContain("<span>Home</span>")
    expect(firstMenuItemMatch![1]).toContain('data-active="true"')

    // Primary nav labels appear in expected order starting with Home.
    const labels = ["Home", "Inbox", "Calendar", "Attachments", "History", "Agents"]
    let lastIndex = -1
    for (const label of labels) {
      const idx = primaryMenuHtml.indexOf(`<span>${label}</span>`)
      expect(idx).toBeGreaterThan(lastIndex)
      lastIndex = idx
    }
  })
})

describe("mobile drawer close on navigation", () => {
  test("closeMobileDrawerOnNavigate closes only on mobile and leaves desktop untouched", () => {
    const mobileCalls: boolean[] = []
    closeMobileDrawerOnNavigate(true, (open) => mobileCalls.push(open))
    expect(mobileCalls).toEqual([false])

    const desktopCalls: boolean[] = []
    closeMobileDrawerOnNavigate(false, (open) => desktopCalls.push(open))
    expect(desktopCalls).toEqual([])
  })

  test("navigating from an open mobile drawer closes it and resets an open user menu", () => {
    let openMobile = true
    const setOpenMobile = (open: boolean) => {
      openMobile = open
    }
    const prevSurface: SidebarSurface = { isMobile: true, openMobile }

    // Opening the profile menu itself must not close the mobile drawer.
    let menuState = sidebarUserMenuReducer(INITIAL_USER_MENU_STATE, { type: "activate", allowOpen: true })
    expect(openMobile).toBe(true)
    expect(menuState).toEqual({ mounted: true, open: true })

    // Selecting a navigation item closes the mobile drawer, which triggers user menu reset.
    closeMobileDrawerOnNavigate(true, setOpenMobile)
    expect(openMobile).toBe(false)
    const nextSurface: SidebarSurface = { isMobile: true, openMobile }
    menuState = syncSurface(menuState, prevSurface, nextSurface)
    expect(menuState).toEqual({ mounted: true, open: false })

    // Reopening the drawer starts with the profile menu closed.
    menuState = syncSurface(menuState, nextSurface, { isMobile: true, openMobile: true })
    expect(menuState).toEqual({ mounted: true, open: false })
  })

  test("every sidebar Link wires the shared close-on-navigate handler and passes it to AppSidebarUserMenu", () => {
    const sidebarSource = readFileSync(resolve(import.meta.dir, "./app-sidebar.tsx"), "utf8")
    const linkTags = [...sidebarSource.matchAll(/<Link\b[\s\S]*?>/g)].map((m) => m[0])
    // Logo, Inbox main link, other main nav links, inbox sub-items, per-agent links, Component library.
    expect(linkTags.length).toBeGreaterThanOrEqual(6)
    for (const tag of linkTags) {
      expect(tag).toContain("onClick={handleNavigate}")
    }
    expect(sidebarSource).toContain("onNavigate={handleNavigate}")

    const userMenuSource = readFileSync(resolve(import.meta.dir, "./app-sidebar-user-menu.tsx"), "utf8")
    expect(userMenuSource).toMatch(/onNavigate\?\.\(\)[\s\S]*?navigate\(\{\s*to:\s*"\/settings"\s*\}\)/)
    expect(userMenuSource).toMatch(/onNavigate\?\.\(\)[\s\S]*?navigate\(\{\s*to:\s*"\/login"\s*\}\)/)
  })
})
