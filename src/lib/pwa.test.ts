import { afterEach, describe, expect, test } from "bun:test"
import {
  cleanupLocalPushSubscription,
  dismissPushPrompt,
  getInstallOutcomeFeedback,
  getPushBannerPresentation,
  getPushBannerVariant,
  getWizardPushPresentation,
  IOS_INSTALL_INSTRUCTION,
  isPushPromptDismissed,
  PUSH_PROMPT_DISMISSED_KEY,
  resolveInstallGuidance,
  resolvePushUiState,
  subscribePushPromptDismiss,
  type InstallGuidance,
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

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  iphoneFirefox:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/131.0 Mobile/15E148 Safari/605.1.15",
  ipadSafari:
    "Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  ipadDesktopUa:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  macChrome:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  windowsChrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.39 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0",
  windowsFirefox: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  macFirefox: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:133.0) Gecko/20100101 Firefox/133.0",
  unknown: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) CustomBrowser/1.0",
}

function guidance(userAgent: string, patch: Partial<Parameters<typeof resolveInstallGuidance>[0]> = {}): InstallGuidance {
  return resolveInstallGuidance({
    userAgent,
    maxTouchPoints: 0,
    isStandalone: false,
    hasInstallPrompt: false,
    isSecureContext: true,
    ...patch,
  })
}

describe("resolveInstallGuidance platform matrix", () => {
  test("iOS and iPadOS browsers get Share then Add to Home Screen", () => {
    for (const ua of [UA.iphoneSafari, UA.iphoneChrome, UA.iphoneFirefox, UA.ipadSafari]) {
      const g = guidance(ua)
      expect(g.variant).toBe("ios-share")
      expect(g.instruction).toBe(IOS_INSTALL_INSTRUCTION)
      expect(g.canPrompt).toBe(false)
      expect(g.hasInstructions).toBe(true)
    }
    // iPadOS desktop UA is only iOS when it reports multi-touch.
    expect(guidance(UA.ipadDesktopUa, { maxTouchPoints: 5 }).variant).toBe("ios-share")
    expect(guidance(UA.ipadDesktopUa, { maxTouchPoints: 0 }).variant).toBe("desktop-safari")
  })

  test("desktop Safari gets Add to Dock, never Add to Home Screen", () => {
    const g = guidance(UA.macSafari)
    expect(g.variant).toBe("desktop-safari")
    expect(g.instruction).toContain("Add to Dock")
    expect(g.instruction).not.toContain("Home Screen")
  })

  test("Firefox Android gets menu install, Firefox desktop is honest about no install", () => {
    const android = guidance(UA.androidFirefox)
    expect(android.variant).toBe("firefox-android")
    expect(android.instruction).toContain("browser menu")
    for (const ua of [UA.windowsFirefox, UA.macFirefox]) {
      const g = guidance(ua)
      expect(g.variant).toBe("firefox-desktop")
      expect(g.instruction).toContain("does not install web apps")
    }
  })

  test("Chromium without a captured prompt gets browser menu guidance", () => {
    for (const ua of [UA.macChrome, UA.windowsChrome, UA.windowsEdge, UA.androidChrome]) {
      const g = guidance(ua)
      expect(g.variant).toBe("chromium-menu")
      expect(g.instruction).toContain("browser menu")
      expect(g.canPrompt).toBe(false)
    }
  })

  test("unknown browsers get generic menu guidance instead of a dead end", () => {
    const g = guidance(UA.unknown)
    expect(g.variant).toBe("generic-menu")
    expect(g.hasInstructions).toBe(true)
    expect(g.instruction).toBeTruthy()
  })

  test("precedence: standalone beats prompt and instructions, prompt beats instructions, insecure hides", () => {
    const installed = guidance(UA.iphoneSafari, { isStandalone: true, hasInstallPrompt: true })
    expect(installed.variant).toBe("installed")
    expect(installed.canPrompt).toBe(false)
    expect(installed.hasInstructions).toBe(false)

    const prompt = guidance(UA.windowsChrome, { hasInstallPrompt: true })
    expect(prompt.variant).toBe("prompt")
    expect(prompt.canPrompt).toBe(true)
    expect(prompt.hasInstructions).toBe(false)

    const insecure = guidance(UA.iphoneSafari, { isSecureContext: false, hasInstallPrompt: true })
    expect(insecure.variant).toBe("insecure-hidden")
    expect(insecure.instruction).toBeNull()
  })

  test("no instruction copy uses em dashes", () => {
    for (const ua of Object.values(UA)) {
      expect(guidance(ua).instruction ?? "").not.toContain("—")
    }
  })
})

describe("getInstallOutcomeFeedback", () => {
  test("accepted, dismissed, and unavailable all produce feedback", () => {
    expect(getInstallOutcomeFeedback("accepted")).toEqual({ tone: "success", message: "App installed" })

    const dismissed = getInstallOutcomeFeedback("dismissed", IOS_INSTALL_INSTRUCTION)
    expect(dismissed.tone).toBe("info")
    expect(dismissed.message).toContain("Install dismissed")
    expect(dismissed.message).toContain("Add to Home Screen")

    const unavailable = getInstallOutcomeFeedback("unavailable", "Use File or Share in Safari, then choose Add to Dock.")
    expect(unavailable.tone).toBe("info")
    expect(unavailable.message).toContain("unavailable")
    expect(unavailable.message).toContain("Add to Dock")

    expect(getInstallOutcomeFeedback("dismissed").message).toContain("Settings")
    expect(getInstallOutcomeFeedback("unavailable", null).message).toContain("Settings")
  })
})

describe("getPushBannerPresentation install row", () => {
  const base = { isOwner: true, isExcludedRoute: false, dismissed: false }

  test("enable variant carries prompt or instructions install row", () => {
    expect(
      getPushBannerPresentation({
        ...base,
        pushState: "disabled",
        installGuidance: guidance(UA.windowsChrome, { hasInstallPrompt: true }),
      }),
    ).toEqual({ variant: "enable", installRow: "prompt" })
    expect(
      getPushBannerPresentation({ ...base, pushState: "disabled", installGuidance: guidance(UA.macSafari) }),
    ).toEqual({ variant: "enable", installRow: "instructions" })
    expect(
      getPushBannerPresentation({
        ...base,
        pushState: "disabled",
        installGuidance: guidance(UA.macSafari, { isStandalone: true }),
      }),
    ).toEqual({ variant: "enable", installRow: "hidden" })
  })

  test("ios-install and hidden variants carry no separate install row", () => {
    expect(
      getPushBannerPresentation({
        ...base,
        pushState: "ios-not-installed",
        installGuidance: guidance(UA.iphoneSafari),
      }),
    ).toEqual({ variant: "ios-install", installRow: "hidden" })
    expect(
      getPushBannerPresentation({
        ...base,
        dismissed: true,
        pushState: "disabled",
        installGuidance: guidance(UA.macSafari),
      }),
    ).toEqual({ variant: "hidden", installRow: "hidden" })
  })
})

describe("getWizardPushPresentation", () => {
  test("maps every push state accurately and always keeps wizard completable", () => {
    const prompt = guidance(UA.windowsChrome, { hasInstallPrompt: true })
    const instructions = guidance(UA.macSafari)
    const installed = guidance(UA.macSafari, { isStandalone: true })
    const insecure = guidance(UA.macSafari, { isSecureContext: false })
    const cases: Array<[PushUiState, InstallGuidance, ReturnType<typeof getWizardPushPresentation>]> = [
      ["loading", prompt, { mode: "loading", canEnable: false, canOfferInstall: false, installRow: "hidden", canProceed: true }],
      ["disabled", instructions, { mode: "ready", canEnable: true, canOfferInstall: false, installRow: "instructions", canProceed: true }],
      ["disabled", prompt, { mode: "ready", canEnable: true, canOfferInstall: true, installRow: "prompt", canProceed: true }],
      ["disabled", installed, { mode: "ready", canEnable: true, canOfferInstall: false, installRow: "hidden", canProceed: true }],
      ["ios-not-installed", guidance(UA.iphoneChrome), { mode: "ios-install", canEnable: false, canOfferInstall: false, installRow: "hidden", canProceed: true }],
      ["insecure", insecure, { mode: "insecure", canEnable: false, canOfferInstall: false, installRow: "hidden", canProceed: true }],
      ["unsupported", guidance(UA.windowsFirefox), { mode: "unsupported", canEnable: false, canOfferInstall: false, installRow: "instructions", canProceed: true }],
      ["owner-only", instructions, { mode: "unsupported", canEnable: false, canOfferInstall: false, installRow: "instructions", canProceed: true }],
      ["denied", instructions, { mode: "denied", canEnable: false, canOfferInstall: false, installRow: "instructions", canProceed: true }],
      ["enabled", prompt, { mode: "enabled", canEnable: false, canOfferInstall: true, installRow: "prompt", canProceed: true }],
      ["enabled", installed, { mode: "enabled", canEnable: false, canOfferInstall: false, installRow: "hidden", canProceed: true }],
    ]

    for (const [state, installGuidance, expected] of cases) {
      const actual = getWizardPushPresentation(state, installGuidance)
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
