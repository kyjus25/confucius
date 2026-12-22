import { afterEach, describe, expect, test } from "bun:test"
import { cleanupLocalPushSubscription } from "./pwa"

const origWindow = globalThis.window
const origNavigator = globalThis.navigator
const origFetch = globalThis.fetch

function restoreGlobals() {
  if (origWindow === undefined) {
    delete (globalThis as Record<string, unknown>).window
  } else {
    Object.defineProperty(globalThis, "window", { value: origWindow, configurable: true, writable: true })
  }
  if (origNavigator === undefined) {
    delete (globalThis as Record<string, unknown>).navigator
  } else {
    Object.defineProperty(globalThis, "navigator", { value: origNavigator, configurable: true, writable: true })
  }
  globalThis.fetch = origFetch
}

afterEach(() => {
  restoreGlobals()
})

function setupBrowserEnv(opts: {
  getRegistration: () => Promise<unknown>
  clearAppBadge?: () => Promise<void>
}) {
  Object.defineProperty(globalThis, "window", { value: {}, configurable: true, writable: true })
  Object.defineProperty(globalThis, "navigator", {
    value: {
      serviceWorker: { getRegistration: opts.getRegistration },
      clearAppBadge: opts.clearAppBadge ?? (async () => {}),
    },
    configurable: true,
    writable: true,
  })
}

describe("cleanupLocalPushSubscription", () => {
  test("aborts a hanging DELETE fetch at deleteTimeoutMs and still runs unsubscribe inside budget", async () => {
    let badgeCleared = false
    let fetchAborted = false
    let unsubscribed = false

    setupBrowserEnv({
      clearAppBadge: async () => {
        badgeCleared = true
      },
      getRegistration: async () => ({
        pushManager: {
          getSubscription: async () => ({
            endpoint: "https://push.example/hanging-delete",
            unsubscribe: async () => {
              unsubscribed = true
              return true
            },
          }),
        },
      }),
    })

    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal
        expect(signal).toBeDefined()
        signal?.addEventListener("abort", () => {
          fetchAborted = true
          reject(new DOMException("Aborted", "AbortError"))
        })
      })
    }) as typeof fetch

    await cleanupLocalPushSubscription({ deleteServer: true, deleteTimeoutMs: 25, timeoutMs: 200 })

    expect(badgeCleared).toBe(true)
    expect(fetchAborted).toBe(true)
    expect(unsubscribed).toBe(true)
  })

  test("never calls unsubscribe after overall timeout elapses", async () => {
    let unsubscribed = false
    let resolveReg!: (value: unknown) => void

    setupBrowserEnv({
      getRegistration: () =>
        new Promise((resolve) => {
          resolveReg = resolve
        }),
    })

    await cleanupLocalPushSubscription({ deleteServer: true, deleteTimeoutMs: 20, timeoutMs: 30 })

    // Now resolve the orphaned registration well after cleanupLocalPushSubscription returned.
    resolveReg({
      pushManager: {
        getSubscription: async () => ({
          endpoint: "https://push.example/late",
          unsubscribe: async () => {
            unsubscribed = true
            return true
          },
        }),
      },
    })
    await new Promise((r) => setTimeout(r, 25))
    expect(unsubscribed).toBe(false)
  })

  test("never calls unsubscribe if a non-abortable fetch settles after timeout", async () => {
    let unsubscribed = false
    let fetchAborted = false
    let resolveFetch!: (value: Response) => void

    setupBrowserEnv({
      getRegistration: async () => ({
        pushManager: {
          getSubscription: async () => ({
            endpoint: "https://push.example/late-fetch",
            unsubscribe: async () => {
              unsubscribed = true
              return true
            },
          }),
        },
      }),
    })

    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
      init?.signal?.addEventListener("abort", () => {
        fetchAborted = true
      })
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve
      })
    }) as typeof fetch

    await cleanupLocalPushSubscription({ deleteServer: true, deleteTimeoutMs: 20, timeoutMs: 35 })
    expect(fetchAborted).toBe(true)

    // Even if the underlying promise later resolves, unsubscribe must be skipped.
    resolveFetch(new Response(null, { status: 200 }))
    await new Promise((r) => setTimeout(r, 25))
    expect(unsubscribed).toBe(false)
  })
})
