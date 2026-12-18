import { createRootRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router"
import * as React from "react"
import { ThemeProvider } from "next-themes"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Toaster } from "@/components/ui/sonner"
import { AppSidebar } from "@/components/app-sidebar"
import { CommandMenu, ShortcutsDialog } from "@/components/command-menu"
import { getApiKey } from "@/lib/api"
import { useMe, useMockChangeSync } from "@/lib/queries"

export const Route = createRootRoute({
  component: Root,
})

function Root() {
  const path = useRouterState({ select: (s) => s.location.pathname })
  const navigate = useNavigate()
  const me = useMe()
  useMockChangeSync()

  const onLogin = path === "/login"
  const unauthed = me.isError
  // No key at all is known synchronously; there is nothing to show
  // until the redirect to /login lands.
  const noKey = !getApiKey()

  React.useEffect(() => {
    if (!onLogin && (unauthed || noKey)) navigate({ to: "/login" })
    if (onLogin && me.isSuccess) navigate({ to: "/" })
  }, [onLogin, unauthed, noKey, me.isSuccess, navigate])

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      <TooltipProvider delayDuration={300}>
        {onLogin ? (
          <Outlet />
        ) : unauthed || noKey ? null : (
          // Real shell immediately: sidebar nav, page titles, and static
          // controls are known before any data lands. Routes skeleton
          // only their data-dependent regions while queries pend.
          <SidebarProvider>
            <AppSidebar />
            <SidebarInset className="min-w-0">
              <Outlet />
            </SidebarInset>
          </SidebarProvider>
        )}
        {!onLogin && me.isSuccess && (
          <>
            <CommandMenu />
            <ShortcutsDialog />
          </>
        )}
        <Toaster position="top-right" />
      </TooltipProvider>
    </ThemeProvider>
  )
}
