import {
  ClientOnly,
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  redirect,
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
import { getSessionMe, type Me } from "@/lib/session"
import { queryKeys, useMe, useMockChangeSync } from "@/lib/queries"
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
  // Session gate. The key is in an httpOnly cookie, so this runs during
  // SSR: no cookie, no shell, a straight redirect to /login. Signed-in
  // visitors hitting /login bounce home the same way.
  beforeLoad: async ({ context, location }) => {
    if (location.pathname.startsWith("/api/")) return
    const cached = context.queryClient.getQueryData<Me>(queryKeys.me)
    const me = cached ?? (await getSessionMe())
    if (me && !cached) context.queryClient.setQueryData(queryKeys.me, me)
    if (!me && location.pathname !== "/login") throw redirect({ to: "/login" })
    if (me && location.pathname === "/login") throw redirect({ to: "/" })
  },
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
  // Key off the committed match, not location.pathname: pathname flips
  // the moment a navigation starts, while Outlet still renders the
  // previous route until beforeLoad resolves. That gap put the login
  // form inside the dashboard shell after signing in.
  const onLogin = useRouterState({
    select: (s) => s.matches[s.matches.length - 1]?.routeId === "/login",
  })
  const navigate = useNavigate()
  const me = useMe()
  useMockChangeSync()

  const unauthed = me.isError

  // The beforeLoad gate already redirected during SSR. This only covers
  // a session dying mid-visit (cookie cleared or expired elsewhere).
  React.useEffect(() => {
    if (!onLogin && unauthed) navigate({ to: "/login" })
  }, [onLogin, unauthed, navigate])

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      <TooltipProvider delayDuration={300}>
        {onLogin ? (
          <Outlet />
        ) : !me.data ? (
          // Auth not resolved yet (or just died): never flash app
          // content. SSR seeds me in beforeLoad, so this only shows
          // while the client re-checks or redirects to /login.
          <div className="min-h-svh" aria-hidden />
        ) : (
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
