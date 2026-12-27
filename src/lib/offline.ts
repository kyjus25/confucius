// Reactive client offline state, SW cache coordination, and auto-sync hook.
// Safe to import during SSR: all browser globals are guarded.

import * as React from "react"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import type { Card } from "./types"
import type { Me } from "./session"
import { toast } from "./toast"
import {
  cancelItem,
  clearOfflineStorage,
  discardConflict,
  enqueueItem,
  loadCardsSnapshot,
  loadMeSnapshot,
  loadQueue,
  replayOfflineQueue,
  saveCardsSnapshot,
  saveMeSnapshot,
  saveQueue,
  type EnqueueInput,
  type OfflineQueueItem,
} from "./offline-queue"

export interface OfflineSnapshot {
  isOffline: boolean
  queue: OfflineQueueItem[]
  syncing: boolean
  queueDialogOpen: boolean
}

const SERVER_SNAPSHOT: OfflineSnapshot = {
  isOffline: false,
  queue: [],
  syncing: false,
  queueDialogOpen: false,
}

let browserOffline = false
let networkFailed = false
let queueState: OfflineQueueItem[] = []
let syncingState = false
let queueDialogOpenState = false
let initialized = false
let syncInFlight: Promise<void> | null = null

let cachedSnapshot: OfflineSnapshot = SERVER_SNAPSHOT
const listeners = new Set<() => void>()
const swDataListeners = new Set<(msg: { path: string; search: string; data: unknown }) => void>()
const reconnectListeners = new Set<() => void>()

function recomputeSnapshot() {
  cachedSnapshot = {
    isOffline: browserOffline || networkFailed,
    queue: queueState,
    syncing: syncingState,
    queueDialogOpen: queueDialogOpenState,
  }
  for (const fn of listeners) fn()
}

function setQueueState(next: OfflineQueueItem[]) {
  queueState = next
  saveQueue(next)
  recomputeSnapshot()
}

export function isCurrentlyOffline(): boolean {
  if (typeof window === "undefined") return false
  initOfflineClient()
  return browserOffline || networkFailed
}

export function reportNetworkFailure(): void {
  if (typeof window === "undefined") return
  initOfflineClient()
  if (networkFailed) return
  networkFailed = true
  recomputeSnapshot()
}

export function reportNetworkSuccess(): void {
  if (typeof window === "undefined") return
  initOfflineClient()
  const wasOffline = browserOffline || networkFailed
  browserOffline = typeof navigator !== "undefined" && navigator.onLine === false
  networkFailed = false
  if (wasOffline && !(browserOffline || networkFailed)) {
    recomputeSnapshot()
    for (const fn of reconnectListeners) fn()
    return
  }
  if (cachedSnapshot.isOffline !== (browserOffline || networkFailed)) {
    recomputeSnapshot()
  }
}

export function initOfflineClient(): void {
  if (typeof window === "undefined" || initialized) return
  initialized = true
  browserOffline = typeof navigator !== "undefined" && navigator.onLine === false
  queueState = loadQueue()
  recomputeSnapshot()

  window.addEventListener("offline", () => {
    browserOffline = true
    recomputeSnapshot()
  })

  window.addEventListener("online", () => {
    browserOffline = false
    networkFailed = false
    recomputeSnapshot()
    for (const fn of reconnectListeners) fn()
  })

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (event) => {
      const data = event.data as { type?: string; online?: boolean; path?: string; search?: string; data?: unknown } | null
      if (!data || typeof data !== "object") return
      if (data.type === "SW_NETWORK_STATUS") {
        if (data.online === false) reportNetworkFailure()
        else if (data.online === true) reportNetworkSuccess()
      } else if (data.type === "SW_DATA_UPDATED" && typeof data.path === "string") {
        for (const fn of swDataListeners) {
          fn({ path: data.path, search: typeof data.search === "string" ? data.search : "", data: data.data })
        }
      }
    })
  }
}

export function setOfflineQueueDialogOpen(open: boolean): void {
  if (typeof window === "undefined") return
  initOfflineClient()
  if (queueDialogOpenState === open) return
  queueDialogOpenState = open
  recomputeSnapshot()
}

export function enqueueOfflineAction(input: EnqueueInput): OfflineQueueItem {
  initOfflineClient()
  const { queue, item } = enqueueItem(queueState, input)
  setQueueState(queue)
  return item
}

export function cancelOfflineAction(id: string): void {
  initOfflineClient()
  setQueueState(cancelItem(queueState, id))
}

export function discardOfflineConflict(id: string): void {
  initOfflineClient()
  setQueueState(discardConflict(queueState, id))
}

/** Delete all locally cached offline data (localStorage snapshots, decision
 * queue, and service worker caches). Called on logout, wipe, and 401. */
export async function clearAllOfflineData(): Promise<void> {
  clearOfflineStorage()
  queueState = []
  queueDialogOpenState = false
  if (typeof window !== "undefined") {
    recomputeSnapshot()
    if ("caches" in window) {
      try {
        const keys = await window.caches.keys()
        await Promise.all(keys.filter((k) => k.startsWith("confucius-")).map((k) => window.caches.delete(k)))
      } catch {
        // Best-effort cache cleanup.
      }
    }
    if ("serviceWorker" in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration("/")
        reg?.active?.postMessage({ type: "CLEAR_CACHES" })
        navigator.serviceWorker.controller?.postMessage({ type: "CLEAR_CACHES" })
      } catch {
        // Best-effort SW notification.
      }
    }
  }
}

/** Client-side GET /api/me with SW data cache + localStorage snapshot fallback.
 * Returns { me: null, unauthed: true } only on an explicit 401 from the server. */
export async function fetchClientMe(): Promise<{ me: Me | null; offline: boolean; unauthed: boolean }> {
  initOfflineClient()
  try {
    const res = await fetch("/api/me", { credentials: "same-origin" })
    if (res.status === 401) {
      reportNetworkSuccess()
      return { me: null, offline: false, unauthed: true }
    }
    if (!res.ok) {
      reportNetworkSuccess()
      throw new Error(`Request failed (${res.status})`)
    }
    if (res.headers.get("X-Confucius-SW-Cache") !== "hit") {
      reportNetworkSuccess()
    }
    const me = (await res.json()) as Me
    saveMeSnapshot(me)
    return { me, offline: false, unauthed: false }
  } catch {
    reportNetworkFailure()
    const snap = loadMeSnapshot()
    return { me: snap, offline: true, unauthed: false }
  }
}

function applyCardToQueryCache(qc: QueryClient, card: Card) {
  qc.setQueryData<Card[]>(["cards"], (prev) => {
    if (!prev) return prev
    const next = prev.some((c) => c.id === card.id) ? prev.map((c) => (c.id === card.id ? card : c)) : [card, ...prev]
    saveCardsSnapshot(next)
    return next
  })
  qc.setQueryData(["cards", card.id], card)
}

export async function syncOfflineQueueNow(
  qc: QueryClient,
  opts?: { forceItemId?: string; silent?: boolean },
): Promise<void> {
  if (typeof window === "undefined") return
  initOfflineClient()
  if (syncInFlight) return syncInFlight

  const hasWork = opts?.forceItemId
    ? queueState.some((i) => i.id === opts.forceItemId && i.status === "conflicted" && i.conflict?.canForce)
    : queueState.some((i) => i.status === "queued")
  if (!hasWork) return

  const run = async () => {
    syncingState = true
    recomputeSnapshot()
    try {
      const result = await replayOfflineQueue(queueState, {
        forceItemId: opts?.forceItemId,
        onQueueChange: (next) => {
          setQueueState(next)
        },
        onCardUpdated: (card) => {
          applyCardToQueryCache(qc, card)
        },
      })

      if (result.stoppedByNetwork) {
        reportNetworkFailure()
        if (!opts?.silent && opts?.forceItemId) {
          toast.error("Still offline. Try again when connected.")
        }
        return
      }

      if (result.unauthorized) {
        return
      }

      reportNetworkSuccess()

      if (result.updatedCards.length > 0 || result.applied > 0 || result.alreadyApplied > 0) {
        void qc.invalidateQueries({ queryKey: ["cards"] })
      }

      if (!opts?.silent) {
        const syncedTotal = result.applied + result.alreadyApplied
        if (result.conflicted > 0) {
          toast.error(
            result.conflicted === 1
              ? "1 queued action needs review"
              : `${result.conflicted} queued actions need review`,
            {
              action: {
                label: "Review",
                onClick: () => setOfflineQueueDialogOpen(true),
              },
            },
          )
        } else if (syncedTotal > 0) {
          toast.success(syncedTotal === 1 ? "Synced queued action" : `Synced ${syncedTotal} queued actions`)
        }
      }
    } finally {
      syncingState = false
      recomputeSnapshot()
    }
  }

  syncInFlight = run().finally(() => {
    syncInFlight = null
  })
  return syncInFlight
}

export function useOfflineState(): OfflineSnapshot & { pendingCount: number; conflictCount: number } {
  React.useEffect(() => {
    initOfflineClient()
  }, [])
  const snap = React.useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => cachedSnapshot,
    () => SERVER_SNAPSHOT,
  )
  const pendingCount = snap.queue.filter((i) => i.status === "queued" || i.status === "syncing").length
  const conflictCount = snap.queue.filter((i) => i.status === "conflicted").length
  return { ...snap, pendingCount, conflictCount }
}

export function useCardOfflineQueue(cardId: string) {
  const { queue } = useOfflineState()
  const items = React.useMemo(() => queue.filter((i) => i.card_id === cardId), [queue, cardId])
  const hasQueued = items.some((i) => i.status === "queued" || i.status === "syncing")
  const hasConflict = items.some((i) => i.status === "conflicted")
  return { items, hasQueued, hasConflict }
}

/** Mounted once in RootLayout: seeds query cache from local snapshot when
 * offline, applies SW background SWR updates, and replays queued actions on reconnect. */
export function useOfflineSync(enabled: boolean): void {
  const qc = useQueryClient()

  React.useEffect(() => {
    if (!enabled || typeof window === "undefined") return
    initOfflineClient()

    // Hydrate cards from local snapshot on mount if query cache is empty so
    // offline reloads show saved cards immediately without hydration mismatch.
    if (!qc.getQueryData<Card[]>(["cards"])) {
      const snap = loadCardsSnapshot()
      if (snap && snap.cards.length > 0) {
        qc.setQueryData(["cards"], snap.cards)
      }
    }

    const onSwData = (msg: { path: string; search: string; data: unknown }) => {
      if (msg.path === "/api/cards" && !msg.search && Array.isArray(msg.data)) {
        const cards = msg.data as Card[]
        qc.setQueryData(["cards"], cards)
        saveCardsSnapshot(cards)
      } else if (msg.path === "/api/me" && msg.data && typeof msg.data === "object") {
        const me = msg.data as Me
        qc.setQueryData(["me"], me)
        saveMeSnapshot(me)
      } else {
        const match = /^\/api\/cards\/([^/]+)$/.exec(msg.path)
        if (match && msg.data && typeof msg.data === "object") {
          const card = msg.data as Card
          qc.setQueryData(["cards", decodeURIComponent(match[1])], card)
        }
      }
    }
    swDataListeners.add(onSwData)

    const onReconnect = () => {
      if (queueState.some((i) => i.status === "queued")) {
        void syncOfflineQueueNow(qc)
      }
      void qc.invalidateQueries({ queryKey: ["cards"] })
    }
    reconnectListeners.add(onReconnect)

    // If we mounted online with pending queued actions from an offline session, replay now.
    if (!isCurrentlyOffline() && queueState.some((i) => i.status === "queued")) {
      void syncOfflineQueueNow(qc)
    }

    return () => {
      swDataListeners.delete(onSwData)
      reconnectListeners.delete(onReconnect)
    }
  }, [enabled, qc])
}
