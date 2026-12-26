import { afterEach, describe, expect, test } from "bun:test"
import {
  cleanupLocalPushSubscription,
  dismissPushPrompt,
  getPushBannerVariant,
  getWizardPushPresentation,
  isPushPromptDismissed,
  PUSH_PROMPT_DISMISSED_KEY,
  resolvePushUiState,
  subscribePushPromptDismiss,
  type PushUiState,
  type StorageLike,
} from "./pwa"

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

describe("resolvePushUiState", () => {
  const base = {
    isOwner: true,
    isSecureContext: true,
    isIos: false,
    isStandalone: false,
    isSupported: true,
    permission: "default" as NotificationPermission,
    hasSyncedSubscription: false,
  }

  test("prioritizes owner check, secure context, iOS standalone, support, permission, and subscription", () => {
    expect(resolvePushUiState({ ...base, isOwner: false })).toBe("owner-only")
    expect(resolvePushUiState({ ...base, isSecureContext: false })).toBe("insecure")
    expect(resolvePushUiState({ ...base, isIos: true, isStandalone: false })).toBe("ios-not-installed")
    expect(resolvePushUiState({ ...base, isIos: true, isStandalone: true })).toBe("disabled")
    expect(resolvePushUiState({ ...base, isSupported: false })).toBe("unsupported")
    expect(resolvePushUiState({ ...base, permission: "denied" })).toBe("denied")
    expect(resolvePushUiState({ ...base, permission: "granted", hasSyncedSubscription: false })).toBe("disabled")
    expect(resolvePushUiState({ ...base, permission: "granted", hasSyncedSubscription: true })).toBe("enabled")
  })

  test("returns ios-not-installed even when iOS Safari hides PushManager/Notification", () => {
    expect(
      resolvePushUiState({
        ...base,
        isIos: true,
        isStandalone: false,
        isSupported: false,
        permission: "unsupported",
      }),
    ).toBe("ios-not-installed")
  })
})

describe("getPushBannerVariant", () => {
  const states: PushUiState[] = [
    "loading",
    "owner-only",
    "unsupported",
    "insecure",
    "ios-not-installed",
    "denied",
    "disabled",
    "enabled",
  ]

  test("shows enable only for disabled and ios-install only for ios-not-installed", () => {
    const matrix = Object.fromEntries(
      states.map((pushState) => [
        pushState,
        getPushBannerVariant({
          isOwner: true,
          isExcludedRoute: false,
          dismissed: false,
          pushState,
        }),
      ]),
    )
    expect(matrix).toEqual({
      loading: "hidden",
      "owner-only": "hidden",
      unsupported: "hidden",
      insecure: "hidden",
      "ios-not-installed": "ios-install",
      denied: "hidden",
      disabled: "enable",
      enabled: "hidden",
    })
  })

  test("never shows when dismissed, non-owner, or on excluded routes (login/settings)", () => {
    for (const pushState of ["disabled", "ios-not-installed"] as const) {
      expect(
        getPushBannerVariant({ isOwner: true, isExcludedRoute: false, dismissed: true, pushState }),
      ).toBe("hidden")
      expect(
        getPushBannerVariant({ isOwner: false, isExcludedRoute: false, dismissed: false, pushState }),
      ).toBe("hidden")
      expect(
        getPushBannerVariant({ isOwner: true, isExcludedRoute: true, dismissed: false, pushState }),
      ).toBe("hidden")
    }
  })
})

describe("getWizardPushPresentation", () => {
  test("maps every push state accurately and always keeps wizard completable", () => {
    const cases: Array<[PushUiState, boolean, ReturnType<typeof getWizardPushPresentation>]> = [
      ["loading", false, { mode: "loading", canEnable: false, canOfferInstall: false, canProceed: true }],
      ["disabled", false, { mode: "ready", canEnable: true, canOfferInstall: false, canProceed: true }],
      ["disabled", true, { mode: "ready", canEnable: true, canOfferInstall: true, canProceed: true }],
      ["ios-not-installed", true, { mode: "ios-install", canEnable: false, canOfferInstall: false, canProceed: true }],
      ["insecure", true, { mode: "insecure", canEnable: false, canOfferInstall: false, canProceed: true }],
      ["unsupported", true, { mode: "unsupported", canEnable: false, canOfferInstall: false, canProceed: true }],
      ["owner-only", false, { mode: "unsupported", canEnable: false, canOfferInstall: false, canProceed: true }],
      ["denied", false, { mode: "denied", canEnable: false, canOfferInstall: false, canProceed: true }],
      ["enabled", true, { mode: "enabled", canEnable: false, canOfferInstall: false, canProceed: true }],
    ]

    for (const [state, canInstall, expected] of cases) {
      const actual = getWizardPushPresentation(state, canInstall)
      expect(actual).toEqual(expected)
      expect(actual.canProceed).toBe(true)
    }
  })
})

describe("push prompt dismiss persistence", () => {
  function memoryStorage(): StorageLike & { store: Map<string, string> } {
    const store = new Map<string, string>()
    return {
      store,
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v)
      },
    }
  }

  test("persists dismissal under versioned key", () => {
    expect(PUSH_PROMPT_DISMISSED_KEY).toMatch(/:v\d+$/)
    const storage = memoryStorage()
    expect(isPushPromptDismissed(storage)).toBe(false)

    expect(dismissPushPrompt(storage)).toBe(true)
    expect(storage.store.get(PUSH_PROMPT_DISMISSED_KEY)).toBe("1")
    expect(isPushPromptDismissed(storage)).toBe(true)
  })

  test("treats non-'1' values as not dismissed", () => {
    const storage = memoryStorage()
    storage.store.set(PUSH_PROMPT_DISMISSED_KEY, "0")
    expect(isPushPromptDismissed(storage)).toBe(false)
  })

  test("handles missing or throwing storage gracefully", () => {
    expect(isPushPromptDismissed(null)).toBe(false)
    expect(dismissPushPrompt(null)).toBe(false)

    const broken: StorageLike = {
      getItem: () => {
        throw new Error("SecurityError")
      },
      setItem: () => {
        throw new Error("QuotaExceededError")
      },
    }
    expect(isPushPromptDismissed(broken)).toBe(false)
    expect(dismissPushPrompt(broken)).toBe(false)
  })

  test("uses window.localStorage and notifies listeners when called without explicit storage", () => {
    const storage = memoryStorage()
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: storage },
      configurable: true,
      writable: true,
    })

    let notified = 0
    const unsub = subscribePushPromptDismiss(() => {
      notified += 1
    })
    try {
      expect(isPushPromptDismissed()).toBe(false)
      expect(dismissPushPrompt()).toBe(true)
      expect(isPushPromptDismissed()).toBe(true)
      expect(notified).toBe(1)
    } finally {
      unsub()
    }
  })
})
