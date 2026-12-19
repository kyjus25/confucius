import * as React from "react"
import { Link, useRouterState } from "@tanstack/react-router"
import {
  BlocksIcon,
  CalendarIcon,
  ChevronsUpDownIcon,
  HistoryIcon,
  HomeIcon,
  InboxIcon,
  PaperclipIcon,
} from "lucide-react"
import { groupInbox, needsAnswerCount } from "@/lib/selectors"
import { useAgents, useTickets, useMe } from "@/lib/queries"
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
} from "@/components/ui/sidebar"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Skeleton } from "@/components/ui/skeleton"
import { LogoMark } from "./logo"
import { AgentAvatar, LiveStatusDot } from "./ticket/meta"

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
        <span className="truncate text-xs text-muted-foreground">confucius.example.com</span>
      </div>
      <ChevronsUpDownIcon className="ml-auto size-4" />
    </SidebarMenuButton>
  )
}

export function AppSidebar() {
  const [userMenu, setUserMenu] = React.useState<{ mounted: boolean; open: boolean }>({ mounted: false, open: false })
  const { data: tickets = [], isPending: ticketsPending } = useTickets()
  const { data: me } = useMe()
  const { data: agents = [] } = useAgents()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const hash = useRouterState({ select: (s) => s.location.hash.replace(/^#/, "") })
  const doneFilter = useRouterState({ select: (s) => s.location.searchStr.includes("status=done") })
  const g = groupInbox(tickets)

  const attachmentCount = tickets.reduce(
    (sum, c) => sum + c.attachments.length + c.chat.reduce((s, m) => s + (m.attachments?.length ?? 0), 0),
    0,
  )

  const nav = [
    { to: "/", label: "Home", icon: HomeIcon },
    { to: "/inbox", label: "Inbox", icon: InboxIcon, badge: g.total },
    { to: "/calendar", label: "Calendar", icon: CalendarIcon },
    { to: "/attachments", label: "Attachments", icon: PaperclipIcon, mutedBadge: attachmentCount },
    { to: "/history", label: "History", icon: HistoryIcon },
  ] as const

  const isActive = (to: string) => (to === "/" ? path === "/" : path.startsWith(to))
  const perAgent = agents
    .map((a) => ({ a, n: tickets.filter((c) => c.source_agent === a.id && c.status === "open" && c.kind !== "dashboard").length }))
    .filter((x) => x.n > 0)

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
              {nav.map((n) => (
                <SidebarMenuItem key={n.to}>
                  <SidebarMenuButton asChild isActive={isActive(n.to)} tooltip={n.label}>
                    <Link to={n.to}>
                      <n.icon />
                      <span>{n.label}</span>
                    </Link>
                  </SidebarMenuButton>
                  {"badge" in n &&
                    (ticketsPending ? (
                      <SidebarMenuBadge aria-hidden="true">
                        <Skeleton className="h-3.5 w-4 rounded-full" />
                      </SidebarMenuBadge>
                    ) : (
                      n.badge > 0 && (
                        <SidebarMenuBadge className="rounded-full bg-primary/12 text-primary peer-data-[active=true]/menu-button:text-primary">{n.badge}</SidebarMenuBadge>
                      )
                    ))}
                  {"mutedBadge" in n &&
                    (ticketsPending ? (
                      <SidebarMenuBadge aria-hidden="true">
                        <Skeleton className="h-3 w-4 rounded-full" />
                      </SidebarMenuBadge>
                    ) : (
                      n.mutedBadge > 0 && <SidebarMenuBadge className="text-muted-foreground">{n.mutedBadge}</SidebarMenuBadge>
                    ))}
                  {n.to === "/inbox" && (
                    <SidebarMenuSub>
                      {[
                        { label: "Today", n: g.today.length, hash: "today", search: undefined },
                        { label: "Needs review", n: g.review.length, hash: "review", search: undefined },
                        { label: "Stale", n: g.stale.length, hash: "stale", search: undefined },
                        { label: "FYI", n: g.fyi.length, hash: "fyi", search: undefined },
                        // Done encompasses every terminal status
                        // (done/resolved/dismissed/acknowledged/withdrawn);
                        // Responded is awaiting the agent, not done.
                        { label: "Done", n: g.done.length, hash: "done", search: { status: "done" as const } },
                        { label: "Snoozed", n: g.snoozed.length, hash: "snoozed", search: undefined },
                      ].map((s) => (
                        <SidebarMenuSubItem key={s.label}>
                          <SidebarMenuSubButton
                            asChild
                            isActive={path === "/inbox" && (s.label === "Done" ? doneFilter : hash === s.hash && !doneFilter)}
                          >
                            <Link to="/inbox" hash={s.hash} search={s.search}>
                              <span className="flex-1">{s.label}</span>
                              {ticketsPending ? (
                                <span className="flex w-4 justify-end" aria-hidden="true">
                                  <Skeleton className="h-3 w-3 rounded-full" />
                                </span>
                              ) : (
                                <span className="w-4 text-right text-xs text-muted-foreground tabular">{s.n}</span>
                              )}
                            </Link>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      ))}
                    </SidebarMenuSub>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup className="group-data-[collapsible=icon]:hidden">
          <SidebarGroupLabel>Open tickets by agent</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="min-h-7">
              {ticketsPending ? (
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
                    <SidebarMenuButton asChild size="sm">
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
              <React.Suspense fallback={<UserMenuPlaceholder me={me} busy />}>
                <AppSidebarUserMenu initialOpen={userMenu.open} />
              </React.Suspense>
            ) : (
              <UserMenuPlaceholder me={me} onActivate={() => setUserMenu({ mounted: true, open: true })} />
            )}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
