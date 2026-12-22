// Web Push notification subsystem (VAPID keys, subscription store, notify
// policy, payload builder, and fire-and-forget fan-out).
// Acyclic import graph: db.ts <- push.ts <- service.ts.

import { generateVAPIDKeys, sendNotification, type RequestOptions } from "web-push"
import { ensureMigrated } from "./db"
import { badRequest, conflict } from "./errors"
import type { Card } from "../src/lib/types"

const DEFAULT_VAPID_SUBJECT = "mailto:confucius@example.invalid"
const DEFAULT_TTL_SECONDS = 86_400
const TEST_TTL_SECONDS = 3_600
const SEND_TIMEOUT_MS = 10_000
const BASE64_KEY_RE = /^[A-Za-z0-9+/_-]+={0,2}$/
const UNPADDED_BASE64URL_RE = /^[A-Za-z0-9_-]+$/
const EMAIL_LOCAL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/
const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const TLD_RE = /^[a-z]{2,}$/

const INBOX_INTENTS = new Set<Card["intent"]>(["decide", "act", "know"])
const TERMINAL_STATUSES = new Set<Card["status"]>(["done", "dismissed", "resolved", "withdrawn", "acknowledged"])

export interface PushSubscriptionInput {
  endpoint: string
  keys: {
    p256dh: string
    auth: string
  }
}

export interface StoredPushSubscription {
  endpoint: string
  p256dh: string
  auth: string
  user_agent: string
  created_at: string
  last_seen_at: string
}

export interface PushNotificationPayload {
  title: string
  body: string
  url: string
  tag: string
  icon: string
  badge: string
  badgeCount: number
}

export interface PushSendResult {
  sent: number
  failed: number
  pruned: number
}

interface VapidConfig {
  publicKey: string
  privateKey: string
  subject: string
}

// ---------------------------------------------------------------------------
// Pure notify policy (unit-tested directly)
// ---------------------------------------------------------------------------

export const isInboxIntent = (intent: Card["intent"]): boolean => INBOX_INTENTS.has(intent)
export const isTerminalStatus = (status: Card["status"]): boolean => TERMINAL_STATUSES.has(status)

/** Notify on new open decide/act/know cards; track/note cards stay silent. */
export function shouldNotifyCardCreate(card: Pick<Card, "intent" | "status">): boolean {
  return card.status === "open" && isInboxIntent(card.intent)
}

/** Notify on update only when the resulting card is open with inbox intent
 * and either woke from snoozed, escalated to urgent from a lower urgency,
 * or entered decide/act/know from track/note. Routine in-place updates and
 * non-open or track/note cards stay silent. */
export function shouldNotifyCardUpdate(
  prev: Pick<Card, "intent" | "status" | "urgency">,
  next: Pick<Card, "intent" | "status" | "urgency">,
): boolean {
  if (!isInboxIntent(next.intent) || next.status !== "open") return false
  if (prev.status === "snoozed") return true
  if (prev.urgency !== "urgent" && next.urgency === "urgent") return true
  if (!isInboxIntent(prev.intent)) return true
  return false
}

/** Follow-up questions reopen a responded inbox card; track/note and terminal cards stay silent. */
export function shouldNotifyFollowUp(card: Pick<Card, "intent" | "status">): boolean {
  return isInboxIntent(card.intent) && !isTerminalStatus(card.status)
}

/** Agent chat (owning or cross-agent suggestion) on a non-terminal inbox card
 * notifies; owner chat and track/note cards stay silent. */
export function shouldNotifyChat(card: Pick<Card, "intent" | "status">, senderRole: "owner" | "agent"): boolean {
  return senderRole === "agent" && isInboxIntent(card.intent) && !isTerminalStatus(card.status)
}

// ---------------------------------------------------------------------------
// Pure payload & validation helpers
// ---------------------------------------------------------------------------

export function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim()
  if (clean.length <= maxLen) return clean
  if (maxLen <= 3) return clean.slice(0, maxLen)
  return `${clean.slice(0, maxLen - 3).trimEnd()}...`
}

export function pushUrgencyFor(urgency: Card["urgency"]): "high" | "normal" {
  return urgency === "urgent" ? "high" : "normal"
}

export function buildCardPushPayload(
  card: Pick<Card, "id" | "title" | "short_title" | "summary" | "change_note">,
  badgeCount: number,
  opts?: { bodyOverride?: string },
): PushNotificationPayload {
  const title = truncateText(card.short_title?.trim() || card.title || "Confucius", 80)
  const rawBody = opts?.bodyOverride?.trim() || card.change_note?.trim() || card.summary || ""
  return {
    title,
    body: truncateText(rawBody, 160),
    url: `/cards/${card.id}`,
    tag: `card:${card.id}`,
    icon: "/icon-192.png",
    badge: "/badge-96.png",
    badgeCount,
  }
}

export function buildChatPushPayload(
  card: Pick<Card, "id" | "title" | "short_title">,
  senderName: string,
  messageBody: string,
  hasAttachments: boolean,
  badgeCount: number,
): PushNotificationPayload {
  const title = truncateText(card.short_title?.trim() || card.title || "Confucius", 80)
  const text = messageBody.trim()
    ? `${senderName}: ${messageBody.trim()}`
    : hasAttachments
      ? `${senderName} sent an attachment`
      : `${senderName} sent a message`
  return {
    title,
    body: truncateText(text, 160),
    url: `/cards/${card.id}`,
    tag: `card:${card.id}`,
    icon: "/icon-192.png",
    badge: "/badge-96.png",
    badgeCount,
  }
}

export function buildTestPushPayload(badgeCount: number): PushNotificationPayload {
  return {
    title: "Confucius",
    body: "Push notifications are working on this device.",
    url: "/settings",
    tag: "confucius:test",
    icon: "/icon-192.png",
    badge: "/badge-96.png",
    badgeCount,
  }
}

function decodeBase64KeyBytes(value: string): Uint8Array | null {
  if (!value || value.length > 512 || !BASE64_KEY_RE.test(value)) return null
  const hasStdChars = /[+/]/.test(value)
  const hasUrlChars = /[-_]/.test(value)
  if (hasStdChars && hasUrlChars) return null
  const unpadded = value.replace(/=+$/, "")
  const padLen = value.length - unpadded.length
  if (padLen > 0 && value.length % 4 !== 0) return null
  if (unpadded.length % 4 === 1) return null
  const std = unpadded.replace(/-/g, "+").replace(/_/g, "/")
  return Buffer.from(std, "base64")
}

export function isValidVapidKey(value: string, expectedBytes: number): boolean {
  if (!UNPADDED_BASE64URL_RE.test(value) || value.length % 4 === 1) return false
  const buf = Buffer.from(value, "base64url")
  return buf.length === expectedBytes && buf.toString("base64url") === value
}

export function validatePushSubscription(raw: unknown): PushSubscriptionInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw badRequest("subscription must be an object with endpoint and keys")
  }
  const obj = raw as Record<string, unknown>
  const endpoint = typeof obj.endpoint === "string" ? obj.endpoint.trim() : ""
  if (!endpoint || endpoint.length > 2048) {
    throw badRequest("subscription.endpoint must be a valid https URL")
  }
  let parsed: URL
  try {
    parsed = new URL(endpoint)
  } catch {
    throw badRequest("subscription.endpoint must be a valid https URL")
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) {
    throw badRequest("subscription.endpoint must be a valid https URL")
  }

  const keys = obj.keys
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) {
    throw badRequest("subscription.keys must include p256dh and auth")
  }
  const k = keys as Record<string, unknown>
  const p256dh = typeof k.p256dh === "string" ? k.p256dh.trim() : ""
  const auth = typeof k.auth === "string" ? k.auth.trim() : ""
  const p256dhBytes = decodeBase64KeyBytes(p256dh)
  const authBytes = decodeBase64KeyBytes(auth)
  if (!p256dhBytes || !authBytes) {
    throw badRequest("subscription.keys.p256dh and subscription.keys.auth must be non-empty base64 strings")
  }
  if (p256dhBytes.length !== 65) {
    throw badRequest("subscription.keys.p256dh must decode to 65 bytes")
  }
  if (authBytes.length < 16) {
    throw badRequest("subscription.keys.auth must decode to at least 16 bytes")
  }
  return { endpoint, keys: { p256dh, auth } }
}

export function validateEndpointForDelete(raw: unknown): string {
  const endpoint = typeof raw === "string" ? raw.trim() : ""
  if (!endpoint) throw badRequest("endpoint is required")
  return endpoint
}

function normalizeHttpsVapidSubject(candidate: string): string | null {
  try {
    const u = new URL(candidate)
    if (u.protocol !== "https:") return null
    if (u.username || u.password) return null
    const h = u.hostname.toLowerCase().replace(/\.$/, "")
    // Reject loopback, unspecified, and local-only hostnames in VAPID JWT sub claims.
    if (
      !h ||
      h === "localhost" ||
      h.endsWith(".localhost") ||
      h === "127.0.0.1" ||
      h === "0.0.0.0" ||
      h === "::1" ||
      h === "[::1]" ||
      h === "::" ||
      h === "[::]"
    ) {
      return null
    }
    return u.origin && u.origin !== "null" ? u.origin : null
  } catch {
    return null
  }
}

function normalizeMailtoVapidSubject(candidate: string): string | null {
  try {
    const u = new URL(candidate)
    if (u.protocol !== "mailto:" || u.search || u.hash) return null
    const addr = u.pathname.trim()
    const parts = addr.split("@")
    if (parts.length !== 2) return null
    const [local, rawDomain] = parts
    if (!local || local.length > 64 || !EMAIL_LOCAL_RE.test(local)) return null
    if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return null
    const domain = rawDomain.toLowerCase()
    if (!domain || domain.length > 253 || !domain.includes(".")) return null
    if (domain === "localhost" || domain.endsWith(".localhost")) return null
    if (domain === "invalid" || domain.endsWith(".invalid")) return null
    const labels = domain.split(".")
    if (labels.some((label) => !DNS_LABEL_RE.test(label))) return null
    if (!TLD_RE.test(labels[labels.length - 1])) return null
    return `mailto:${local}@${domain}`
  } catch {
    return null
  }
}

export function normalizeVapidSubject(subject: string): string | null {
  const trimmed = subject.trim()
  if (!trimmed) return null
  return normalizeHttpsVapidSubject(trimmed) ?? normalizeMailtoVapidSubject(trimmed)
}

export function isValidVapidSubject(subject: string): boolean {
  return normalizeVapidSubject(subject) !== null
}

export function deriveVapidSubjectFromRequest(req: Request): string | null {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase()
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))?.split(",")[0]?.trim()
  if (proto === "https" && host) {
    const normalized = normalizeHttpsVapidSubject(`https://${host}`)
    if (normalized) return normalized
  }
  const fromUrl = normalizeHttpsVapidSubject(req.url)
  if (fromUrl) return fromUrl
  const origin = req.headers.get("origin")?.trim()
  if (origin) {
    const fromOrigin = normalizeHttpsVapidSubject(origin)
    if (fromOrigin) return fromOrigin
  }
  return null
}

// ---------------------------------------------------------------------------
// VAPID keys & subscription persistence
// ---------------------------------------------------------------------------

function readMeta(key: string): string | null {
  const row = ensureMigrated().prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | null
  return row?.value ?? null
}

function writeMeta(key: string, value: string): void {
  ensureMigrated()
    .prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(key, value)
}

function getVapidConfig(): VapidConfig {
  const envPub = process.env.CONFUCIUS_VAPID_PUBLIC_KEY?.trim()
  const envPriv = process.env.CONFUCIUS_VAPID_PRIVATE_KEY?.trim()
  const envSub = process.env.CONFUCIUS_VAPID_SUBJECT?.trim()

  let publicKey = ""
  let privateKey = ""

  if (envPub || envPriv) {
    if (!envPub || !envPriv) {
      console.warn(
        "[confucius] Ignoring partial VAPID env key pair (both CONFUCIUS_VAPID_PUBLIC_KEY and CONFUCIUS_VAPID_PRIVATE_KEY are required); falling back to stored/generated keys",
      )
    } else if (!isValidVapidKey(envPub, 65) || !isValidVapidKey(envPriv, 32)) {
      console.warn(
        "[confucius] Ignoring malformed VAPID env key pair (expected unpadded base64url 65-byte public and 32-byte private keys); falling back to stored/generated keys",
      )
    } else {
      publicKey = envPub
      privateKey = envPriv
    }
  }

  if (!publicKey || !privateKey) {
    const storedPub = readMeta("vapid_public_key")
    const storedPriv = readMeta("vapid_private_key")
    if (storedPub && storedPriv && isValidVapidKey(storedPub, 65) && isValidVapidKey(storedPriv, 32)) {
      publicKey = storedPub
      privateKey = storedPriv
    } else {
      const generated = generateVAPIDKeys()
      const db = ensureMigrated()
      const tx = db.transaction(() => {
        writeMeta("vapid_public_key", generated.publicKey)
        writeMeta("vapid_private_key", generated.privateKey)
      })
      tx()
      publicKey = generated.publicKey
      privateKey = generated.privateKey
    }
  }

  let subject = DEFAULT_VAPID_SUBJECT
  const normalizedEnvSub = envSub ? normalizeVapidSubject(envSub) : null
  if (envSub && !normalizedEnvSub) {
    console.warn(
      "[confucius] Ignoring invalid CONFUCIUS_VAPID_SUBJECT; expected a valid https:// origin or mailto: address",
    )
  }
  if (normalizedEnvSub) {
    subject = normalizedEnvSub
  } else {
    const storedSub = readMeta("vapid_subject")
    const normalizedStoredSub = storedSub ? normalizeVapidSubject(storedSub) : null
    if (normalizedStoredSub) subject = normalizedStoredSub
  }

  return { publicKey, privateKey, subject }
}

export function recordVapidSubjectFromRequest(req: Request): void {
  const envSub = process.env.CONFUCIUS_VAPID_SUBJECT?.trim()
  if (envSub) {
    if (normalizeVapidSubject(envSub)) return
    console.warn(
      "[confucius] Ignoring invalid CONFUCIUS_VAPID_SUBJECT; deriving VAPID subject from request origin",
    )
  }
  const origin = deriveVapidSubjectFromRequest(req)
  if (origin) writeMeta("vapid_subject", origin)
}

export function countPushSubscriptions(): number {
  const row = ensureMigrated().prepare("SELECT COUNT(*) AS n FROM push_subscriptions").get() as { n: number }
  return row.n
}

export function getPushConfig(): { publicKey: string; subscriptionCount: number } {
  const { publicKey } = getVapidConfig()
  return { publicKey, subscriptionCount: countPushSubscriptions() }
}

export function upsertPushSubscription(sub: PushSubscriptionInput, userAgent: string): void {
  const now = new Date().toISOString()
  ensureMigrated()
    .prepare(
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, user_agent, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         user_agent = excluded.user_agent,
         last_seen_at = excluded.last_seen_at`,
    )
    .run(sub.endpoint, sub.keys.p256dh, sub.keys.auth, userAgent.slice(0, 300), now, now)
}

export function deletePushSubscription(endpoint: string): boolean {
  return ensureMigrated().prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint).changes > 0
}

export function listPushSubscriptions(): StoredPushSubscription[] {
  return ensureMigrated()
    .prepare("SELECT endpoint, p256dh, auth, user_agent, created_at, last_seen_at FROM push_subscriptions ORDER BY created_at")
    .all() as StoredPushSubscription[]
}

export function openInboxBadgeCount(): number {
  const row = ensureMigrated()
    .prepare("SELECT COUNT(*) AS n FROM cards WHERE status = 'open' AND intent IN ('decide', 'act', 'know')")
    .get() as { n: number }
  return row.n
}

// ---------------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------------

export type PushSender = (
  subscription: PushSubscriptionInput,
  payload: string,
  options: RequestOptions,
) => Promise<unknown>

export async function sendPushToAll(
  payload: PushNotificationPayload,
  opts?: { urgency?: "high" | "normal"; ttl?: number; sender?: PushSender },
): Promise<PushSendResult> {
  const subs = listPushSubscriptions()
  if (subs.length === 0) return { sent: 0, failed: 0, pruned: 0 }

  const vapid = getVapidConfig()
  const sender = opts?.sender ?? sendNotification
  const body = JSON.stringify(payload)
  const reqOpts: RequestOptions = {
    vapidDetails: {
      subject: vapid.subject,
      publicKey: vapid.publicKey,
      privateKey: vapid.privateKey,
    },
    TTL: opts?.ttl ?? DEFAULT_TTL_SECONDS,
    urgency: opts?.urgency ?? "normal",
    timeout: SEND_TIMEOUT_MS,
  }

  let sent = 0
  let failed = 0
  let pruned = 0

  await Promise.all(
    subs.map(async (row) => {
      try {
        await sender(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          body,
          reqOpts,
        )
        sent++
      } catch (err: unknown) {
        const statusCode = typeof err === "object" && err !== null && "statusCode" in err ? Number((err as { statusCode?: unknown }).statusCode) : undefined
        if (statusCode === 404 || statusCode === 410) {
          deletePushSubscription(row.endpoint)
          pruned++
          return
        }
        failed++
        const msg = err instanceof Error ? err.message : String(err)
        let host = "unknown"
        try { host = new URL(row.endpoint).host } catch {}
        console.error(`[confucius] push send failed (${statusCode ?? "error"}, ${host}): ${msg}`)
      }
    }),
  )

  return { sent, failed, pruned }
}

export async function sendTestPush(): Promise<PushSendResult> {
  if (countPushSubscriptions() === 0) {
    throw conflict("No devices are subscribed to notifications yet")
  }
  return sendPushToAll(buildTestPushPayload(openInboxBadgeCount()), {
    urgency: "high",
    ttl: TEST_TTL_SECONDS,
  })
}

/** Fire-and-forget card notification: never blocks or throws into mutations. */
export function scheduleCardPush(card: Card, opts?: { bodyOverride?: string }): void {
  try {
    if (countPushSubscriptions() === 0) return
    const payload = buildCardPushPayload(card, openInboxBadgeCount(), opts)
    void sendPushToAll(payload, { urgency: pushUrgencyFor(card.urgency) }).catch((err) => {
      console.error("[confucius] push dispatch error:", err instanceof Error ? err.message : String(err))
    })
  } catch (err) {
    console.error("[confucius] push schedule error:", err instanceof Error ? err.message : String(err))
  }
}

/** Fire-and-forget chat notification from an agent. */
export function scheduleChatPush(card: Card, senderName: string, messageBody: string, hasAttachments: boolean): void {
  try {
    if (countPushSubscriptions() === 0) return
    const payload = buildChatPushPayload(card, senderName, messageBody, hasAttachments, openInboxBadgeCount())
    void sendPushToAll(payload, { urgency: pushUrgencyFor(card.urgency) }).catch((err) => {
      console.error("[confucius] chat push dispatch error:", err instanceof Error ? err.message : String(err))
    })
  } catch (err) {
    console.error("[confucius] chat push schedule error:", err instanceof Error ? err.message : String(err))
  }
}
