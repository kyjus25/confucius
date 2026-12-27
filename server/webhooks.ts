// Signed outbound webhooks: owner-managed HTTP endpoints receiving HMAC-SHA256
// signed event deliveries with exponential retry/backoff and a delivery log.
// Distinct from per-agent wake pings (server/wake.ts) and wake_targets.
//
// Acyclic import graph: db.ts <- webhooks.ts <- service.ts.
//
// Secret storage note: signing secrets (cfs_...) are stored plaintext in the
// webhooks table because HMAC-SHA256 signing requires the raw secret on every
// outbound attempt (same tradeoff as agents.wake_token / wake_targets.secret).
// Secrets are shown ONCE at create or rotate and never returned by list/get/patch.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { ensureMigrated } from "./db"
import { notFound } from "./errors"
import type { WebhookCreatePayload, WebhookPatchPayload } from "./validate"
import type {
  Card,
  Webhook,
  WebhookDelivery,
  WebhookDeliveryStatus,
  WebhookEventPayload,
  WebhookWithSecret,
} from "../src/lib/types"

export const WEBHOOK_TIMEOUT_MS = 5_000
/** Retry schedule: ~0s (initial), +30s, +2m, +10m, +1h (max 5 attempts). */
export const WEBHOOK_RETRY_DELAYS_MS = [0, 30_000, 2 * 60_000, 10 * 60_000, 60 * 60_000] as const
export const WEBHOOK_MAX_ATTEMPTS = WEBHOOK_RETRY_DELAYS_MS.length
export const WEBHOOK_DELIVERY_LOG_LIMIT = 50
const MAX_ERROR_CHARS = 240
const MAX_TIMER_DELAY_MS = 2_147_483_647

export interface WebhookRuntimeDeps {
  fetch?: typeof globalThis.fetch
  now?: () => number
  timeoutMs?: number
  /** Disable background unref'd timer scheduling (useful in deterministic tests). */
  scheduleTimer?: boolean
}

export interface DeliveryAttemptOutcome {
  ok: boolean
  statusCode: number | null
  error: string | null
}

export interface DeliveryTransition {
  status: WebhookDeliveryStatus
  attempts: number
  last_status_code: number | null
  last_error: string | null
  next_retry_at: string | null
  updated_at: string
}

const g = globalThis as typeof globalThis & {
  __confuciusWebhookInFlight?: Set<string>
  __confuciusWebhookTimer?: ReturnType<typeof setTimeout>
}

const inFlight = (g.__confuciusWebhookInFlight ??= new Set<string>())

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested directly)
// ---------------------------------------------------------------------------

/** Generate a server-side webhook signing secret with the distinct cfs_ prefix. */
export function generateWebhookSecret(): string {
  return `cfs_${randomBytes(24).toString("base64url")}`
}

/** Compute X-Confucius-Signature: sha256=<hex HMAC-SHA256(secret, "<timestamp>.<rawBody>")>. */
export function signWebhookPayload(secret: string, timestamp: string | number, rawBody: string): string {
  const ts = String(timestamp)
  const digest = createHmac("sha256", secret).update(`${ts}.${rawBody}`, "utf8").digest("hex")
  return `sha256=${digest}`
}

/** Verify X-Confucius-Signature in constant time, with optional timestamp replay window. */
export function verifyWebhookSignature(
  secret: string,
  timestamp: string | number,
  rawBody: string,
  signatureHeader: string,
  opts?: { nowMs?: number; toleranceSeconds?: number },
): boolean {
  if (!secret || typeof signatureHeader !== "string" || !signatureHeader.startsWith("sha256=")) {
    return false
  }
  const tsStr = String(timestamp).trim()
  if (!/^\d+$/.test(tsStr)) return false
  if (opts?.toleranceSeconds !== undefined) {
    const nowSec = Math.floor((opts.nowMs ?? Date.now()) / 1000)
    const tsSec = Number(tsStr)
    if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > opts.toleranceSeconds) {
      return false
    }
  }
  const expected = signWebhookPayload(secret, tsStr, rawBody)
  const expectedBuf = Buffer.from(expected, "utf8")
  const actualBuf = Buffer.from(signatureHeader, "utf8")
  if (expectedBuf.length !== actualBuf.length) return false
  return timingSafeEqual(expectedBuf, actualBuf)
}

/** Build the minimal metadata-only webhook payload. Intentionally omits card
 * summary, answers, and chat body so sensitive content stays off webhook wires;
 * receivers fetch full details from the authenticated Confucius API. */
export function buildWebhookPayload(
  deliveryId: string,
  eventType: string,
  card: Pick<Card, "id" | "source_agent" | "intent" | "urgency" | "status" | "title"> | null,
  createdAt: string,
): WebhookEventPayload {
  return {
    id: deliveryId,
    type: eventType,
    created_at: createdAt,
    card_id: card?.id ?? null,
    source_agent: card?.source_agent ?? null,
    intent: card?.intent ?? null,
    urgency: card?.urgency ?? null,
    status: card?.status ?? null,
    title: card ? card.title : "Webhook test",
  }
}

/** Pure retry/backoff state transition for a single webhook delivery attempt. */
export function computeDeliveryTransition(
  currentAttempts: number,
  outcome: DeliveryAttemptOutcome,
  nowMs: number,
  maxAttempts: number = WEBHOOK_MAX_ATTEMPTS,
): DeliveryTransition {
  const attempts = currentAttempts + 1
  const updated_at = new Date(nowMs).toISOString()
  if (outcome.ok) {
    return {
      status: "delivered",
      attempts,
      last_status_code: outcome.statusCode,
      last_error: null,
      next_retry_at: null,
      updated_at,
    }
  }
  const errorText = truncateError(
    outcome.error ?? (outcome.statusCode !== null ? `HTTP ${outcome.statusCode}` : "Delivery failed"),
  )
  if (attempts >= maxAttempts) {
    return {
      status: "failed",
      attempts,
      last_status_code: outcome.statusCode,
      last_error: errorText,
      next_retry_at: null,
      updated_at,
    }
  }
  const delayMs = WEBHOOK_RETRY_DELAYS_MS[attempts] ?? WEBHOOK_RETRY_DELAYS_MS[WEBHOOK_RETRY_DELAYS_MS.length - 1]
  return {
    status: "pending",
    attempts,
    last_status_code: outcome.statusCode,
    last_error: errorText,
    next_retry_at: new Date(nowMs + delayMs).toISOString(),
    updated_at,
  }
}

export function truncateError(message: string): string {
  const clean = message.replace(/\s+/g, " ").trim()
  if (clean.length <= MAX_ERROR_CHARS) return clean
  return `${clean.slice(0, MAX_ERROR_CHARS - 3)}...`
}

export function formatWebhookError(err: unknown, timeoutMs = WEBHOOK_TIMEOUT_MS): string {
  if (err instanceof Error) {
    if (err.name === "TimeoutError" || err.name === "AbortError") {
      return `Request timed out after ${Math.round(timeoutMs / 1000)}s`
    }
    return truncateError(err.message || err.name)
  }
  return truncateError(String(err))
}

// ---------------------------------------------------------------------------
// SQLite row mappers & CRUD
// ---------------------------------------------------------------------------

interface WebhookRow {
  id: string
  label: string
  url: string
  secret: string
  events: string
  enabled: number
  created_at: string
}

interface WebhookDeliveryRow {
  id: string
  webhook_id: string
  event_type: string
  card_id: string | null
  payload: string
  status: WebhookDeliveryStatus
  attempts: number
  last_status_code: number | null
  last_error: string | null
  next_retry_at: string | null
  created_at: string
  updated_at: string
}

function parseEventsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed.filter((v): v is string => typeof v === "string")
  } catch {}
  return []
}

function parsePayloadJson(raw: string, row: WebhookDeliveryRow): WebhookEventPayload {
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as WebhookEventPayload
    }
  } catch {}
  return {
    id: row.id,
    type: row.event_type,
    created_at: row.created_at,
    card_id: row.card_id,
    source_agent: null,
    intent: null,
    urgency: null,
    status: null,
    title: null,
  }
}

function toPublicWebhook(row: WebhookRow): Webhook {
  return {
    id: row.id,
    label: row.label,
    url: row.url,
    events: parseEventsJson(row.events),
    enabled: row.enabled === 1,
    created_at: row.created_at,
  }
}

function toDelivery(row: WebhookDeliveryRow): WebhookDelivery {
  return {
    id: row.id,
    webhook_id: row.webhook_id,
    event_type: row.event_type,
    card_id: row.card_id ?? null,
    payload: parsePayloadJson(row.payload, row),
    status: row.status,
    attempts: row.attempts,
    last_status_code: row.last_status_code ?? null,
    last_error: row.last_error ?? null,
    next_retry_at: row.next_retry_at ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export function listWebhooks(): Webhook[] {
  const db = ensureMigrated()
  const rows = db.prepare("SELECT id, label, url, secret, events, enabled, created_at FROM webhooks ORDER BY created_at DESC, rowid DESC").all() as WebhookRow[]
  return rows.map(toPublicWebhook)
}

export function getWebhook(id: string): Webhook | null {
  const db = ensureMigrated()
  const row = db.prepare("SELECT id, label, url, secret, events, enabled, created_at FROM webhooks WHERE id = ?").get(id) as WebhookRow | null
  return row ? toPublicWebhook(row) : null
}

export function createWebhook(input: WebhookCreatePayload): WebhookWithSecret {
  const db = ensureMigrated()
  const id = `wh_${crypto.randomUUID()}`
  const secret = generateWebhookSecret()
  const created_at = new Date().toISOString()
  db.prepare(
    "INSERT INTO webhooks (id, label, url, secret, events, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(id, input.label, input.url, secret, JSON.stringify(input.events), input.enabled ? 1 : 0, created_at)
  return {
    id,
    label: input.label,
    url: input.url,
    events: input.events,
    enabled: input.enabled,
    created_at,
    secret,
  }
}

/** Update label, url, events, or enabled. Changing url intentionally keeps the
 * existing signing secret so owners can migrate endpoints without forced rotation.
 * Re-enabling a webhook re-arms the retry scheduler so any pending/overdue
 * deliveries are attempted without waiting for another event. */
export function updateWebhook(id: string, patch: WebhookPatchPayload, deps?: WebhookRuntimeDeps): Webhook {
  const db = ensureMigrated()
  const row = db.prepare("SELECT id, label, url, secret, events, enabled, created_at FROM webhooks WHERE id = ?").get(id) as WebhookRow | null
  if (!row) throw notFound("Webhook not found")
  const wasEnabled = row.enabled === 1
  const label = patch.label !== undefined ? patch.label : row.label
  const url = patch.url !== undefined ? patch.url : row.url
  const events = patch.events !== undefined ? patch.events : parseEventsJson(row.events)
  const enabled = patch.enabled !== undefined ? patch.enabled : wasEnabled
  db.prepare("UPDATE webhooks SET label = ?, url = ?, events = ?, enabled = ? WHERE id = ?").run(
    label,
    url,
    JSON.stringify(events),
    enabled ? 1 : 0,
    id,
  )
  if (enabled !== wasEnabled && deps?.scheduleTimer !== false) {
    scheduleNextRetrySweep(deps?.now ? deps.now() : Date.now(), deps)
  }
  return { id, label, url, events, enabled, created_at: row.created_at }
}

/** Replace the signing secret immediately. The previous secret stops signing
 * any subsequent delivery or retry right away; the new secret is returned once. */
export function rotateWebhookSecret(id: string): WebhookWithSecret {
  const db = ensureMigrated()
  const row = db.prepare("SELECT id, label, url, secret, events, enabled, created_at FROM webhooks WHERE id = ?").get(id) as WebhookRow | null
  if (!row) throw notFound("Webhook not found")
  const secret = generateWebhookSecret()
  db.prepare("UPDATE webhooks SET secret = ? WHERE id = ?").run(secret, id)
  return { ...toPublicWebhook(row), secret }
}

export function deleteWebhook(id: string): void {
  const db = ensureMigrated()
  const r = db.prepare("DELETE FROM webhooks WHERE id = ?").run(id)
  if (!r.changes) throw notFound("Webhook not found")
}

export function listWebhookDeliveries(webhookId: string, limit = WEBHOOK_DELIVERY_LOG_LIMIT): WebhookDelivery[] {
  const db = ensureMigrated()
  const exists = db.prepare("SELECT 1 FROM webhooks WHERE id = ?").get(webhookId)
  if (!exists) throw notFound("Webhook not found")
  const clamped = Math.max(1, Math.min(WEBHOOK_DELIVERY_LOG_LIMIT, limit))
  const rows = db
    .prepare(
      `SELECT id, webhook_id, event_type, card_id, payload, status, attempts, last_status_code, last_error, next_retry_at, created_at, updated_at
         FROM webhook_deliveries
        WHERE webhook_id = ?
        ORDER BY created_at DESC, rowid DESC
        LIMIT ?`,
    )
    .all(webhookId, clamped) as WebhookDeliveryRow[]
  return rows.map(toDelivery)
}

// ---------------------------------------------------------------------------
// Delivery execution & retry sweep
// ---------------------------------------------------------------------------

export function clearWebhookRetryTimer(): void {
  if (g.__confuciusWebhookTimer) {
    clearTimeout(g.__confuciusWebhookTimer)
    g.__confuciusWebhookTimer = undefined
  }
}

export function hasScheduledWebhookRetryTimer(): boolean {
  return g.__confuciusWebhookTimer !== undefined
}

export function scheduleNextRetrySweep(nowMs = Date.now(), deps?: WebhookRuntimeDeps): boolean {
  clearWebhookRetryTimer()
  try {
    const db = ensureMigrated()
    const row = db
      .prepare(
        `SELECT MIN(d.next_retry_at) AS next_at
           FROM webhook_deliveries d
           JOIN webhooks w ON w.id = d.webhook_id
          WHERE d.status = 'pending' AND w.enabled = 1 AND d.next_retry_at IS NOT NULL`,
      )
      .get() as { next_at: string | null } | null
    if (!row?.next_at) return false
    const nextMs = Date.parse(row.next_at)
    if (Number.isNaN(nextMs)) return false
    const delayMs = Math.max(0, Math.min(nextMs - nowMs, MAX_TIMER_DELAY_MS))
    const timer = setTimeout(() => {
      g.__confuciusWebhookTimer = undefined
      void sweepDueWebhookDeliveries(deps).catch(() => {})
    }, delayMs)
    timer.unref?.()
    g.__confuciusWebhookTimer = timer
    return true
  } catch {
    // Best-effort scheduler; emit/list sweeps also drive retries.
    return false
  }
}

/** Startup hook: open/migrate DB and arm the retry timer for any pending
 * deliveries belonging to enabled webhooks (overdue rows fire immediately). */
export function initWebhookRetryScheduler(deps?: WebhookRuntimeDeps): boolean {
  ensureMigrated()
  if (deps?.scheduleTimer === false) return false
  return scheduleNextRetrySweep(deps?.now ? deps.now() : Date.now(), deps)
}

async function performHttpDelivery(
  url: string,
  secret: string,
  deliveryId: string,
  eventType: string,
  rawBody: string,
  deps?: WebhookRuntimeDeps,
): Promise<DeliveryAttemptOutcome> {
  const fetchFn = deps?.fetch ?? globalThis.fetch
  const nowMs = deps?.now ? deps.now() : Date.now()
  const timeoutMs = deps?.timeoutMs ?? WEBHOOK_TIMEOUT_MS
  const timestamp = String(Math.floor(nowMs / 1000))
  const signature = signWebhookPayload(secret, timestamp, rawBody)

  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Confucius-Signature": signature,
        "X-Confucius-Timestamp": timestamp,
        "X-Confucius-Event": eventType,
        "X-Confucius-Delivery": deliveryId,
      },
      body: rawBody,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    })
    // Drain/cancel body to avoid leaking underlying sockets.
    try {
      await res.body?.cancel()
    } catch {}
    const ok = res.status >= 200 && res.status < 300
    return {
      ok,
      statusCode: res.status,
      error: ok ? null : truncateError(`HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ""}`),
    }
  } catch (err) {
    return {
      ok: false,
      statusCode: null,
      error: formatWebhookError(err, timeoutMs),
    }
  }
}

/** Attempt one delivery row by id. Reads the webhook's current URL & secret so
 * secret rotation and URL edits take effect immediately on the next attempt. */
export async function deliverWebhookDelivery(
  deliveryId: string,
  deps?: WebhookRuntimeDeps,
  opts?: { maxAttempts?: number; allowDisabled?: boolean },
): Promise<WebhookDelivery | null> {
  if (inFlight.has(deliveryId)) return null
  inFlight.add(deliveryId)
  try {
    const db = ensureMigrated()
    const row = db
      .prepare(
        `SELECT d.id, d.webhook_id, d.event_type, d.card_id, d.payload, d.status, d.attempts,
                d.last_status_code, d.last_error, d.next_retry_at, d.created_at, d.updated_at,
                w.url AS webhook_url, w.secret AS webhook_secret, w.enabled AS webhook_enabled
           FROM webhook_deliveries d
           JOIN webhooks w ON w.id = d.webhook_id
          WHERE d.id = ?`,
      )
      .get(deliveryId) as (WebhookDeliveryRow & { webhook_url: string; webhook_secret: string; webhook_enabled: number }) | null
    if (!row) return null
    if (row.status !== "pending") return toDelivery(row)
    if (!opts?.allowDisabled && row.webhook_enabled !== 1) return toDelivery(row)

    const outcome = await performHttpDelivery(
      row.webhook_url,
      row.webhook_secret,
      row.id,
      row.event_type,
      row.payload,
      deps,
    )
    const afterMs = deps?.now ? deps.now() : Date.now()
    const next = computeDeliveryTransition(row.attempts, outcome, afterMs, opts?.maxAttempts ?? WEBHOOK_MAX_ATTEMPTS)

    db.prepare(
      `UPDATE webhook_deliveries
          SET status = ?, attempts = ?, last_status_code = ?, last_error = ?, next_retry_at = ?, updated_at = ?
        WHERE id = ?`,
    ).run(
      next.status,
      next.attempts,
      next.last_status_code,
      next.last_error,
      next.next_retry_at,
      next.updated_at,
      row.id,
    )

    if (deps?.scheduleTimer !== false && next.status === "pending") {
      scheduleNextRetrySweep(afterMs, deps)
    }

    const updated = db
      .prepare(
        `SELECT id, webhook_id, event_type, card_id, payload, status, attempts, last_status_code, last_error, next_retry_at, created_at, updated_at
           FROM webhook_deliveries WHERE id = ?`,
      )
      .get(row.id) as WebhookDeliveryRow | null
    return updated ? toDelivery(updated) : null
  } catch (err) {
    console.error("[confucius] webhook delivery error", err)
    return null
  } finally {
    inFlight.delete(deliveryId)
  }
}

/** Sweep all pending deliveries whose next_retry_at <= now for enabled webhooks. */
export async function sweepDueWebhookDeliveries(
  opts?: { webhookId?: string } & WebhookRuntimeDeps,
): Promise<WebhookDelivery[]> {
  try {
    const db = ensureMigrated()
    const nowMs = opts?.now ? opts.now() : Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const sql = opts?.webhookId
      ? `SELECT d.id
           FROM webhook_deliveries d
           JOIN webhooks w ON w.id = d.webhook_id
          WHERE d.status = 'pending' AND w.enabled = 1 AND d.webhook_id = ?
            AND d.next_retry_at IS NOT NULL AND d.next_retry_at <= ?
          ORDER BY d.next_retry_at ASC, d.created_at ASC
          LIMIT 50`
      : `SELECT d.id
           FROM webhook_deliveries d
           JOIN webhooks w ON w.id = d.webhook_id
          WHERE d.status = 'pending' AND w.enabled = 1
            AND d.next_retry_at IS NOT NULL AND d.next_retry_at <= ?
          ORDER BY d.next_retry_at ASC, d.created_at ASC
          LIMIT 50`
    const rows = (opts?.webhookId ? db.prepare(sql).all(opts.webhookId, nowIso) : db.prepare(sql).all(nowIso)) as {
      id: string
    }[]
    const results: WebhookDelivery[] = []
    for (const r of rows) {
      const delivered = await deliverWebhookDelivery(r.id, opts)
      if (delivered) results.push(delivered)
    }
    if (opts?.scheduleTimer !== false) {
      scheduleNextRetrySweep(opts?.now ? opts.now() : Date.now(), opts)
    }
    return results
  } catch (err) {
    console.error("[confucius] webhook sweep error", err)
    return []
  }
}

/** Emit an outbound event to all enabled webhooks subscribed to eventType.
 * Never throws or rejects: owner actions must never fail due to webhook errors. */
export async function emitWebhookEvent(
  card: Card,
  eventType: string,
  deps?: WebhookRuntimeDeps,
): Promise<WebhookDelivery[]> {
  try {
    const db = ensureMigrated()
    const nowMs = deps?.now ? deps.now() : Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const rows = db
      .prepare("SELECT id, label, url, secret, events, enabled, created_at FROM webhooks WHERE enabled = 1")
      .all() as WebhookRow[]
    const matching = rows.filter((row) => parseEventsJson(row.events).includes(eventType))

    const createdIds: string[] = []
    const insertStmt = db.prepare(
      `INSERT INTO webhook_deliveries
         (id, webhook_id, event_type, card_id, payload, status, attempts, last_status_code, last_error, next_retry_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', 0, NULL, NULL, ?, ?, ?)`,
    )
    for (const hook of matching) {
      const deliveryId = `whd_${crypto.randomUUID()}`
      const payload = buildWebhookPayload(deliveryId, eventType, card, nowIso)
      insertStmt.run(deliveryId, hook.id, eventType, card.id, JSON.stringify(payload), nowIso, nowIso, nowIso)
      createdIds.push(deliveryId)
    }

    const results: WebhookDelivery[] = []
    for (const id of createdIds) {
      const res = await deliverWebhookDelivery(id, deps)
      if (res) results.push(res)
    }

    // Also sweep any previously scheduled due retries opportunistically.
    await sweepDueWebhookDeliveries(deps)
    return results
  } catch (err) {
    console.error("[confucius] webhook emit failed", err)
    return []
  }
}

/** Send a one-off signed confucius.test delivery to a specific webhook (even if
 * currently disabled) so owners can verify endpoint URL and signature handling. */
export async function sendTestWebhook(webhookId: string, deps?: WebhookRuntimeDeps): Promise<WebhookDelivery> {
  const db = ensureMigrated()
  const hook = db.prepare("SELECT id FROM webhooks WHERE id = ?").get(webhookId) as { id: string } | null
  if (!hook) throw notFound("Webhook not found")

  const nowMs = deps?.now ? deps.now() : Date.now()
  const nowIso = new Date(nowMs).toISOString()
  const deliveryId = `whd_${crypto.randomUUID()}`
  const payload = buildWebhookPayload(deliveryId, "confucius.test", null, nowIso)

  db.prepare(
    `INSERT INTO webhook_deliveries
       (id, webhook_id, event_type, card_id, payload, status, attempts, last_status_code, last_error, next_retry_at, created_at, updated_at)
     VALUES (?, ?, 'confucius.test', NULL, ?, 'pending', 0, NULL, NULL, ?, ?, ?)`,
  ).run(deliveryId, webhookId, JSON.stringify(payload), nowIso, nowIso, nowIso)

  const delivered = await deliverWebhookDelivery(deliveryId, { ...deps, scheduleTimer: false }, {
    maxAttempts: 1,
    allowDisabled: true,
  })
  if (!delivered) throw notFound("Webhook not found")
  return delivered
}
