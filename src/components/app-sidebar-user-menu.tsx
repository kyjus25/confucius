// Sidebar user menu (Radix dropdown), split into its own chunk:
// fetched on hover/focus/click of the footer button, not on first
// load. The placeholder in app-sidebar.tsx is visually identical.

import * as React from "react"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { ChevronsUpDownIcon, KeyboardIcon, LogOutIcon, MonitorIcon, MoonIcon, SettingsIcon, SunIcon } from "lucide-react"
import { useTheme } from "next-themes"
import { normalizeThemeMode } from "@/lib/theme"
import { useLiveStatus, useLogout, useMe } from "@/lib/queries"
import { useInstanceHost } from "@/lib/use-instance-host"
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
import { LiveStatusDot, liveStatusMeta } from "@/components/card/meta"

export function AppSidebarUserMenu({
  open,
  onOpenChange,
  onNavigate,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onNavigate?: () => void
}) {
  const { data: me } = useMe()
  const logout = useLogout()
  const navigate = useNavigate()
  const { theme, setTheme } = useTheme()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const name = me?.name ?? "Owner"
  const host = useInstanceHost()
  const liveStatus = useLiveStatus()
  // Close on route change and when a card drawer opens; Radix
  // handles outside click and Escape (wired explicitly below too).
  // Compare values, not a first-run flag: StrictMode double-runs
  // effects in dev, and a flag flips on run one so run two would
  // close a menu that just opened on first mount.
  const prevPath = React.useRef(pathname)
  React.useEffect(() => {
    if (prevPath.current === pathname) return
    prevPath.current = pathname
    onOpenChange(false)
  }, [pathname, onOpenChange])
  React.useEffect(() => {
    const close = () => onOpenChange(false)
    window.addEventListener("confucius:drawer-open", close)
    return () => window.removeEventListener("confucius:drawer-open", close)
  }, [onOpenChange])
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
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
      </DropdownMenuTrigger>
      {/* Keep the default z-50: the mobile sidebar is a Sheet at
          z-50, so anything lower opens behind it. The menu portal
          mounts after the sheet, so equal z wins; the card
          drawer mounts later still and closes this via the
          drawer-open event above. */}
      <DropdownMenuContent
        side="top"
        align="start"
        className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
        onInteractOutside={() => onOpenChange(false)}
        onEscapeKeyDown={() => onOpenChange(false)}
        // No onFocusOutside: on first open this component mounts
        // from a lazy chunk and the placeholder trigger unmounts,
        // dropping focus to <body>, which can read as focus
        // leaving the menu the instant it appears. Radix's
        // default focus-outside dismissal still handles tabbing
        // away once open (verified).
      >
        <div className="flex flex-col items-center gap-2 px-2 pt-3 pb-2 text-center">
          <span className="relative shrink-0">
            <Avatar className="size-16 rounded-2xl">
              {me?.pfpUrl ? <AvatarImage src={me.pfpUrl} alt="" /> : null}
              <AvatarFallback className="rounded-2xl bg-foreground text-xl font-semibold text-background">{name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</AvatarFallback>
            </Avatar>
            <LiveStatusDot className="size-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-muted-foreground">{host || "\u00A0"}</p>
            <p className="mt-1 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
              <span aria-hidden className={`size-1.5 rounded-full ${liveStatusMeta[liveStatus].dot}`} />
              {liveStatusMeta[liveStatus].label}
            </p>
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={normalizeThemeMode(theme)} onValueChange={(v) => setTheme(normalizeThemeMode(v))}>
          <DropdownMenuRadioItem value="light">
            <SunIcon /> Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <MoonIcon /> Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <MonitorIcon /> Auto
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => {
            onOpenChange(false)
            onNavigate?.()
            navigate({ to: "/settings" })
          }}
        >
          <SettingsIcon /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem
          onMouseEnter={() => window.dispatchEvent(new Event("confucius:preload-shortcuts"))}
          onPointerDown={() => window.dispatchEvent(new Event("confucius:preload-shortcuts"))}
          onTouchStart={() => window.dispatchEvent(new Event("confucius:preload-shortcuts"))}
          onClick={() => window.dispatchEvent(new Event("confucius:shortcuts"))}
        >
          <KeyboardIcon /> Keyboard shortcuts
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={async () => {
            onOpenChange(false)
            onNavigate?.()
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
