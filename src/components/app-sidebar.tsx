import { Link, useNavigate, useRouterState } from "@tanstack/react-router"
import {
  BlocksIcon,
  BotIcon,
  CalendarIcon,
  ChevronsUpDownIcon,
  HistoryIcon,
  HomeIcon,
  InboxIcon,
  KeyboardIcon,
  MonitorIcon,
  MoonIcon,
  PaperclipIcon,
  LogOutIcon,
  RotateCcwIcon,
  SettingsIcon,
  SunIcon,
} from "lucide-react"
import { useTheme } from "next-themes"
import { groupInbox, needsAnswerCount } from "@/lib/selectors"
import { useTickets, useLogout, useMe, useResetMock } from "@/lib/queries"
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { LogoMark } from "./logo"
import { AgentAvatar } from "./ticket/meta"

export function AppSidebar() {
  const { data: tickets = [], isPending: ticketsPending } = useTickets()
  const { data: me } = useMe()
  const reset = useResetMock()
  const logout = useLogout()
  const navigate = useNavigate()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const hash = useRouterState({ select: (s) => s.location.hash.replace(/^#/, "") })
  const g = groupInbox(tickets)
  const { theme, setTheme } = useTheme()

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
                  {"badge" in n && n.badge > 0 && (
                    <SidebarMenuBadge className="rounded-full bg-primary/12 text-primary peer-data-[active=true]/menu-button:text-primary">{n.badge}</SidebarMenuBadge>
                  )}
                  {"mutedBadge" in n && n.mutedBadge > 0 && (
                    <SidebarMenuBadge className="text-muted-foreground">{n.mutedBadge}</SidebarMenuBadge>
                  )}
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
                              <span className="w-4 text-right text-xs text-muted-foreground tabular">{ticketsPending ? "" : s.n}</span>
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

        {!ticketsPending && perAgent.length > 0 && (
        <SidebarGroup className="group-data-[collapsible=icon]:hidden">
          <SidebarGroupLabel>Open tickets by agent</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {perAgent.map(({ a, n }) => (
                <SidebarMenuItem key={a.id}>
                  <SidebarMenuButton asChild size="sm">
                    <Link to="/inbox" search={{ agent: a.id }}>
                      <AgentAvatar id={a.id} className="size-5 text-[9px]" />
                      <span>{a.name}</span>
                    </Link>
                  </SidebarMenuButton>
                  <SidebarMenuBadge className="text-muted-foreground">{n}</SidebarMenuBadge>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        )}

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
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
                  <Avatar className="size-8 rounded-lg">
                    <AvatarFallback className="rounded-lg bg-foreground text-xs font-semibold text-background">JW</AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{me?.name ?? "Justin White"}</span>
                    <span className="truncate text-xs text-muted-foreground">confucius.justinwhite.dev</span>
                  </div>
                  <ChevronsUpDownIcon className="ml-auto size-4" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Theme</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
                  <DropdownMenuRadioItem value="light">
                    <SunIcon /> Light
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark">
                    <MoonIcon /> Dark
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="system">
                    <MonitorIcon /> System
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => window.dispatchEvent(new Event("confucius:shortcuts"))}>
                  <KeyboardIcon /> Keyboard shortcuts
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => reset.mutate()}>
                  <RotateCcwIcon /> Reset mock data
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    logout()
                    navigate({ to: "/login" })
                  }}
                >
                  <LogOutIcon /> Log out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
