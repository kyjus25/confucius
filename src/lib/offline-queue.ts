// Pure offline decision queue, localStorage card/me snapshots, and FIFO replay
// processor with conflict detection and double-replay safety.

import type { Answer, Card } from "./types"
import type { Me } from "./session"
import { answerDisplayLabel } from "./response"
import { isNetworkError } from "./api"

export const OFFLINE_QUEUE_STORAGE_KEY = "confucius:offline-queue:v1"
export const CARDS_SNAPSHOT_STORAGE_KEY = "confucius:cards-snapshot:v1"
export const ME_SNAPSHOT_STORAGE_KEY = "confucius:me-snapshot:v1"
export const SNAPSHOT_SCHEMA_VERSION = 1
export const MAX_CARDS_SNAPSHOT_BYTES = 1_500_000 // ~1.5 MB cap

const TERMINAL_STATUSES: ReadonlySet<Card["status"]> = new Set([
  "done",
  "dismissed",
  "resolved",
  "withdrawn",
  "acknowledged",
])

export type OfflineActionType = "decide" | "dismiss" | "snooze" | "chat"
export type OfflineQueueItemStatus = "queued" | "syncing" | "conflicted"

export interface OfflineConflict {
  message: string
  code?: "frozen" | "already_responded" | "stale" | "conflict"
  serverCard?: Card
  /** True only when the server card is still mutable (open or snoozed) and
   * the owner may choose Keep to apply over the newer server version.
   * Responded or frozen cards are never overwritten. */
  canForce: boolean
}

interface OfflineQueueItemBase {
  id: string
  card_id: string
  card_title?: string
  queued_at: string
  base_updated_at: string
  status: OfflineQueueItemStatus
  conflict?: OfflineConflict
}

export type OfflineQueueItem =
  | (OfflineQueueItemBase & { action: "decide"; payload: { answers: Answer[] } })
  | (OfflineQueueItemBase & { action: "dismiss"; payload: { reason: string } })
  | (OfflineQueueItemBase & { action: "snooze"; payload: { until: string; label: string } })
  | (OfflineQueueItemBase & { action: "chat"; payload: { body: string } })

export type EnqueueInput =
  | { card_id: string; card_title?: string; base_updated_at: string; action: "decide"; payload: { answers: Answer[] } }
  | { card_id: string; card_title?: string; base_updated_at: string; action: "dismiss"; payload: { reason: string } }
  | { card_id: string; card_title?: string; base_updated_at: string; action: "snooze"; payload: { until: string; label: string } }
  | { card_id: string; card_title?: string; base_updated_at: string; action: "chat"; payload: { body: string } }

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function createQueueItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `q-${crypto.randomUUID()}`
  }
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

// ───────────── Pure queue state transitions ─────────────

export function enqueueItem(
  queue: readonly OfflineQueueItem[],
  input: EnqueueInput,
  opts?: { id?: string; queuedAt?: string },
): { queue: OfflineQueueItem[]; item: OfflineQueueItem } {
  const base: OfflineQueueItemBase = {
    id: opts?.id ?? createQueueItemId(),
    card_id: input.card_id,
    card_title: input.card_title,
    queued_at: opts?.queuedAt ?? new Date().toISOString(),
    base_updated_at: input.base_updated_at,
    status: "queued",
  }
  const item: OfflineQueueItem = { ...base, action: input.action, payload: input.payload } as OfflineQueueItem
  return { queue: [...queue, item], item }
}

export function cancelItem(queue: readonly OfflineQueueItem[], id: string): OfflineQueueItem[] {
  return queue.filter((item) => item.id !== id)
}

export function markItemSyncing(queue: readonly OfflineQueueItem[], id: string): OfflineQueueItem[] {
  return queue.map((item) => (item.id === id ? { ...item, status: "syncing" } : item))
}

export function markItemQueued(queue: readonly OfflineQueueItem[], id: string): OfflineQueueItem[] {
  return queue.map((item) => (item.id === id ? { ...item, status: "queued" } : item))
}

export function markItemConflicted(
  queue: readonly OfflineQueueItem[],
  id: string,
  conflict: OfflineConflict,
): OfflineQueueItem[] {
  return queue.map((item) => (item.id === id ? { ...item, status: "conflicted", conflict } : item))
}

export function discardConflict(queue: readonly OfflineQueueItem[], id: string): OfflineQueueItem[] {
  return queue.filter((item) => item.id !== id)
}

/** Advance base_updated_at for subsequent queued items targeting the same card
 * after an earlier queued action succeeded on a still-mutable card. */
export function advanceBaseUpdatedAt(
  queue: readonly OfflineQueueItem[],
  cardId: string,
  previousBase: string,
  nextUpdatedAt: string,
): OfflineQueueItem[] {
  return queue.map((item) =>
    item.card_id === cardId && item.status === "queued" && item.base_updated_at === previousBase
      ? { ...item, base_updated_at: nextUpdatedAt }
      : item,
  )
}

export function describeQueuedAction(item: OfflineQueueItem): string {
  switch (item.action) {
    case "decide": {
      const labels = item.payload.answers.map(answerDisplayLabel).filter(Boolean)
      return labels.length > 0 ? `Answer: ${labels.join(", ")}` : "Answer"
    }
    case "dismiss":
      return item.payload.reason.trim() ? `Dismiss: ${item.payload.reason.trim()}` : "Dismiss"
    case "snooze":
      return item.payload.label ? `Snooze ${item.payload.label}` : "Snooze"
    case "chat": {
      const text = item.payload.body.trim()
      return text.length > 60 ? `Message: ${text.slice(0, 57)}...` : `Message: ${text}`
    }
  }
}

// ───────────── Double-replay & already-applied detection ─────────────

function normalizeAnswerKey(a: Answer): string {
  return `${a.questionId}::${a.optionId}::${(a.value ?? "").trim()}`
}

function answersMatch(a: readonly Answer[], b: readonly Answer[]): boolean {
  if (a.length !== b.length) return false
  const left = a.map(normalizeAnswerKey).sort()
  const right = b.map(normalizeAnswerKey).sort()
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return false
  }
  return true
}

/** Checks whether a 409 conflict card already reflects this queued action
 * (making double-replay safe even without server-side idempotency keys). */
export function isAlreadyApplied(item: OfflineQueueItem, serverCard: Card): boolean {
  if (item.action === "decide") {
    if (serverCard.status !== "responded" && serverCard.status !== "done") return false
    const latest = serverCard.responses[serverCard.responses.length - 1]
    if (!latest || latest.answers.length === 0) return false
    return answersMatch(item.payload.answers, latest.answers)
  }
  if (item.action === "dismiss") {
    if (serverCard.status !== "dismissed") return false
    const expected = item.payload.reason.trim()
    const latest = serverCard.responses[serverCard.responses.length - 1]
    if (latest && latest.answers.length === 0 && latest.note?.trim() === expected) return true
    if (serverCard.resolution?.kind === "Dismissed") {
      const cleanDetail = serverCard.resolution.detail.replace(/^[“"]|[”"]$/g, "").trim()
      if (cleanDetail === expected) return true
    }
    return false
  }
  if (item.action === "snooze") {
    return serverCard.status === "snoozed" && serverCard.snoozed_until === item.payload.until
  }
  return false
}

export function canForceConflict(item: OfflineQueueItem, serverCard?: Card): boolean {
  if (!serverCard) return false
  if (item.action === "chat") return false
  if (TERMINAL_STATUSES.has(serverCard.status)) return false
  if (serverCard.status === "responded") return false
  return serverCard.status === "open" || serverCard.status === "snoozed"
}

// ───────────── Storage persistence (queue + capped snapshots) ─────────────

function isValidQueueItem(v: unknown): v is OfflineQueueItem {
  if (!v || typeof v !== "object") return false
  const r = v as Record<string, unknown>
  if (typeof r.id !== "string" || typeof r.card_id !== "string" || typeof r.queued_at !== "string") return false
  if (typeof r.base_updated_at !== "string") return false
  if (r.action !== "decide" && r.action !== "dismiss" && r.action !== "snooze" && r.action !== "chat") return false
  if (!r.payload || typeof r.payload !== "object") return false
  if (r.status !== "queued" && r.status !== "syncing" && r.status !== "conflicted") return false
  return true
}

export function loadQueue(storage: StorageLike | null = getDefaultStorage()): OfflineQueueItem[] {
  if (!storage) return []
  try {
    const raw = storage.getItem(OFFLINE_QUEUE_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as { version?: number; items?: unknown[] } | null
    if (!parsed || parsed.version !== SNAPSHOT_SCHEMA_VERSION || !Array.isArray(parsed.items)) return []
    // Reset any stale "syncing" state left behind by an interrupted tab close.
    return parsed.items
      .filter(isValidQueueItem)
      .map((item) => (item.status === "syncing" ? { ...item, status: "queued" as const } : item))
  } catch {
    return []
  }
}

export function saveQueue(items: readonly OfflineQueueItem[], storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return
  try {
    if (items.length === 0) {
      storage.removeItem(OFFLINE_QUEUE_STORAGE_KEY)
      return
    }
    storage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify({ version: SNAPSHOT_SCHEMA_VERSION, items }),
    )
  } catch {
    // Storage quota or private mode: keep in-memory queue intact.
  }
}

export interface CardsSnapshot {
  version: number
  saved_at: string
  cards: Card[]
}

export function loadCardsSnapshot(storage: StorageLike | null = getDefaultStorage()): CardsSnapshot | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(CARDS_SNAPSHOT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<CardsSnapshot> | null
    if (!parsed || parsed.version !== SNAPSHOT_SCHEMA_VERSION || !Array.isArray(parsed.cards)) return null
    return {
      version: SNAPSHOT_SCHEMA_VERSION,
      saved_at: typeof parsed.saved_at === "string" ? parsed.saved_at : "",
      cards: parsed.cards as Card[],
    }
  } catch {
    return null
  }
}

/** Save a size-capped versioned snapshot of cards to localStorage for
 * offline reloads. Prioritizes active/open/track cards if truncation is needed. */
export function saveCardsSnapshot(
  cards: readonly Card[],
  opts?: { storage?: StorageLike | null; maxBytes?: number; savedAt?: string },
): boolean {
  const storage = opts?.storage !== undefined ? opts.storage : getDefaultStorage()
  if (!storage) return false
  const maxBytes = opts?.maxBytes ?? MAX_CARDS_SNAPSHOT_BYTES
  const saved_at = opts?.savedAt ?? new Date().toISOString()

  const serialize = (list: readonly Card[]) =>
    JSON.stringify({ version: SNAPSHOT_SCHEMA_VERSION, saved_at, cards: list })

  let payload = serialize(cards)
  if (payload.length > maxBytes) {
    // Keep non-terminal cards first, newest first, then terminal cards.
    const active = cards.filter((c) => !TERMINAL_STATUSES.has(c.status))
    const terminal = cards
      .filter((c) => TERMINAL_STATUSES.has(c.status))
      .sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at))
    const prioritized = [...active, ...terminal]
    let hi = prioritized.length
    let lo = 0
    let best = 0
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (serialize(prioritized.slice(0, mid)).length <= maxBytes) {
        best = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    if (best === 0) return false
    payload = serialize(prioritized.slice(0, best))
  }

  try {
    storage.setItem(CARDS_SNAPSHOT_STORAGE_KEY, payload)
    return true
  } catch {
    return false
  }
}

export function loadMeSnapshot(storage: StorageLike | null = getDefaultStorage()): Me | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(ME_SNAPSHOT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { version?: number; me?: Me } | null
    if (!parsed || parsed.version !== SNAPSHOT_SCHEMA_VERSION || !parsed.me || typeof parsed.me.id !== "string") {
      return null
    }
    return parsed.me
  } catch {
    return null
  }
}

export function saveMeSnapshot(me: Me, storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return
  try {
    storage.setItem(
      ME_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({ version: SNAPSHOT_SCHEMA_VERSION, saved_at: new Date().toISOString(), me }),
    )
  } catch {
    // Best-effort only.
  }
}

export function clearOfflineStorage(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return
  try {
    storage.removeItem(OFFLINE_QUEUE_STORAGE_KEY)
    storage.removeItem(CARDS_SNAPSHOT_STORAGE_KEY)
    storage.removeItem(ME_SNAPSHOT_STORAGE_KEY)
  } catch {
    // Ignore storage access errors during cleanup.
  }
}

// ───────────── Replay processor ─────────────

export interface ReplayResult {
  queue: OfflineQueueItem[]
  applied: number
  alreadyApplied: number
  conflicted: number
  stoppedByNetwork: boolean
  unauthorized: boolean
  updatedCards: Card[]
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

export interface ReplayOptions {
  fetchFn?: FetchLike
  forceItemId?: string
  onQueueChange?: (queue: OfflineQueueItem[]) => void
  onCardUpdated?: (card: Card) => void
}

function buildReplayRequest(item: OfflineQueueItem, force: boolean): { url: string; body: Record<string, unknown> } {
  const id = encodeURIComponent(item.card_id)
  switch (item.action) {
    case "decide":
      return {
        url: `/api/cards/${id}/decide`,
        body: force
          ? { answers: item.payload.answers }
          : { answers: item.payload.answers, base_updated_at: item.base_updated_at },
      }
    case "dismiss":
      return {
        url: `/api/cards/${id}/dismiss`,
        body: force
          ? { reason: item.payload.reason }
          : { reason: item.payload.reason, base_updated_at: item.base_updated_at },
      }
    case "snooze":
      return {
        url: `/api/cards/${id}/snooze`,
        body: force
          ? { until: item.payload.until, label: item.payload.label }
          : { until: item.payload.until, label: item.payload.label, base_updated_at: item.base_updated_at },
      }
    case "chat":
      return {
        url: `/api/cards/${id}/chat`,
        body: { body: item.payload.body },
      }
  }
}

export async function replayOfflineQueue(
  initialQueue: readonly OfflineQueueItem[],
  opts: ReplayOptions = {},
): Promise<ReplayResult> {
  const fetchFn = opts.fetchFn ?? globalThis.fetch
  let queue: OfflineQueueItem[] = [...initialQueue]
  let applied = 0
  let alreadyApplied = 0
  let conflicted = 0
  let stoppedByNetwork = false
  let unauthorized = false
  const updatedCards: Card[] = []

  const emit = (next: OfflineQueueItem[]) => {
    queue = next
    opts.onQueueChange?.(next)
  }

  const targetIds = opts.forceItemId
    ? queue.filter((i) => i.id === opts.forceItemId && i.status === "conflicted" && i.conflict?.canForce).map((i) => i.id)
    : queue.filter((i) => i.status === "queued").map((i) => i.id)

  for (const id of targetIds) {
    const item = queue.find((q) => q.id === id)
    if (!item) continue
    const force = Boolean(opts.forceItemId && opts.forceItemId === id)

    emit(markItemSyncing(queue, id))
    const req = buildReplayRequest(item, force)

    let res: Response
    try {
      res = await fetchFn(req.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": item.id,
        },
        body: JSON.stringify(req.body),
      })
    } catch (err) {
      if (isNetworkError(err) || err instanceof Error) {
        emit(
          force && item.conflict
            ? markItemConflicted(queue, id, item.conflict)
            : markItemQueued(queue, id),
        )
        stoppedByNetwork = true
        break
      }
      emit(markItemQueued(queue, id))
      stoppedByNetwork = true
      break
    }

    if (res.ok) {
      const serverCard = (await res.json().catch(() => null)) as Card | null
      let nextQueue = cancelItem(queue, id)
      if (serverCard) {
        updatedCards.push(serverCard)
        opts.onCardUpdated?.(serverCard)
        if (serverCard.status === "open" || serverCard.status === "snoozed") {
          nextQueue = advanceBaseUpdatedAt(nextQueue, item.card_id, item.base_updated_at, serverCard.updated_at)
        }
      }
      emit(nextQueue)
      applied++
      continue
    }

    if (res.status === 401) {
      emit(force && item.conflict ? markItemConflicted(queue, id, item.conflict) : markItemQueued(queue, id))
      unauthorized = true
      break
    }

    if (res.status >= 500) {
      emit(force && item.conflict ? markItemConflicted(queue, id, item.conflict) : markItemQueued(queue, id))
      stoppedByNetwork = true
      break
    }

    const body = (await res.json().catch(() => null)) as {
      error?: string
      code?: OfflineConflict["code"]
      card?: Card
    } | null
    const serverCard = body?.card

    if (serverCard) {
      updatedCards.push(serverCard)
      opts.onCardUpdated?.(serverCard)
    }

    if (res.status === 409 && serverCard && isAlreadyApplied(item, serverCard)) {
      emit(cancelItem(queue, id))
      alreadyApplied++
      continue
    }

    const conflict: OfflineConflict = {
      message:
        body?.error ??
        (res.status === 404
          ? "Card no longer exists."
          : res.status === 409
            ? "Card changed while you were offline."
            : `Action could not be synced (${res.status}).`),
      code: res.status === 409 ? (body?.code ?? "conflict") : "conflict",
      serverCard,
      canForce: res.status === 409 ? canForceConflict(item, serverCard) : false,
    }
    emit(markItemConflicted(queue, id, conflict))
    conflicted++
  }

  return {
    queue,
    applied,
    alreadyApplied,
    conflicted,
    stoppedByNetwork,
    unauthorized,
    updatedCards,
  }
}
