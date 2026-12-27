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
import { ThemeProvider } from "next-themes"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { AppSidebar } from "@/components/app-sidebar"
import { OfflineBanner, OfflineQueueDialog } from "@/components/offline-banner"
import { CardDrawerProvider } from "@/components/card/card-drawer"
import { LazyDevtools, LazyOverlays, LazyToaster } from "@/components/lazy-overlays"
import { getSessionMe, type Me } from "@/lib/session"
import { queryKeys, useCards, useMe, useLiveSync } from "@/lib/queries"
import { ApiError } from "@/lib/api"
import { clearAllOfflineData, fetchClientMe, useOfflineSync } from "@/lib/offline"
import { setOwnerName } from "@/lib/agents"
import { clearAppBadge, initInstallPromptCapture, registerServiceWorker, syncAppBadge } from "@/lib/pwa"
import { AccentProvider, DEFAULT_THEME_MODE, THEME_INIT_SCRIPT, THEME_STORAGE_KEY } from "@/lib/theme"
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
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "Confucius" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { title: "Confucius" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "icon", type: "image/x-icon", href: "/favicon.ico" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon-v2.png" },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  // Session gate. The key is in an httpOnly cookie, so this runs during
  // SSR: no cookie, no shell, a straight redirect to /login. Signed-in
  // visitors hitting /login bounce home the same way.
  beforeLoad: async ({ context, location }) => {
    if (location.pathname.startsWith("/api/")) return
    const cached = context.queryClient.getQueryData<Me>(queryKeys.me)
    let me: Me | null = cached ?? null
    if (!me) {
      if (typeof window === "undefined") {
        me = await getSessionMe()
      } else {
        const res = await fetchClientMe()
        if (res.unauthed) void clearAllOfflineData()
        me = res.me
      }
    }
    if (me && !cached) context.queryClient.setQueryData(queryKeys.me, me)
    // Seed the owner display name here too: beforeLoad fills the me
    // cache directly, so useMe's queryFn (which sets it) may not run
    // until the cache goes stale, leaving chat/history showing "You".
    if (me?.role === "owner") setOwnerName(me.name)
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
        <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        {children}
        <ClientOnly>
          <LazyDevtools />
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
  const isOwner = me.isSuccess && me.data?.role === "owner"
  const unauthed = me.isError && me.error instanceof ApiError && me.error.status === 401
  useLiveSync(me.isSuccess)
  useOfflineSync(!onLogin && isOwner)
  const { data: cards } = useCards(!onLogin && isOwner)

  // Register the service worker and capture install prompts once on the client.
  React.useEffect(() => {
    registerServiceWorker()
    initInstallPromptCapture()
  }, [])

  // Keep the app icon badge synced with open inbox cards (decide/act/know)
  // for owner sessions only; clear on login, unauthenticated, or non-owner.
  React.useEffect(() => {
    if (onLogin || unauthed || (me.isSuccess && !isOwner)) {
      clearAppBadge()
      return
    }
    if (!isOwner || !cards) return
    const openInboxCount = cards.filter(
      (c) => c.status === "open" && (c.intent === "decide" || c.intent === "act" || c.intent === "know"),
    ).length
    syncAppBadge(openInboxCount)
  }, [onLogin, unauthed, me.isSuccess, isOwner, cards])

  // The beforeLoad gate already redirected during SSR. This only covers
  // a session dying mid-visit (cookie cleared or expired elsewhere).
  React.useEffect(() => {
    if (!onLogin && unauthed) navigate({ to: "/login" })
  }, [onLogin, unauthed, navigate])

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme={DEFAULT_THEME_MODE}
      storageKey={THEME_STORAGE_KEY}
      enableSystem
      disableTransitionOnChange
    >
      <AccentProvider>
        <TooltipProvider delayDuration={300}>
          <CardDrawerProvider>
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
                  <OfflineBanner />
                  <Outlet />
                </SidebarInset>
              </SidebarProvider>
            )}
            {!onLogin && isOwner && <OfflineQueueDialog />}
            {!onLogin && me.isSuccess && <LazyOverlays />}
          </CardDrawerProvider>
          {!onLogin && <LazyToaster />}
        </TooltipProvider>
      </AccentProvider>
    </ThemeProvider>
  )
}
