import { createRootRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router"
import * as React from "react"
import { ThemeProvider } from "next-themes"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Toaster } from "@/components/ui/sonner"
import { Skeleton } from "@/components/ui/skeleton"
import { AppSidebar } from "@/components/app-sidebar"
import { CommandMenu, ShortcutsDialog } from "@/components/command-menu"
import { useTickets, useMe, useMockChangeSync } from "@/lib/queries"

export const Route = createRootRoute({
  component: Root,
})

function ShellSkeleton() {
  return (
    <div className="flex min-h-svh">
      <div className="hidden w-64 shrink-0 space-y-3 border-r p-4 md:block">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-3/4" />
      </div>
      <div className="flex-1 space-y-4 p-6 sm:p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-24 w-full" />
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
          <ShellSkeleton />
        ) : unauthed ? (
          <ShellSkeleton />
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
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </ThemeProvider>
  )
}
