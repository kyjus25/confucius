// Confucius service worker: Web Push delivery + installability only.
// Online-only app: never cache app shell, API responses, or pages so
// authenticated content is never served stale.

self.addEventListener("install", () => {
  self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim())
})

// Plain network passthrough: keeps SSE (/api/events), redirects, and
// authenticated pages completely untouched by the service worker.
self.addEventListener("fetch", () => {})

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
