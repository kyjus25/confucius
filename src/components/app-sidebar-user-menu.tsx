// Sidebar user menu (Radix dropdown), split into its own chunk:
// fetched on hover/focus/click of the footer button, not on first
// load. The placeholder in app-sidebar.tsx is visually identical.

import * as React from "react"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { ChevronsUpDownIcon, KeyboardIcon, LogOutIcon, MonitorIcon, MoonIcon, SettingsIcon, SunIcon } from "lucide-react"
import { useTheme } from "next-themes"
import { useLogout, useMe } from "@/lib/queries"
import { SidebarMenuButton } from "@/components/ui/sidebar"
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
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"

export function AppSidebarUserMenu({ initialOpen = false }: { initialOpen?: boolean }) {
  const { data: me } = useMe()
  const logout = useLogout()
  const navigate = useNavigate()
  const { theme, setTheme } = useTheme()
  const [open, setOpen] = React.useState(initialOpen)
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const name = me?.name ?? "Owner"
  // Close on route change and when a ticket drawer opens; Radix
  // handles outside click and Escape (wired explicitly below too).
  const firstPath = React.useRef(true)
  React.useEffect(() => {
    if (firstPath.current) { firstPath.current = false; return }
    setOpen(false)
  }, [pathname])
  React.useEffect(() => {
    const close = () => setOpen(false)
    window.addEventListener("confucius:drawer-open", close)
    return () => window.removeEventListener("confucius:drawer-open", close)
  }, [])
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
          <Avatar className="size-8 rounded-lg">
            {me?.pfpUrl ? <AvatarImage src={me.pfpUrl} alt="" /> : null}
            <AvatarFallback className="rounded-lg bg-foreground text-xs font-semibold text-background">{name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</AvatarFallback>
          </Avatar>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">{name}</span>
            <span className="truncate text-xs text-muted-foreground">confucius.example.com</span>
          </div>
          <ChevronsUpDownIcon className="ml-auto size-4" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      {/* Keep the default z-50: the mobile sidebar is a Sheet at
          z-50, so anything lower opens behind it. The menu portal
          mounts after the sheet, so equal z wins; the ticket
          drawer mounts later still and closes this via the
          drawer-open event above. */}
      <DropdownMenuContent
        side="top"
        align="start"
        className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
        onInteractOutside={() => setOpen(false)}
        onEscapeKeyDown={() => setOpen(false)}
        onFocusOutside={() => setOpen(false)}
      >
        <div className="flex flex-col items-center gap-2 px-2 pt-3 pb-2 text-center">
          <Avatar className="size-16 rounded-2xl">
            {me?.pfpUrl ? <AvatarImage src={me.pfpUrl} alt="" /> : null}
            <AvatarFallback className="rounded-2xl bg-foreground text-xl font-semibold text-background">{name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-muted-foreground">confucius.example.com</p>
          </div>
        </div>
        <DropdownMenuSeparator />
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
        <DropdownMenuItem onClick={() => { setOpen(false); navigate({ to: "/settings" }) }}>
          <SettingsIcon /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem
          onMouseEnter={() => window.dispatchEvent(new Event("confucius:preload-shortcuts"))}
          onClick={() => window.dispatchEvent(new Event("confucius:shortcuts"))}
        >
          <KeyboardIcon /> Keyboard shortcuts
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={async () => {
            await logout()
            navigate({ to: "/login" })
          }}
        >
          <LogOutIcon /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
