import {
  ClientOnly,
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router"
import * as React from "react"
import type { QueryClient } from "@tanstack/react-query"
import { ReactQueryDevtools } from "@tanstack/react-query-devtools"
import { ThemeProvider } from "next-themes"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Toaster } from "@/components/ui/sonner"
import { AppSidebar } from "@/components/app-sidebar"
import { CommandMenu, ShortcutsDialog } from "@/components/command-menu"
import { getApiKey } from "@/lib/api"
import { useMe, useMockChangeSync } from "@/lib/queries"
import appCss from "../styles.css?url"

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1.0, viewport-fit=cover",
      },
      { name: "theme-color", content: "#ea7a2a" },
      { title: "Confucius" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  component: RootComponent,
})

function RootComponent() {
  return (
    <RootDocument>
      <RootLayout />
    </RootDocument>
  )
}

function RootDocument({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <ClientOnly>
          <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-right" />
        </ClientOnly>
        <Scripts />
      </body>
    </html>
  )
}

function RootLayout() {
  const path = useRouterState({ select: (s) => s.location.pathname })
  const navigate = useNavigate()
  const me = useMe()
  useMockChangeSync()

  const onLogin = path === "/login"
  const unauthed = me.isError
  // The API key lives in localStorage, so auth is only known on the
  // client. The server renders the shell; after mount, a missing key
  // redirects to /login. First client render matches the server.
  const [mounted, setMounted] = React.useState(false)
  React.useEffect(() => setMounted(true), [])
  const noKey = mounted && !getApiKey()

  React.useEffect(() => {
    if (!mounted) return
    if (!onLogin && (unauthed || noKey)) navigate({ to: "/login" })
    if (onLogin && me.isSuccess) navigate({ to: "/" })
  }, [mounted, onLogin, unauthed, noKey, me.isSuccess, navigate])

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      <TooltipProvider delayDuration={300}>
        {onLogin ? (
          <Outlet />
        ) : mounted && (unauthed || noKey) ? null : (
          // Real shell immediately, server-rendered: sidebar nav, page
          // titles, and static controls are known before any data
          // lands. Routes skeleton only their data-dependent regions
          // while queries pend.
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
