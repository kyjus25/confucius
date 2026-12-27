import * as React from "react"
import { Link, useRouterState } from "@tanstack/react-router"
import {
  BlocksIcon,
  BotIcon,
  CalendarIcon,
  ChevronsUpDownIcon,
  HistoryIcon,
  HomeIcon,
  InboxIcon,
  PaperclipIcon,
  SearchIcon,
} from "lucide-react"
import { groupInbox, isInboxView, type InboxView } from "@/lib/selectors"
import { useAgents, useCards, useMe } from "@/lib/queries"
import { useInstanceHost } from "@/lib/use-instance-host"
import { cn } from "@/lib/utils"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Skeleton } from "@/components/ui/skeleton"
import { LogoMark } from "./logo"
import { AgentAvatar, LiveStatusDot } from "./card/meta"

const loadUserMenu = () => import("./app-sidebar-user-menu")
const AppSidebarUserMenu = React.lazy(() => loadUserMenu().then((m) => ({ default: m.AppSidebarUserMenu })))

// Visually identical stand-in for the lazy user menu's trigger.
// Used before first mount AND as the Suspense fallback while the
// chunk loads, so the account button never blips away on first
// open; the menu itself appears as soon as the chunk arrives.
function UserMenuPlaceholder({
  me,
  busy = false,
  onActivate,
}: {
  me?: { name?: string; pfpUrl?: string | null } | null
  busy?: boolean
  onActivate?: () => void
}) {
  const name = me?.name ?? "Owner"
  const host = useInstanceHost()
  return (
    <SidebarMenuButton
      size="lg"
      aria-busy={busy || undefined}
      data-state={busy ? "open" : undefined}
      className={busy ? "bg-sidebar-accent" : undefined}
      onMouseEnter={() => void loadUserMenu()}
      onFocus={() => void loadUserMenu()}
      onPointerDown={() => void loadUserMenu()}
      onClick={onActivate}
    >
      <span className="relative shrink-0">
        <Avatar className="size-8 rounded-lg">
          {me?.pfpUrl ? <AvatarImage src={me.pfpUrl} alt="" /> : null}
          <AvatarFallback className="rounded-lg bg-foreground text-xs font-semibold text-background">{name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</AvatarFallback>
        </Avatar>
        <LiveStatusDot />
      </span>
      <div className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium">{name}</span>
        <span className="truncate text-xs text-muted-foreground">{host || "\u00A0"}</span>
      </div>
      <ChevronsUpDownIcon className="ml-auto size-4" />
    </SidebarMenuButton>
  )
}

export type SidebarUserMenuState = {
  mounted: boolean
  open: boolean
}

export type SidebarUserMenuAction =
  | { type: "activate"; allowOpen?: boolean }
  | { type: "set-open"; open: boolean; allowOpen?: boolean }
  | { type: "reset-open" }

export type SidebarSurface = {
  isMobile: boolean
  openMobile: boolean
}

export const INITIAL_USER_MENU_STATE: SidebarUserMenuState = {
  mounted: false,
  open: false,
}

export function sidebarUserMenuReducer(
  state: SidebarUserMenuState,
  action: SidebarUserMenuAction,
): SidebarUserMenuState {
  switch (action.type) {
    case "activate": {
      const nextOpen = action.allowOpen ?? true
      if (!nextOpen) return state.open ? { mounted: state.mounted, open: false } : state
      if (state.mounted && state.open) return state
      return { mounted: true, open: true }
    }
    case "set-open": {
      const nextOpen = action.open && (action.allowOpen ?? true)
      if (state.open === nextOpen) return state
      return { mounted: state.mounted || nextOpen, open: nextOpen }
    }
    case "reset-open": {
      if (!state.open) return state
      return { mounted: state.mounted, open: false }
    }
  }
}

export function shouldResetUserMenu(
  prev: SidebarSurface,
  next: SidebarSurface,
  menuOpen: boolean,
): boolean {
  if (!menuOpen) return false
  // Mobile drawer is closed: popover cannot remain open.
  if (next.isMobile && !next.openMobile) return true
  // Switching between mobile sheet and desktop sidebar, or toggling the
  // mobile drawer, must always start with the profile popover closed.
  if (prev.isMobile !== next.isMobile) return true
  if (next.isMobile && prev.openMobile !== next.openMobile) return true
  return false
}

export function AppSidebar() {
  const { state: sidebarState, isMobile, openMobile, setOpenMobile } = useSidebar()
  const [userMenu, dispatchUserMenu] = React.useReducer(
    sidebarUserMenuReducer,
    INITIAL_USER_MENU_STATE,
  )
  const [prevSurface, setPrevSurface] = React.useState<SidebarSurface>({
    isMobile,
    openMobile,
  })
  const surface: SidebarSurface = { isMobile, openMobile }
  if (prevSurface.isMobile !== isMobile || prevSurface.openMobile !== openMobile) {
    setPrevSurface(surface)
  }
  if (shouldResetUserMenu(prevSurface, surface, userMenu.open)) {
    dispatchUserMenu({ type: "reset-open" })
  }

  const canOpenUserMenu = !isMobile || openMobile
  const userMenuOpen = userMenu.open && canOpenUserMenu
  const handleActivateUserMenu = React.useCallback(() => {
    dispatchUserMenu({ type: "activate", allowOpen: canOpenUserMenu })
  }, [canOpenUserMenu])
  const handleUserMenuOpenChange = React.useCallback(
    (open: boolean) => {
      dispatchUserMenu({ type: "set-open", open, allowOpen: canOpenUserMenu })
    },
    [canOpenUserMenu],
  )
  const { data: cards = [], isPending: cardsPending } = useCards()
  const { data: me } = useMe()
  const { data: agents = [], isPending: agentsPending } = useAgents()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const hash = useRouterState({ select: (s) => s.location.hash.replace(/^#/, "") })
  const searchStr = useRouterState({ select: (s) => s.location.searchStr })
  const params = React.useMemo(() => new URLSearchParams(searchStr), [searchStr])

  const activeAgent = path === "/inbox" ? params.get("agent") : null
  const activeView: InboxView | null = React.useMemo(() => {
    if (path !== "/inbox") return null
    const rawView = params.get("view")
    if (isInboxView(rawView)) return rawView
    if (params.get("status") === "done") return "done"
    if (isInboxView(hash)) return hash
    return null
  }, [path, params, hash])

  const g = groupInbox(cards)

  const attachmentCount = cards.reduce(
    (sum, c) => sum + c.attachments.length + c.chat.reduce((s, m) => s + (m.attachments?.length ?? 0), 0),
    0,
  )

  const nav = [
    { to: "/", label: "Home", icon: HomeIcon },
    { to: "/inbox", label: "Inbox", icon: InboxIcon, badge: g.total },
    { to: "/calendar", label: "Calendar", icon: CalendarIcon },
    { to: "/attachments", label: "Attachments", icon: PaperclipIcon, mutedBadge: attachmentCount },
    { to: "/history", label: "History", icon: HistoryIcon },
    { to: "/agents", label: "Agents", icon: BotIcon, mutedBadge: agents.length },
  ] as const

  const isActive = (to: string) => {
    if (to === "/") return path === "/"
    if (to === "/inbox") {
      // When expanded, the explicit sub-items ("All open", "Today", etc.) carry the active highlight
      // so two items are never highlighted at once. When collapsed to icons, highlight Inbox itself.
      return path === "/inbox" && sidebarState === "collapsed"
    }
    return path.startsWith(to)
  }

  const perAgent = agents
    .map((a) => ({ a, n: cards.filter((c) => c.source_agent === a.id && c.status === "open" && c.intent !== "track" && c.intent !== "note").length }))
    .filter((x) => x.n > 0)

  const inboxSubItems: {
    key: "all" | InboxView
    label: string
    n: number
    separatorBefore?: boolean
  }[] = [
    { key: "all", label: "All open", n: g.total },
    { key: "today", label: "Today", n: g.today.length },
    { key: "review", label: "Needs review", n: g.review.length },
    { key: "stale", label: "Stale", n: g.stale.length },
    { key: "expired", label: "Expired", n: g.expired.length },
    { key: "know", label: "Know", n: g.fyi.length },
    ...(g.responded.length > 0 || activeView === "responded"
      ? [{ key: "responded" as const, label: "Responded", n: g.responded.length }]
      : []),
    { key: "snoozed", label: "Snoozed", n: g.snoozed.length, separatorBefore: true },
    { key: "done", label: "Done", n: g.done.length },
  ]

  const openSearch = React.useCallback(() => {
    if (isMobile) setOpenMobile(false)
    window.dispatchEvent(new Event("confucius:command"))
  }, [isMobile, setOpenMobile])

  const preloadSearch = React.useCallback(() => {
    window.dispatchEvent(new Event("confucius:preload-command"))
  }, [])

  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild className="hover:bg-transparent active:bg-transparent">
              <Link to="/" className="gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center">
                  <LogoMark className="size-8" />
                </span>
                <span className="truncate text-lg font-semibold tracking-tight">Confucius</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  type="button"
                  tooltip="Search"
                  onMouseEnter={preloadSearch}
                  onFocus={preloadSearch}
                  onClick={openSearch}
                >
                  <SearchIcon />
                  <span>Search</span>
                </SidebarMenuButton>
                <SidebarMenuBadge className="text-[11px] text-muted-foreground">⌘K</SidebarMenuBadge>
              </SidebarMenuItem>
              {nav.map((n) => (
                <SidebarMenuItem key={n.to}>
                  <SidebarMenuButton
                    asChild
                    isActive={isActive(n.to)}
                    tooltip={n.label}
                    className={cn(n.to === "/inbox" && path === "/inbox" && sidebarState === "expanded" && "font-medium text-sidebar-accent-foreground")}
                  >
                    {n.to === "/inbox" ? (
                      <Link to="/inbox" search={{}}>
                        <n.icon />
                        <span>{n.label}</span>
                      </Link>
                    ) : (
                      <Link to={n.to}>
                        <n.icon />
                        <span>{n.label}</span>
                      </Link>
                    )}
                  </SidebarMenuButton>
                  {"badge" in n &&
                    (cardsPending ? (
                      <SidebarMenuBadge aria-hidden="true">
                        <Skeleton className="h-3.5 w-4 rounded-full" />
                      </SidebarMenuBadge>
                    ) : (
                      n.badge > 0 && (
                        <SidebarMenuBadge className="rounded-full bg-primary/12 text-primary peer-data-[active=true]/menu-button:text-primary">{n.badge}</SidebarMenuBadge>
                      )
                    ))}
                  {"mutedBadge" in n &&
                    ((n.to === "/agents" ? agentsPending : cardsPending) ? (
                      <SidebarMenuBadge aria-hidden="true">
                        <Skeleton className="h-3.5 w-4 rounded-full" />
                      </SidebarMenuBadge>
                    ) : (
                      n.mutedBadge > 0 && <SidebarMenuBadge className="text-muted-foreground">{n.mutedBadge}</SidebarMenuBadge>
                    ))}
                  {n.to === "/inbox" && (
                    <SidebarMenuSub>
                      {inboxSubItems.map((s) => {
                        const subActive =
                          path === "/inbox" &&
                          (s.key === "all" ? !activeView && !activeAgent : activeView === s.key)
                        return (
                          <React.Fragment key={s.key}>
                            {s.separatorBefore && (
                              <li aria-hidden="true" className="my-1 h-px bg-sidebar-border/70" />
                            )}
                            <SidebarMenuSubItem>
                              <SidebarMenuSubButton
                                asChild
                                isActive={subActive}
                                className="data-[active=true]:font-medium"
                              >
                                <Link
                                  to="/inbox"
                                  search={s.key === "all" ? {} : { view: s.key }}
                                >
                                  <span className="flex-1 truncate">{s.label}</span>
                                  {cardsPending ? (
                                    <span className="flex w-4 justify-end" aria-hidden="true">
                                      <Skeleton className="h-3 w-3 rounded-full" />
                                    </span>
                                  ) : (
                                    <span
                                      className={cn(
                                        "min-w-4 text-right text-xs tabular",
                                        subActive ? "font-medium text-foreground" : "text-muted-foreground",
                                      )}
                                    >
                                      {s.n}
                                    </span>
                                  )}
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          </React.Fragment>
                        )
                      })}
                    </SidebarMenuSub>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup className="group-data-[collapsible=icon]:hidden">
          <SidebarGroupLabel>Open cards by agent</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="min-h-7">
              {cardsPending ? (
                <SidebarMenuItem aria-hidden="true">
                  <div className="flex h-7 items-center gap-2 px-2">
                    <Skeleton className="size-5 shrink-0 rounded-full" />
                    <Skeleton className="h-3 w-16 rounded-full" />
                    <Skeleton className="ml-auto h-3 w-3 rounded-full" />
                  </div>
                </SidebarMenuItem>
              ) : perAgent.length > 0 ? (
                perAgent.map(({ a, n }) => (
                  <SidebarMenuItem key={a.id}>
                    <SidebarMenuButton asChild size="sm" isActive={activeAgent === a.id}>
                      <Link to="/inbox" search={{ agent: a.id }}>
                        <AgentAvatar id={a.id} className="size-5 text-[9px]" />
                        <span>{a.name}</span>
                      </Link>
                    </SidebarMenuButton>
                    <SidebarMenuBadge className="text-muted-foreground">{n}</SidebarMenuBadge>
                  </SidebarMenuItem>
                ))
              ) : (
                <SidebarMenuItem>
                  <div className="flex h-7 items-center px-2 text-xs text-muted-foreground">
                    <span className="flex-1">All caught up!</span>
                    <span className="tabular">0</span>
                  </div>
                </SidebarMenuItem>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup className="mt-auto">
          <SidebarGroupLabel>System</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {[
                { to: "/components", label: "Component library", icon: BlocksIcon },
              ].map((n) => (
                <SidebarMenuItem key={n.to}>
                  <SidebarMenuButton asChild isActive={isActive(n.to)} tooltip={n.label}>
                    <Link to={n.to}>
                      <n.icon />
                      <span>{n.label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            {userMenu.mounted ? (
              <React.Suspense fallback={<UserMenuPlaceholder me={me} busy={userMenuOpen} />}>
                <AppSidebarUserMenu open={userMenuOpen} onOpenChange={handleUserMenuOpenChange} />
              </React.Suspense>
            ) : (
              <UserMenuPlaceholder me={me} onActivate={handleActivateUserMenu} />
            )}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
