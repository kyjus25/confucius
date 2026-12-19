// Sidebar user menu (Radix dropdown), split into its own chunk:
// fetched on hover/focus/click of the footer button, not on first
// load. The placeholder in app-sidebar.tsx is visually identical.

import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import { ChevronsUpDownIcon, KeyboardIcon, LogOutIcon, MonitorIcon, MoonIcon, RotateCcwIcon, SunIcon } from "lucide-react"
import { useTheme } from "next-themes"
import { useLogout, useMe, useResetMock } from "@/lib/queries"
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
  const reset = useResetMock()
  const logout = useLogout()
  const navigate = useNavigate()
  const { theme, setTheme } = useTheme()
  const [open, setOpen] = React.useState(initialOpen)
  const name = me?.name ?? "Alex Rivers"
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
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
        <DropdownMenuItem
          onMouseEnter={() => window.dispatchEvent(new Event("confucius:preload-shortcuts"))}
          onClick={() => window.dispatchEvent(new Event("confucius:shortcuts"))}
        >
          <KeyboardIcon /> Keyboard shortcuts
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => reset.mutate()}>
          <RotateCcwIcon /> Reset mock data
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
