// Client-side PWA helpers: service worker registration, install prompt
// capture, and Web Push browser capability checks & shared subscription flow.
// Every browser API access is guarded so importing or calling during SSR is a
// safe no-op.

import * as React from "react"
import { toast } from "./toast"

export type PushUiState =
  | "loading"
  | "owner-only"
  | "unsupported"
  | "insecure"
  | "ios-not-installed"
  | "denied"
  | "disabled"
  | "enabled"

export type PushBusyAction = "enable" | "disable" | "test" | "install" | null

export interface PushEnableResult {
  ok: boolean
  reason?: "denied" | "dismissed" | "error"
  message?: string
  subscriptionCount?: number
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export const PUSH_PROMPT_DISMISSED_KEY = "confucius:push-prompt-dismissed:v1"

export interface PushEnvironmentInput {
  isOwner: boolean
  isSecureContext: boolean
  isIos: boolean
  isStandalone: boolean
  isSupported: boolean
  permission: NotificationPermission | "unsupported"
  hasSyncedSubscription: boolean
}

export function resolvePushUiState(input: PushEnvironmentInput): Exclude<PushUiState, "loading"> {
  if (!input.isOwner) return "owner-only"
  if (!input.isSecureContext) return "insecure"
  if (input.isIos && !input.isStandalone) return "ios-not-installed"
  if (!input.isSupported) return "unsupported"
  if (input.permission === "denied") return "denied"
  if (input.hasSyncedSubscription) return "enabled"
  return "disabled"
}

export type PushBannerVariant = "hidden" | "enable" | "ios-install"

export interface PushBannerEligibilityInput {
  isOwner: boolean
  isExcludedRoute: boolean
  dismissed: boolean
  pushState: PushUiState
}

export function getPushBannerVariant(input: PushBannerEligibilityInput): PushBannerVariant {
  if (!input.isOwner) return "hidden"
  if (input.isExcludedRoute) return "hidden"
  if (input.dismissed) return "hidden"
  if (input.pushState === "disabled") return "enable"
  if (input.pushState === "ios-not-installed") return "ios-install"
  return "hidden"
}

export type WizardPushMode =
  | "loading"
  | "ready"
  | "ios-install"
  | "unsupported"
  | "insecure"
  | "denied"
  | "enabled"

export interface WizardPushPresentation {
  mode: WizardPushMode
  canEnable: boolean
  canOfferInstall: boolean
  canProceed: boolean
}

export function getWizardPushPresentation(
  state: PushUiState,
  canInstall: boolean,
): WizardPushPresentation {
  switch (state) {
    case "loading":
      return { mode: "loading", canEnable: false, canOfferInstall: false, canProceed: true }
    case "disabled":
      return { mode: "ready", canEnable: true, canOfferInstall: canInstall, canProceed: true }
    case "ios-not-installed":
      return { mode: "ios-install", canEnable: false, canOfferInstall: false, canProceed: true }
    case "insecure":
      return { mode: "insecure", canEnable: false, canOfferInstall: false, canProceed: true }
    case "denied":
      return { mode: "denied", canEnable: false, canOfferInstall: false, canProceed: true }
    case "enabled":
      return { mode: "enabled", canEnable: false, canOfferInstall: false, canProceed: true }
    case "unsupported":
    case "owner-only":
      return { mode: "unsupported", canEnable: false, canOfferInstall: false, canProceed: true }
  }
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

const dismissListeners = new Set<() => void>()

export function isPushPromptDismissed(storage?: StorageLike | null): boolean {
  const s = storage === undefined ? getDefaultStorage() : storage
  if (!s) return false
  try {
    return s.getItem(PUSH_PROMPT_DISMISSED_KEY) === "1"
  } catch {
    return false
  }
}

export function dismissPushPrompt(storage?: StorageLike | null): boolean {
  const s = storage === undefined ? getDefaultStorage() : storage
  let persisted = false
  if (s) {
    try {
      s.setItem(PUSH_PROMPT_DISMISSED_KEY, "1")
      persisted = true
    } catch {
      persisted = false
    }
  }
  if (storage === undefined) {
    for (const fn of dismissListeners) fn()
  }
  return persisted
}

export function subscribePushPromptDismiss(fn: () => void): () => void {
  dismissListeners.add(fn)
  return () => dismissListeners.delete(fn)
}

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
  resetPushStore()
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

interface PushConfigResponse {
  publicKey: string
  subscriptionCount: number
}

interface PushStoreSnapshot {
  sessionKey: string | null
  state: PushUiState
  publicKey: string | null
  deviceCount: number | null
}

const SERVER_PUSH_SNAPSHOT: PushStoreSnapshot = {
  sessionKey: null,
  state: "loading",
  publicKey: null,
  deviceCount: null,
}

let pushSnapshot: PushStoreSnapshot = SERVER_PUSH_SNAPSHOT
let pushActionSeq = 0
const pushStoreListeners = new Set<() => void>()

function emitPushStore(): void {
  for (const fn of pushStoreListeners) fn()
}

function updatePushStore(
  sessionKey: string | null,
  patch: Partial<Omit<PushStoreSnapshot, "sessionKey">>,
): void {
  const base = pushSnapshot.sessionKey === sessionKey ? pushSnapshot : { ...SERVER_PUSH_SNAPSHOT, sessionKey }
  pushSnapshot = { ...base, ...patch, sessionKey }
  emitPushStore()
}

export function resetPushStore(): void {
  pushActionSeq += 1
  pushSnapshot = SERVER_PUSH_SNAPSHOT
  emitPushStore()
}

function subscribePushStore(fn: () => void): () => void {
  pushStoreListeners.add(fn)
  return () => pushStoreListeners.delete(fn)
}

async function pushApiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  })
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  if (!res.ok) throw new Error(body?.error ?? "Request failed")
  return body as T
}

export interface UsePushNotificationsOptions {
  enabled: boolean
  isOwner: boolean
  sessionKey?: string | null
  refreshOnMount?: boolean
  toasts?: boolean
}

export interface PushFeedback {
  tone: "info" | "error"
  message: string
}

/** Shared Web Push state and actions used by Settings, onboarding wizard, and
 * the one-time in-app prompt banner. Never calls Notification.requestPermission
 * on mount or render; permission is requested only inside enable() on explicit
 * user interaction. */
export function usePushNotifications(opts: UsePushNotificationsOptions) {
  const { enabled, isOwner, sessionKey = null, refreshOnMount = false, toasts = true } = opts
  const { canInstall, isStandalone, promptInstall } = useInstallPrompt()
  const snapshot = React.useSyncExternalStore(
    subscribePushStore,
    () => pushSnapshot,
    () => SERVER_PUSH_SNAPSHOT,
  )
  const [busy, setBusy] = React.useState<PushBusyAction>(null)
  const [feedback, setFeedback] = React.useState<PushFeedback | null>(null)

  const sessionMatches = snapshot.sessionKey === sessionKey
  const state: PushUiState = sessionMatches ? snapshot.state : "loading"
  const publicKey = sessionMatches ? snapshot.publicKey : null
  const deviceCount = sessionMatches ? snapshot.deviceCount : null

  const refreshConfig = React.useCallback(async (): Promise<PushConfigResponse> => {
    const cfg = await pushApiJson<PushConfigResponse>("/api/push/config")
    updatePushStore(sessionKey, {
      publicKey: cfg.publicKey,
      deviceCount: cfg.subscriptionCount,
    })
    return cfg
  }, [sessionKey])

  React.useEffect(() => {
    if (!enabled) return
    if (!isOwner) {
      pushActionSeq += 1
      updatePushStore(sessionKey, {
        state: "owner-only",
        publicKey: null,
        deviceCount: null,
      })
      return
    }
    if (!refreshOnMount && pushSnapshot.sessionKey === sessionKey && pushSnapshot.state !== "loading") {
      return
    }
    let active = true
    const seq = ++pushActionSeq
    const isCurrent = () => active && seq === pushActionSeq

    void (async () => {
      let cfg: PushConfigResponse | null = null
      try {
        cfg = await pushApiJson<PushConfigResponse>("/api/push/config")
        if (isCurrent()) {
          updatePushStore(sessionKey, {
            publicKey: cfg.publicKey,
            deviceCount: cfg.subscriptionCount,
          })
        }
      } catch {
        // Non-fatal; actions will surface any auth/server error.
      }
      if (!isCurrent() || typeof window === "undefined") return

      const secure = window.isSecureContext
      const ios = isIosBrowser()
      const standalone = isStandaloneDisplay()
      const supported = isPushSupported()
      const permission: NotificationPermission | "unsupported" =
        supported && typeof Notification !== "undefined" ? Notification.permission : "unsupported"

      const earlyState = resolvePushUiState({
        isOwner: true,
        isSecureContext: secure,
        isIos: ios,
        isStandalone: standalone,
        isSupported: supported,
        permission,
        hasSyncedSubscription: false,
      })
      if (earlyState !== "disabled") {
        updatePushStore(sessionKey, { state: earlyState })
        return
      }

      try {
        const reg = await navigator.serviceWorker.getRegistration("/")
        const sub = await reg?.pushManager.getSubscription()
        if (!isCurrent()) return
        if (!sub || !cfg?.publicKey) {
          updatePushStore(sessionKey, { state: "disabled" })
          return
        }
        const expectedKey = urlBase64ToUint8Array(cfg.publicKey)
        if (!sameByteArray(sub.options?.applicationServerKey, expectedKey)) {
          if (sub.endpoint) {
            const delRes = await pushApiJson<{ subscriptionCount: number }>("/api/push/subscriptions", {
              method: "DELETE",
              body: JSON.stringify({ endpoint: sub.endpoint }),
            }).catch(() => null)
            if (isCurrent() && delRes) {
              updatePushStore(sessionKey, { deviceCount: delRes.subscriptionCount })
            }
          }
          await sub.unsubscribe().catch(() => {})
          if (isCurrent()) updatePushStore(sessionKey, { state: "disabled" })
          return
        }
        const json = sub.toJSON()
        if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
          await sub.unsubscribe().catch(() => {})
          if (isCurrent()) updatePushStore(sessionKey, { state: "disabled" })
          return
        }
        const res = await pushApiJson<{ subscriptionCount: number }>("/api/push/subscriptions", {
          method: "POST",
          body: JSON.stringify({
            subscription: {
              endpoint: json.endpoint,
              keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
            },
          }),
        })
        if (isCurrent()) {
          updatePushStore(sessionKey, {
            deviceCount: res.subscriptionCount,
            state: "enabled",
          })
        }
      } catch {
        if (isCurrent()) updatePushStore(sessionKey, { state: "disabled" })
      }
    })()

    return () => {
      active = false
    }
  }, [enabled, isOwner, sessionKey, refreshOnMount])

  const enable = React.useCallback(async (): Promise<PushEnableResult> => {
    setBusy("enable")
    setFeedback(null)
    pushActionSeq += 1
    let newlyCreatedSub: PushSubscription | null = null
    try {
      if (!isPushSupported()) {
        const message = "This browser does not support web push notifications."
        setFeedback({ tone: "error", message })
        if (toasts) toast.error(message)
        return { ok: false, reason: "error", message }
      }
      const perm = await Notification.requestPermission()
      if (perm === "denied") {
        updatePushStore(sessionKey, { state: "denied" })
        if (toasts) toast.error("Notifications are blocked in your browser settings")
        return { ok: false, reason: "denied", message: "Notifications are blocked in your browser settings." }
      }
      if (perm !== "granted") {
        const message = "Notification permission was not granted."
        setFeedback({ tone: "info", message })
        if (toasts) toast("Notification permission not granted")
        return { ok: false, reason: "dismissed", message }
      }
      const key = publicKey ?? (await refreshConfig()).publicKey
      const appServerKey = urlBase64ToUint8Array(key)
      const reg = await getPushRegistration()
      let sub = await reg.pushManager.getSubscription()
      if (sub && !sameByteArray(sub.options?.applicationServerKey, appServerKey)) {
        if (sub.endpoint) {
          await pushApiJson("/api/push/subscriptions", {
            method: "DELETE",
            body: JSON.stringify({ endpoint: sub.endpoint }),
          }).catch(() => {})
        }
        await sub.unsubscribe()
        sub = null
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey,
        })
        newlyCreatedSub = sub
      }
      const json = sub.toJSON()
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error("Browser returned an incomplete push subscription")
      }
      const res = await pushApiJson<{ subscriptionCount: number }>("/api/push/subscriptions", {
        method: "POST",
        body: JSON.stringify({
          subscription: {
            endpoint: json.endpoint,
            keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
          },
        }),
      })
      newlyCreatedSub = null
      updatePushStore(sessionKey, {
        deviceCount: res.subscriptionCount,
        state: "enabled",
      })
      if (toasts) toast.success("Notifications enabled on this device")
      return { ok: true, subscriptionCount: res.subscriptionCount }
    } catch (e) {
      if (newlyCreatedSub) {
        await newlyCreatedSub.unsubscribe().catch(() => {})
      }
      const message = e instanceof Error ? e.message : "Could not enable notifications"
      setFeedback({ tone: "error", message })
      if (toasts) toast.error(message)
      return { ok: false, reason: "error", message }
    } finally {
      setBusy(null)
    }
  }, [publicKey, refreshConfig, sessionKey, toasts])

  const disable = React.useCallback(async (): Promise<void> => {
    setBusy("disable")
    setFeedback(null)
    pushActionSeq += 1
    try {
      const reg = await navigator.serviceWorker.getRegistration("/")
      const sub = await reg?.pushManager.getSubscription()
      const endpoint = sub?.endpoint
      if (endpoint) {
        const res = await pushApiJson<{ subscriptionCount: number }>("/api/push/subscriptions", {
          method: "DELETE",
          body: JSON.stringify({ endpoint }),
        })
        updatePushStore(sessionKey, { deviceCount: res.subscriptionCount })
      }
      if (sub) await sub.unsubscribe()
      if (!endpoint) {
        await refreshConfig().catch(() => {})
      }
      dismissPushPrompt()
      updatePushStore(sessionKey, { state: "disabled" })
      if (toasts) toast("Notifications disabled on this device")
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not disable notifications"
      setFeedback({ tone: "error", message })
      if (toasts) toast.error(message)
    } finally {
      setBusy(null)
    }
  }, [refreshConfig, sessionKey, toasts])

  const sendTest = React.useCallback(async (): Promise<void> => {
    setBusy("test")
    try {
      const r = await pushApiJson<{ sent: number; failed: number; pruned: number }>("/api/push/test", {
        method: "POST",
      })
      if (r.pruned > 0) await refreshConfig().catch(() => {})
      const parts = [`${r.sent} sent`]
      if (r.failed > 0) parts.push(`${r.failed} failed`)
      if (r.pruned > 0) parts.push(`${r.pruned} pruned`)
      if (toasts) {
        if (r.sent > 0) toast.success(`Test notification: ${parts.join(", ")}`)
        else toast.error(`Test notification: ${parts.join(", ")}`)
      }
    } catch (e) {
      if (toasts) toast.error(e instanceof Error ? e.message : "Test notification failed")
    } finally {
      setBusy(null)
    }
  }, [refreshConfig, toasts])

  const installApp = React.useCallback(async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    setBusy("install")
    try {
      const outcome = await promptInstall()
      if (outcome === "accepted" && toasts) toast.success("App installed")
      return outcome
    } finally {
      setBusy(null)
    }
  }, [promptInstall, toasts])

  return {
    state,
    deviceCount,
    busy,
    feedback,
    canInstall,
    isStandalone,
    enable,
    disable,
    sendTest,
    installApp,
  }
}
