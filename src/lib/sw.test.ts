import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const SW_SOURCE = readFileSync(join(import.meta.dir, "../../public/sw.js"), "utf8")
const ORIGIN = "https://confucius.example"

interface MockCache {
  store: Map<string, Response>
  match: (req: Request | string) => Promise<Response | undefined>
  put: (req: Request | string, res: Response) => Promise<void>
  add: (url: string) => Promise<void>
  delete: (req: Request | string) => Promise<boolean>
}

function createSwHarness(fetchImpl: (req: Request | string) => Promise<Response>) {
  const cacheMap = new Map<string, Map<string, Response>>()
  const listeners = new Map<string, ((event: unknown) => void)[]>()
  const clientMessages: unknown[] = []
  let skipWaitingCalled = false
  let claimCalled = false

  const keyFor = (req: Request | string) => {
    const raw = typeof req === "string" ? req : req.url
    return new URL(raw, ORIGIN).href
  }

  const openCache = async (name: string): Promise<MockCache> => {
    let store = cacheMap.get(name)
    if (!store) {
      store = new Map()
      cacheMap.set(name, store)
    }
    return {
      store,
      match: async (req) => store!.get(keyFor(req))?.clone(),
      put: async (req, res) => {
        store!.set(keyFor(req), res.clone())
      },
      add: async (url) => {
        const res = await fetchImpl(new Request(new URL(url, ORIGIN).href))
        if (res.ok) store!.set(keyFor(url), res.clone())
      },
      delete: async (req) => store!.delete(keyFor(req)),
    }
  }

  const caches = {
    open: openCache,
    keys: async () => [...cacheMap.keys()],
    delete: async (name: string) => cacheMap.delete(name),
  }

  const selfMock = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      const list = listeners.get(type) ?? []
      list.push(fn)
      listeners.set(type, list)
    },
    skipWaiting: async () => {
      skipWaitingCalled = true
    },
    clients: {
      claim: async () => {
        claimCalled = true
      },
      matchAll: async () => [
        {
          postMessage: (msg: unknown) => {
            clientMessages.push(msg)
          },
        },
      ],
    },
    registration: {
      showNotification: async () => {},
      pushManager: { subscribe: async () => ({}) },
    },
    atob: globalThis.atob,
  }

  const run = new Function("self", "caches", "fetch", SW_SOURCE)
  run(selfMock, caches, fetchImpl)

  async function dispatchFetch(
    url: string,
    opts: { method?: string; mode?: RequestMode } = {},
  ): Promise<{ intercepted: boolean; response?: Response }> {
    const req = new Request(new URL(url, ORIGIN).href, { method: opts.method ?? "GET" })
    if (opts.mode) {
      Object.defineProperty(req, "mode", { value: opts.mode, configurable: true })
    }
    let respondedWith: Promise<Response> | undefined
    const waitUntilPromises: Promise<unknown>[] = []
    const event = {
      request: req,
      respondWith: (p: Promise<Response> | Response) => {
        respondedWith = Promise.resolve(p)
      },
      waitUntil: (p: Promise<unknown>) => {
        waitUntilPromises.push(p)
      },
    }
    for (const fn of listeners.get("fetch") ?? []) fn(event)
    if (!respondedWith) return { intercepted: false }
    const response = await respondedWith
    await Promise.allSettled(waitUntilPromises)
    return { intercepted: true, response }
  }

  async function dispatchLifecycle(type: "install" | "activate" | "message", extra: Record<string, unknown> = {}) {
    const waitUntilPromises: Promise<unknown>[] = []
    const event = {
      ...extra,
      waitUntil: (p: Promise<unknown>) => {
        waitUntilPromises.push(p)
      },
    }
    for (const fn of listeners.get(type) ?? []) fn(event)
    await Promise.allSettled(waitUntilPromises)
  }

  return {
    cacheMap,
    clientMessages,
    dispatchFetch,
    dispatchLifecycle,
    get skipWaitingCalled() {
      return skipWaitingCalled
    },
    get claimCalled() {
      return claimCalled
    },
    listeners,
  }
}

describe("public/sw.js offline caching rules", () => {
  test("never intercepts POST, cross-origin, SSE /api/events, auth/session, push, or /login", async () => {
    const sw = createSwHarness(async () => new Response("ok"))

    expect((await sw.dispatchFetch("/api/cards", { method: "POST" })).intercepted).toBe(false)
    expect((await sw.dispatchFetch("/api/cards/1/decide", { method: "POST" })).intercepted).toBe(false)
    expect((await sw.dispatchFetch("/api/events")).intercepted).toBe(false)
    expect((await sw.dispatchFetch("/api/session")).intercepted).toBe(false)
    expect((await sw.dispatchFetch("/api/session", { method: "DELETE" })).intercepted).toBe(false)
    expect((await sw.dispatchFetch("/api/setup-status")).intercepted).toBe(false)
    expect((await sw.dispatchFetch("/api/push/config")).intercepted).toBe(false)
    expect((await sw.dispatchFetch("/api/wipe", { method: "POST" })).intercepted).toBe(false)
    expect((await sw.dispatchFetch("/sw.js")).intercepted).toBe(false)
    expect((await sw.dispatchFetch("/login", { mode: "navigate" })).intercepted).toBe(false)
    expect((await sw.dispatchFetch("https://other.example/api/cards")).intercepted).toBe(false)
  })

  test("static assets use cache-first in versioned shell cache", async () => {
    let networkCalls = 0
    const sw = createSwHarness(async () => {
      networkCalls++
      return new Response("console.log('bundle')", { status: 200, headers: { "Content-Type": "text/javascript" } })
    })

    const first = await sw.dispatchFetch("/assets/app-abc123.js")
    expect(first.intercepted).toBe(true)
    expect(await first.response?.text()).toBe("console.log('bundle')")
    expect(networkCalls).toBe(1)

    const second = await sw.dispatchFetch("/assets/app-abc123.js")
    expect(second.intercepted).toBe(true)
    expect(await second.response?.text()).toBe("console.log('bundle')")
    expect(networkCalls).toBe(1)
  })

  test("navigations are network-first and fall back to cached shell when offline", async () => {
    let online = true
    const sw = createSwHarness(async (req) => {
      if (!online) throw new TypeError("Failed to fetch")
      const url = typeof req === "string" ? req : req.url
      return new Response(`<html><body>Page ${new URL(url).pathname}</body></html>`, {
        status: 200,
        headers: { "Content-Type": "text/html" },
      })
    })

    const live = await sw.dispatchFetch("/inbox", { mode: "navigate" })
    expect(live.intercepted).toBe(true)
    expect(await live.response?.text()).toContain("Page /inbox")

    online = false
    const exactFallback = await sw.dispatchFetch("/inbox", { mode: "navigate" })
    expect(exactFallback.response?.status).toBe(200)
    expect(await exactFallback.response?.text()).toContain("Page /inbox")

    // Unvisited route falls back to cached "/" shell.
    const unvisitedFallback = await sw.dispatchFetch("/calendar", { mode: "navigate" })
    expect(unvisitedFallback.response?.status).toBe(200)
    expect(await unvisitedFallback.response?.text()).toContain("Page /inbox")
  })

  test("API GET /api/cards and /api/me use stale-while-revalidate and notify clients on update", async () => {
    let version = 1
    let online = true
    const sw = createSwHarness(async (req) => {
      if (!online) throw new TypeError("Failed to fetch")
      const path = new URL(typeof req === "string" ? req : req.url).pathname
      if (path === "/api/me") return Response.json({ id: "owner", name: "Alex Rivers", role: "owner" })
      return Response.json([{ id: "c1", title: `Card v${version}` }])
    })

    const r1 = await sw.dispatchFetch("/api/cards")
    expect(r1.intercepted).toBe(true)
    expect(r1.response?.headers.get("X-Confucius-SW-Cache")).toBeNull()
    expect(await r1.response?.json()).toEqual([{ id: "c1", title: "Card v1" }])

    // Second request serves cached v1 immediately and revalidates v2 in background.
    version = 2
    const r2 = await sw.dispatchFetch("/api/cards")
    expect(r2.response?.headers.get("X-Confucius-SW-Cache")).toBe("hit")
    expect(await r2.response?.json()).toEqual([{ id: "c1", title: "Card v1" }])
    expect(sw.clientMessages.some((m) => (m as { type?: string }).type === "SW_DATA_UPDATED")).toBe(true)

    // Offline request serves v2 from cache and notifies offline status.
    online = false
    const r3 = await sw.dispatchFetch("/api/cards")
    expect(r3.response?.headers.get("X-Confucius-SW-Cache")).toBe("hit")
    expect(await r3.response?.json()).toEqual([{ id: "c1", title: "Card v2" }])
    expect(
      sw.clientMessages.some(
        (m) => (m as { type?: string; online?: boolean }).type === "SW_NETWORK_STATUS" && (m as { online?: boolean }).online === false,
      ),
    ).toBe(true)
  })

  test("401 on /api/me evicts cached /api/me instead of caching unauthorized response", async () => {
    let authed = true
    const sw = createSwHarness(async () => {
      if (!authed) return Response.json({ error: "Missing API key" }, { status: 401 })
      return Response.json({ id: "owner", name: "Alex Rivers", role: "owner" })
    })

    await sw.dispatchFetch("/api/me")
    expect(sw.cacheMap.get("confucius-data-v1")?.size).toBe(1)

    authed = false
    await sw.dispatchFetch("/api/me")
    expect(sw.cacheMap.get("confucius-data-v1")?.size).toBe(0)
  })

  test("activate cleans up old versioned caches and CLEAR_CACHES deletes all confucius caches", async () => {
    const sw = createSwHarness(async () => new Response("ok"))
    sw.cacheMap.set("confucius-shell-v0", new Map())
    sw.cacheMap.set("confucius-data-v0", new Map())
    sw.cacheMap.set("confucius-shell-v1", new Map())
    sw.cacheMap.set("confucius-data-v1", new Map())

    await sw.dispatchLifecycle("activate")
    expect(sw.claimCalled).toBe(true)
    expect(sw.cacheMap.has("confucius-shell-v0")).toBe(false)
    expect(sw.cacheMap.has("confucius-data-v0")).toBe(false)
    expect(sw.cacheMap.has("confucius-shell-v1")).toBe(true)
    expect(sw.cacheMap.has("confucius-data-v1")).toBe(true)

    await sw.dispatchLifecycle("message", { data: { type: "CLEAR_CACHES" } })
    expect(sw.cacheMap.has("confucius-shell-v1")).toBe(false)
    expect(sw.cacheMap.has("confucius-data-v1")).toBe(false)
  })

  test("push handlers remain registered", () => {
    const sw = createSwHarness(async () => new Response("ok"))
    expect((sw.listeners.get("push") ?? []).length).toBe(1)
    expect((sw.listeners.get("notificationclick") ?? []).length).toBe(1)
    expect((sw.listeners.get("pushsubscriptionchange") ?? []).length).toBe(1)
  })
})
