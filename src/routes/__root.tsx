import { createRootRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router"
import * as React from "react"
import { ThemeProvider } from "next-themes"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Toaster } from "@/components/ui/sonner"
import { DashboardSkeleton, InboxSkeleton, SidebarSkeleton, TicketDetailSkeleton } from "@/components/skeletons"
import { AppSidebar } from "@/components/app-sidebar"
import { CommandMenu, ShortcutsDialog } from "@/components/command-menu"
import { useTickets, useMe, useMockChangeSync } from "@/lib/queries"

export const Route = createRootRoute({
  component: Root,
})

function ShellSkeleton({ path }: { path: string }) {
  return (
    <div className="flex min-h-svh">
      <SidebarSkeleton />
      <div className="min-w-0 flex-1">
        {/* Page header bar */}
        <div className="flex h-14 items-center gap-2 border-b px-3 sm:px-4" aria-hidden>
          <div className="h-4 w-20 animate-pulse rounded-md bg-muted-foreground/15" />
          <div className="ml-auto h-8 w-40 animate-pulse rounded-md bg-muted-foreground/15" />
        </div>
        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {path.startsWith("/inbox") ? (
            <InboxSkeleton />
          ) : path.startsWith("/tickets/") ? (
            <TicketDetailSkeleton />
          ) : (
            <DashboardSkeleton />
          )}
        </main>
      </div>
    </div>
  )
}

function Root() {
  const path = useRouterState({ select: (s) => s.location.pathname })
  const navigate = useNavigate()
  const me = useMe()
  const tickets = useTickets()
  useMockChangeSync()

  const onLogin = path === "/login"
  const unauthed = me.isError

  React.useEffect(() => {
    if (!onLogin && unauthed) navigate({ to: "/login" })
    if (onLogin && me.isSuccess) navigate({ to: "/" })
  }, [onLogin, unauthed, me.isSuccess, navigate])

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      <TooltipProvider delayDuration={300}>
        {onLogin ? (
          <Outlet />
        ) : me.isPending || (me.isSuccess && tickets.isPending) ? (
          <ShellSkeleton path={path} />
        ) : unauthed ? (
          <ShellSkeleton path={path} />
        ) : (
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
