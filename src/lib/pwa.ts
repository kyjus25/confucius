// Client-side PWA helpers: service worker registration, install prompt
// capture, and Web Push browser capability checks. Every browser API access
// is guarded so importing or calling during SSR is a safe no-op.

import * as React from "react"

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>
}

let deferredPrompt: BeforeInstallPromptEvent | null = null
let captureInitialized = false
const listeners = new Set<() => void>()

function emit() {
  for (const fn of listeners) fn()
}

export function initInstallPromptCapture(): void {
  if (typeof window === "undefined" || captureInitialized) return
  captureInitialized = true
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault()
    deferredPrompt = event as BeforeInstallPromptEvent
    emit()
  })
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null
    emit()
  })
}

// Capture early beforeinstallprompt events before React effects mount.
if (typeof window !== "undefined") {
  initInstallPromptCapture()
}

type BadgeNavigator = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>
  clearAppBadge?: () => Promise<void>
}

export function syncAppBadge(count: number): void {
  if (typeof window === "undefined" || typeof navigator === "undefined") return
  const nav = navigator as BadgeNavigator
  if (count > 0) {
    if (typeof nav.setAppBadge === "function") {
      void nav.setAppBadge(count).catch(() => {})
    }
  } else if (typeof nav.clearAppBadge === "function") {
    void nav.clearAppBadge().catch(() => {})
  }
}

export function clearAppBadge(): void {
  syncAppBadge(0)
}

/** Best-effort cleanup of local push subscription (and optionally server row)
 * plus app badge. Never throws or blocks logout/wipe. */
export async function cleanupLocalPushSubscription(opts?: {
  deleteServer?: boolean
  timeoutMs?: number
  deleteTimeoutMs?: number
}): Promise<void> {
  clearAppBadge()
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return
  const totalBudgetMs = opts?.timeoutMs ?? 2000
  const deleteBudgetMs = Math.min(opts?.deleteTimeoutMs ?? 1500, totalBudgetMs)
  let timedOut = false
  let deleteController: AbortController | null = null
  let totalTimer: ReturnType<typeof setTimeout> | undefined

  const run = async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration("/")
      if (timedOut) return
      const sub = await reg?.pushManager?.getSubscription()
      if (!sub || timedOut) return
      if (opts?.deleteServer && sub.endpoint) {
        const controller = new AbortController()
        deleteController = controller
        let deleteTimer: ReturnType<typeof setTimeout> | undefined
        try {
          deleteTimer = setTimeout(() => controller.abort(), deleteBudgetMs)
          await fetch("/api/push/subscriptions", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: sub.endpoint }),
            signal: controller.signal,
          }).catch(() => undefined)
        } finally {
          if (deleteTimer !== undefined) clearTimeout(deleteTimer)
          if (deleteController === controller) deleteController = null
        }
      }
      if (timedOut) return
      await sub.unsubscribe().catch(() => undefined)
    } catch {
      // Best-effort only.
    }
  }

  try {
    await Promise.race([
      run(),
      new Promise<void>((resolve) => {
        totalTimer = setTimeout(() => {
          timedOut = true
          deleteController?.abort()
          resolve()
        }, totalBudgetMs)
      }),
    ])
  } finally {
    if (totalTimer !== undefined) clearTimeout(totalTimer)
  }
}

export function registerServiceWorker(): void {
  if (typeof window === "undefined") return
  if (!window.isSecureContext || !("serviceWorker" in navigator)) return
  void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
    // Registration failures (e.g. strict privacy modes) must not break the app.
  })
}

export function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return false
  const iosStandalone = Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
  const mqStandalone = typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches
  return iosStandalone || mqStandalone
}

export function isIosBrowser(): boolean {
  if (typeof window === "undefined") return false
  const ua = window.navigator.userAgent || ""
  if (/iPhone|iPad|iPod/i.test(ua)) return true
  // iPadOS 13+ reports Macintosh in UA with multi-touch support.
  return /Macintosh/i.test(ua) && (window.navigator.maxTouchPoints ?? 0) > 1
}

export function isPushSupported(): boolean {
  if (typeof window === "undefined") return false
  return (
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  )
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/")
  const raw = window.atob(base64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export function sameByteArray(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.byteLength) return false
  const view = new Uint8Array(a)
  for (let i = 0; i < view.length; i++) if (view[i] !== b[i]) return false
  return true
}

export async function getPushRegistration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js", { scope: "/" })
  return navigator.serviceWorker.ready
}

export function useInstallPrompt() {
  const promptEvent = React.useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => deferredPrompt,
    () => null,
  )
  const [standalone, setStandalone] = React.useState(false)
  React.useEffect(() => {
    setStandalone(isStandaloneDisplay())
  }, [])

  const promptInstall = React.useCallback(async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    if (!deferredPrompt) return "unavailable"
    const ev = deferredPrompt
    deferredPrompt = null
    emit()
    await ev.prompt()
    const choice = await ev.userChoice
    return choice.outcome
  }, [])

  return {
    canInstall: !standalone && promptEvent !== null,
    isStandalone: standalone,
    promptInstall,
  }
}
