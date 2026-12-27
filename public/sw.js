// Confucius service worker: offline PWA caching + Web Push delivery.
// Caching policy:
// - App shell static assets (JS/CSS/fonts/manifest/icons): cache-first in SHELL_CACHE.
// - Page navigations (non-API, non-/login): network-first falling back to cached shell.
// - API GET /api/cards, /api/cards/:id, /api/me: stale-while-revalidate in DATA_CACHE.
// - Never cache non-GET requests, cross-origin requests, /api/events (SSE),
//   /api/session, /api/setup*, /api/push/*, /api/wipe, /api/reset, or /login.
// - On logout/wipe, the client posts CLEAR_CACHES to delete all Confucius caches.

const CACHE_VERSION = "v1"
const CACHE_PREFIX = "confucius-"
const SHELL_CACHE = `${CACHE_PREFIX}shell-${CACHE_VERSION}`
const DATA_CACHE = `${CACHE_PREFIX}data-${CACHE_VERSION}`
const CURRENT_CACHES = [SHELL_CACHE, DATA_CACHE]

const PRECACHE_ASSETS = [
  "/manifest.webmanifest",
  "/favicon.svg",
  "/favicon.ico",
  "/icon-192-v2.png",
  "/icon-512-v2.png",
  "/icon-maskable-512-v2.png",
  "/apple-touch-icon-v2.png",
  "/badge-96-v2.png",
]

const STATIC_EXT_RE = /\.(?:js|mjs|css|woff2?|png|svg|ico|webp|webmanifest)$/i
const SINGLE_CARD_API_RE = /^\/api\/cards\/[^/]+$/

function isStaticAssetPath(pathname) {
  if (pathname === "/sw.js") return false
  if (pathname.startsWith("/api/") || pathname.startsWith("/_")) return false
  if (pathname.startsWith("/assets/")) return true
  if (PRECACHE_ASSETS.includes(pathname)) return true
  return STATIC_EXT_RE.test(pathname)
}

function isCacheableApiPath(pathname) {
  return pathname === "/api/me" || pathname === "/api/cards" || SINGLE_CARD_API_RE.test(pathname)
}

function isCacheableNavigation(request, url) {
  if (request.mode !== "navigate") return false
  const p = url.pathname
  if (p === "/login" || p.startsWith("/api/") || p.startsWith("/_")) return false
  return true
}

function classifyRequest(request, origin) {
  if (!request || request.method !== "GET") return "passthrough"
  let url
  try {
    url = new URL(request.url, origin)
  } catch {
    return "passthrough"
  }
  if (url.origin !== origin) return "passthrough"
  if (isCacheableApiPath(url.pathname)) return "api-swr"
  if (isStaticAssetPath(url.pathname)) return "static-cache-first"
  if (isCacheableNavigation(request, url)) return "nav-network-first"
  return "passthrough"
}

function isCacheableResponse(res) {
  if (!res || !res.ok || res.status !== 200) return false
  // Only cache same-origin responses (or default type in test harnesses).
  if (res.type && res.type !== "basic" && res.type !== "default") return false
  return true
}

function withSwCacheHeader(res) {
  const headers = new Headers(res.headers)
  headers.set("X-Confucius-SW-Cache", "hit")
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  })
}

async function notifyClients(msg) {
  try {
    const clients = await self.clients.matchAll({ type: "window" })
    for (const c of clients) {
      try {
        c.postMessage(msg)
      } catch {}
    }
  } catch {}
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => Promise.all(PRECACHE_ASSETS.map((url) => cache.add(url).catch(() => {}))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !CURRENT_CACHES.includes(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener("message", (event) => {
  const data = event.data
  if (!data || typeof data !== "object") return
  if (data.type === "CLEAR_CACHES") {
    event.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX)).map((key) => caches.delete(key))),
        ),
    )
  } else if (data.type === "SKIP_WAITING") {
    self.skipWaiting()
  }
})

async function handleStaticCacheFirst(request) {
  const cache = await caches.open(SHELL_CACHE)
  const cached = await cache.match(request)
  if (cached) return cached
  const res = await fetch(request)
  if (isCacheableResponse(res)) {
    await cache.put(request, res.clone())
  }
  return res
}

async function handleNavigationNetworkFirst(request) {
  const cache = await caches.open(SHELL_CACHE)
  try {
    const res = await fetch(request)
    if (isCacheableResponse(res) && !res.redirected) {
      let finalPath = "/"
      try {
        finalPath = new URL(res.url || request.url, self.location.origin).pathname
      } catch {}
      if (finalPath !== "/login") {
        await cache.put(request, res.clone())
        // Keep a generic shell entry at "/" so unvisited routes can load offline.
        await cache.put("/", res.clone())
      }
    }
    return res
  } catch {
    const exact = await cache.match(request)
    if (exact) return exact
    const shell = await cache.match("/")
    if (shell) return shell
    return new Response(
      "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Offline</title></head><body><h1>Offline</h1><p>Reconnect to load Confucius.</p></body></html>",
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
    )
  }
}

function handleApiStaleWhileRevalidate(event, request) {
  const url = new URL(request.url, self.location.origin)
  return (async () => {
    const cache = await caches.open(DATA_CACHE)
    const cached = await cache.match(request)

    const networkPromise = fetch(request)
      .then(async (res) => {
        void notifyClients({ type: "SW_NETWORK_STATUS", online: true })
        if (isCacheableResponse(res)) {
          await cache.put(request, res.clone())
          if (cached) {
            try {
              const data = await res.clone().json()
              void notifyClients({
                type: "SW_DATA_UPDATED",
                path: url.pathname,
                search: url.search,
                data,
              })
            } catch {}
          }
        } else if (res.status === 401) {
          await cache.delete(request)
        }
        return res
      })
      .catch((err) => {
        void notifyClients({ type: "SW_NETWORK_STATUS", online: false })
        throw err
      })

    if (cached) {
      event.waitUntil(networkPromise.catch(() => {}))
      return withSwCacheHeader(cached)
    }
    return await networkPromise
  })()
}

self.addEventListener("fetch", (event) => {
  const strategy = classifyRequest(event.request, self.location.origin)
  if (strategy === "passthrough") return
  if (strategy === "static-cache-first") {
    event.respondWith(handleStaticCacheFirst(event.request))
  } else if (strategy === "nav-network-first") {
    event.respondWith(handleNavigationNetworkFirst(event.request))
  } else if (strategy === "api-swr") {
    event.respondWith(handleApiStaleWhileRevalidate(event, event.request))
  }
})

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/")
  const raw = self.atob(base64)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

function sameByteArray(a, b) {
  if (!a || !b) return false
  const va = a instanceof Uint8Array ? a : new Uint8Array(a)
  const vb = b instanceof Uint8Array ? b : new Uint8Array(b)
  if (va.byteLength !== vb.byteLength) return false
  for (let i = 0; i < va.byteLength; i++) {
    if (va[i] !== vb[i]) return false
  }
  return true
}

// Notifications are generic by design: card content is fetched from the
// instance when the notification is opened, never carried in the push
// payload. Display text is chosen here from the payload kind alone, so a
// stale payload that still contains card text cannot surface it.
const GENERIC_PUSH_COPY = {
  card: {
    title: "Needs your attention",
    body: "A card is waiting in your inbox.",
  },
  chat: {
    title: "New message",
    body: "An agent replied on a card.",
  },
  "follow-up": {
    title: "Follow-up questions",
    body: "An agent needs more from you.",
  },
  test: {
    title: "Push test",
    body: "Push notifications are working on this device.",
  },
}

const FALLBACK_PUSH_COPY = {
  title: "Something needs attention",
  body: "Open the app to take a look.",
}

self.addEventListener("push", (event) => {
  let payload = { url: "/" }
  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() }
    } catch {
      // Non-JSON payload: keep the generic notification.
    }
  }

  const copy =
    typeof payload.kind === "string" && Object.hasOwn(GENERIC_PUSH_COPY, payload.kind)
      ? GENERIC_PUSH_COPY[payload.kind]
      : FALLBACK_PUSH_COPY
  const options = {
    body: copy.body,
    icon: payload.icon || "/icon-192-v2.png",
    badge: payload.badge || "/badge-96-v2.png",
    tag: payload.tag || undefined,
    renotify: Boolean(payload.tag),
    data: { url: payload.url || "/" },
  }

  const tasks = [self.registration.showNotification(copy.title, options)]
  if (typeof payload.badgeCount === "number" && self.navigator) {
    if (payload.badgeCount > 0 && typeof self.navigator.setAppBadge === "function") {
      tasks.push(self.navigator.setAppBadge(payload.badgeCount).catch(() => {}))
    } else if (payload.badgeCount === 0 && typeof self.navigator.clearAppBadge === "function") {
      tasks.push(self.navigator.clearAppBadge().catch(() => {}))
    }
  }
  event.waitUntil(Promise.all(tasks))
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const rawUrl = event.notification.data && event.notification.data.url ? event.notification.data.url : "/"
  let targetUrl = new URL("/", self.location.origin).href
  try {
    const parsed = new URL(rawUrl, self.location.origin)
    if (parsed.origin === self.location.origin) targetUrl = parsed.href
  } catch {
    // Keep same-origin root fallback on malformed URLs.
  }

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
      const sameOrigin = clients.filter((c) => {
        try {
          return new URL(c.url).origin === self.location.origin
        } catch {
          return false
        }
      })
      const existing = sameOrigin.find((c) => c.focused) || sameOrigin[0]
      if (existing) {
        if (existing.url === targetUrl) {
          try {
            return await existing.focus()
          } catch {
            return
          }
        }
        if (typeof existing.navigate === "function") {
          let navigated = null
          try {
            navigated = await existing.navigate(targetUrl)
          } catch {
            navigated = null
          }
          if (navigated) {
            try {
              await navigated.focus()
            } catch {
              // Navigation succeeded; do not open a duplicate window if focus rejects.
            }
            return
          }
        }
      }
      return self.clients.openWindow(targetUrl)
    }),
  )
})

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const cfgRes = await fetch("/api/push/config", { credentials: "same-origin" })
      if (!cfgRes.ok) return
      const cfg = await cfgRes.json()
      if (!cfg || !cfg.publicKey) return

      const expectedKey = urlBase64ToUint8Array(cfg.publicKey)
      let sub = null
      let createdFresh = false

      if (event.newSubscription) {
        const newKey =
          event.newSubscription.options && event.newSubscription.options.applicationServerKey
            ? event.newSubscription.options.applicationServerKey
            : null
        if (sameByteArray(newKey, expectedKey)) {
          sub = event.newSubscription
        } else {
          try {
            await event.newSubscription.unsubscribe()
          } catch {}
        }
      }

      if (!sub) {
        sub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKey,
        })
        createdFresh = true
      }

      const json = sub.toJSON()
      if (!json || !json.endpoint || !json.keys || !json.keys.p256dh || !json.keys.auth) {
        if (createdFresh) {
          try {
            await sub.unsubscribe()
          } catch {}
        }
        return
      }

      const oldEndpoint =
        event.oldSubscription && event.oldSubscription.endpoint ? event.oldSubscription.endpoint : null
      const replacesEndpoint = oldEndpoint && oldEndpoint !== json.endpoint ? oldEndpoint : undefined

      let postRes
      try {
        postRes = await fetch("/api/push/subscriptions", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subscription: {
              endpoint: json.endpoint,
              keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
            },
            ...(replacesEndpoint ? { replacesEndpoint } : {}),
          }),
        })
      } catch {
        postRes = null
      }
      if (!postRes || !postRes.ok) {
        if (createdFresh) {
          try {
            await sub.unsubscribe()
          } catch {}
        }
        return
      }
    })().catch(() => {}),
  )
})
