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
  SettingsIcon,
} from "lucide-react"
import { groupInbox, needsAnswerCount } from "@/lib/selectors"
import { useTickets, useMe } from "@/lib/queries"
import { AGENTS } from "@/lib/agents"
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
import { AgentAvatar } from "./ticket/meta"

const loadUserMenu = () => import("./app-sidebar-user-menu")
const AppSidebarUserMenu = React.lazy(() => loadUserMenu().then((m) => ({ default: m.AppSidebarUserMenu })))

export function AppSidebar() {
  const [userMenu, setUserMenu] = React.useState<{ mounted: boolean; open: boolean }>({ mounted: false, open: false })
  const { data: tickets = [], isPending: ticketsPending } = useTickets()
  const { data: me } = useMe()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const hash = useRouterState({ select: (s) => s.location.hash.replace(/^#/, "") })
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
  const perAgent = Object.values(AGENTS)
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
                        { label: "Today", n: g.today.length, hash: "today" },
                        { label: "Needs review", n: g.review.length, hash: "review" },
                        { label: "Stale", n: g.stale.length, hash: "stale" },
                        { label: "FYI", n: g.fyi.length, hash: "fyi" },
                        { label: "Responded", n: g.responded.length, hash: "responded" },
                        { label: "Snoozed", n: g.snoozed.length, hash: "snoozed" },
                      ].map((s) => (
                        <SidebarMenuSubItem key={s.label}>
                          <SidebarMenuSubButton asChild isActive={path === "/inbox" && hash === s.hash}>
                            <Link to="/inbox" hash={s.hash}>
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
                { to: "/agents", label: "Agents & delivery", icon: BotIcon },
                { to: "/components", label: "Component library", icon: BlocksIcon },
                { to: "/settings", label: "Settings", icon: SettingsIcon },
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
              <React.Suspense fallback={null}>
                <AppSidebarUserMenu initialOpen={userMenu.open} />
              </React.Suspense>
            ) : (
              <SidebarMenuButton
                size="lg"
                onMouseEnter={() => void loadUserMenu()}
                onFocus={() => void loadUserMenu()}
                onClick={() => setUserMenu({ mounted: true, open: true })}
              >
                <Avatar className="size-8 rounded-lg">
                  {me?.pfpUrl ? <AvatarImage src={me.pfpUrl} alt="" /> : null}
                  <AvatarFallback className="rounded-lg bg-foreground text-xs font-semibold text-background">{(me?.name ?? "Alex Rivers").split(" ").map((w) => w[0]).slice(0, 2).join("")}</AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">{me?.name ?? "Alex Rivers"}</span>
                  <span className="truncate text-xs text-muted-foreground">confucius.example.com</span>
                </div>
                <ChevronsUpDownIcon className="ml-auto size-4" />
              </SidebarMenuButton>
            )}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
