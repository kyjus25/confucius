// Web Push notification subsystem (VAPID keys, subscription store, notify
// policy, payload builder, and fire-and-forget fan-out).
// Acyclic import graph: db.ts <- push.ts <- service.ts.

import { randomBytes } from "node:crypto"
import {
  chmodSync,
  closeSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { dirname } from "node:path"
import { generateVAPIDKeys, sendNotification, type RequestOptions } from "web-push"
import { ensureMigrated, vapidKeysPath } from "./db"
import { badRequest, conflict } from "./errors"
import type { Card } from "../src/lib/types"

const DEFAULT_VAPID_SUBJECT = "mailto:confucius@example.invalid"
const DEFAULT_TTL_SECONDS = 86_400
const TEST_TTL_SECONDS = 3_600
const SEND_TIMEOUT_MS = 10_000
/** Distinct subscribed devices per instance (single owner). Refreshing an
 * existing endpoint never counts against the cap. */
export const MAX_PUSH_SUBSCRIPTIONS = 20
/** At the cap, subscriptions unseen this long are pruned to make room. */
export const PUSH_SUBSCRIPTION_STALE_MS = 180 * 24 * 60 * 60 * 1000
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

export type PushKind = "card" | "chat" | "follow-up" | "test"

export interface PushNotificationPayload {
  title: string
  body: string
  url: string
  tag: string
  icon: string
  badge: string
  badgeCount: number
  kind: PushKind
  cardId?: string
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

// Payloads are deliberately generic: no card title, summary, change note,
// follow-up text, sender name, or chat message ever leaves for a push
// provider. The notification only says something is waiting; opening it
// loads the card from this instance. The service worker enforces the same
// generic text on display, so even a stale in-flight payload cannot show
// card content.
const GENERIC_PUSH_COPY: Record<PushKind, { title: string; body: string }> = {
  card: {
    title: "Needs your attention",
    body: "A card is waiting in your inbox.",
  },
  chat: {
    title: "New message",
    body: "An agent replied on a card.",
  },
  "follow-up": {
    title: "Follow-up questions",
    body: "An agent needs more from you.",
  },
  test: {
    title: "Push test",
    body: "Push notifications are working on this device.",
  },
}

function genericPayload(kind: PushKind, url: string, tag: string, badgeCount: number, cardId?: string): PushNotificationPayload {
  const { title, body } = GENERIC_PUSH_COPY[kind]
  return {
    title,
    body,
    url,
    tag,
    icon: "/icon-192-v2.png",
    badge: "/badge-96-v2.png",
    badgeCount,
    kind,
    ...(cardId ? { cardId } : {}),
  }
}

export function buildCardPushPayload(
  card: Pick<Card, "id">,
  badgeCount: number,
  opts?: { kind?: "card" | "follow-up" },
): PushNotificationPayload {
  return genericPayload(opts?.kind ?? "card", `/cards/${card.id}`, `card:${card.id}`, badgeCount, card.id)
}

export function buildChatPushPayload(card: Pick<Card, "id">, badgeCount: number): PushNotificationPayload {
  return genericPayload("chat", `/cards/${card.id}`, `card:${card.id}`, badgeCount, card.id)
}

export function buildTestPushPayload(badgeCount: number): PushNotificationPayload {
  return genericPayload("test", "/settings", "confucius:test", badgeCount)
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

export function validateOptionalReplacesEndpoint(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== "string") throw badRequest("replacesEndpoint must be a string")
  const endpoint = raw.trim()
  if (!endpoint) return undefined
  if (endpoint.length > 2048) throw badRequest("replacesEndpoint is too long")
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

interface VapidKeys {
  publicKey: string
  privateKey: string
}

function validVapidPair(publicKey: unknown, privateKey: unknown): VapidKeys | null {
  if (typeof publicKey !== "string" || typeof privateKey !== "string") return null
  if (!isValidVapidKey(publicKey, 65) || !isValidVapidKey(privateKey, 32)) return null
  return { publicKey, privateKey }
}

function readMetaVapidKeys(): VapidKeys | null {
  return validVapidPair(readMeta("vapid_public_key"), readMeta("vapid_private_key"))
}

function deleteMetaVapidKeys(): void {
  const db = ensureMigrated()
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM meta WHERE key IN ('vapid_public_key', 'vapid_private_key')").run()
  })
  tx()
}

type VapidFileState = { state: "absent" } | { state: "valid"; keys: VapidKeys } | { state: "invalid" }

function readVapidKeysFile(path: string): VapidFileState {
  let raw: string
  try {
    raw = readFileSync(path, "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return { state: "absent" }
    return { state: "invalid" }
  }
  let keys: VapidKeys | null = null
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    keys = validVapidPair(parsed?.publicKey, parsed?.privateKey)
  } catch {
    keys = null
  }
  if (!keys) return { state: "invalid" }
  // Tighten permissions on a file an operator created by hand.
  try {
    if ((statSync(path).mode & 0o077) !== 0) chmodSync(path, 0o600)
  } catch {
    console.warn(`[confucius] Could not tighten permissions on VAPID keys file ${path} to 0600`)
  }
  return { state: "valid", keys }
}

/**
 * Atomically persist keys with mode 0600: write a temp file in the same
 * directory, fsync, then link (or rename when repairing) into place so a
 * crash never leaves a torn keys file. Without overwrite, an existing file
 * wins and "exists" is returned, so two processes racing to generate keys
 * converge on one pair instead of rotating each other.
 */
function writeVapidKeysFile(path: string, keys: VapidKeys, overwrite: boolean): "written" | "exists" {
  const dir = dirname(path) || "."
  mkdirSync(dir, { recursive: true })
  const tmp = `${path}.tmp-${process.pid}-${randomBytes(6).toString("hex")}`
  const fd = openSync(tmp, "wx", 0o600)
  try {
    writeFileSync(fd, `${JSON.stringify({ publicKey: keys.publicKey, privateKey: keys.privateKey })}\n`)
    fsyncSync(fd)
  } catch (err) {
    rmSync(tmp, { force: true })
    throw err
  } finally {
    closeSync(fd)
  }
  try {
    if (overwrite) {
      renameSync(tmp, path)
    } else {
      try {
        linkSync(tmp, path)
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "EEXIST") return "exists"
        throw err
      }
    }
  } finally {
    rmSync(tmp, { force: true })
  }
  chmodSync(path, 0o600)
  try {
    const dirFd = openSync(dir, "r")
    try {
      fsyncSync(dirFd)
    } finally {
      closeSync(dirFd)
    }
  } catch {
    // Directory fsync is best-effort (unsupported on some filesystems).
  }
  return "written"
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/**
 * Resolve the stored (non-env) VAPID pair. The keys file is canonical; a
 * pair left in SQLite meta by an older build is migrated to the file with
 * its exact values preserved (rotating would invalidate every existing
 * subscription) and then deleted from meta. Failure handling always
 * prefers preserving the existing pair over generating a new one:
 * - migration write fails: keep using the meta copy, retry next call
 * - keys file unreadable/invalid with a meta copy: repair the file from meta
 * - keys file unreadable/invalid with no meta copy: throw rather than
 *   silently rotate; the operator fixes/removes the file or sets env keys
 * - first generation cannot write the file: fall back to meta so the pair
 *   at least survives restarts, with a warning
 */
function resolveStoredVapidKeys(): VapidKeys {
  const path = vapidKeysPath()
  const file = readVapidKeysFile(path)
  const meta = readMetaVapidKeys()

  if (file.state === "valid") {
    if (meta) {
      if (meta.publicKey !== file.keys.publicKey || meta.privateKey !== file.keys.privateKey) {
        console.warn(
          `[confucius] VAPID keys in SQLite meta differ from ${path}; the file wins and the meta copy is being removed`,
        )
      }
      deleteMetaVapidKeys()
    }
    return file.keys
  }

  if (file.state === "invalid") {
    if (meta) {
      try {
        writeVapidKeysFile(path, meta, true)
        const reread = readVapidKeysFile(path)
        if (reread.state === "valid" && reread.keys.publicKey === meta.publicKey && reread.keys.privateKey === meta.privateKey) {
          deleteMetaVapidKeys()
          console.warn(`[confucius] Repaired unreadable VAPID keys file ${path} from the SQLite meta copy`)
        } else {
          console.warn(
            `[confucius] Repaired VAPID keys file ${path} could not be verified; keeping the SQLite meta copy and retrying on next use`,
          )
        }
      } catch (err) {
        console.warn(
          `[confucius] VAPID keys file ${path} is unreadable and could not be repaired (${errMessage(err)}); using the SQLite meta copy for now`,
        )
      }
      return meta
    }
    throw new Error(
      `VAPID keys file at ${path} is unreadable or invalid. Refusing to generate replacement keys, which would break existing subscriptions. Fix the file, remove it to generate fresh keys (devices must re-enable notifications), or set CONFUCIUS_VAPID_PUBLIC_KEY and CONFUCIUS_VAPID_PRIVATE_KEY.`,
    )
  }

  // No keys file yet.
  if (meta) {
    try {
      const result = writeVapidKeysFile(path, meta, false)
      const reread = readVapidKeysFile(path)
      if (reread.state === "valid" && reread.keys.publicKey === meta.publicKey && reread.keys.privateKey === meta.privateKey) {
        deleteMetaVapidKeys()
        console.log(`[confucius] Migrated VAPID keys from SQLite meta to ${path} (values unchanged)`)
        return meta
      }
      if (result === "exists" && reread.state === "valid") {
        // Another process won the race; its pair is canonical now.
        deleteMetaVapidKeys()
        return reread.keys
      }
      console.warn(
        `[confucius] VAPID keys migration to ${path} could not be verified; keeping the SQLite meta copy and retrying on next use`,
      )
      return meta
    } catch (err) {
      console.warn(
        `[confucius] Could not migrate VAPID keys from SQLite meta to ${path} (${errMessage(err)}); using the meta copy for now and retrying on next use`,
      )
      return meta
    }
  }

  const generated = generateVAPIDKeys()
  let result: "written" | "exists"
  try {
    result = writeVapidKeysFile(path, generated, false)
  } catch (err) {
    console.warn(
      `[confucius] Could not write VAPID keys file ${path} (${errMessage(err)}); storing generated keys in SQLite meta as a fallback so they survive restarts`,
    )
    const db = ensureMigrated()
    const tx = db.transaction(() => {
      writeMeta("vapid_public_key", generated.publicKey)
      writeMeta("vapid_private_key", generated.privateKey)
    })
    tx()
    return generated
  }
  if (result === "exists") {
    const reread = readVapidKeysFile(path)
    if (reread.state === "valid") return reread.keys
    throw new Error(`VAPID keys file at ${path} appeared during generation but is unreadable or invalid`)
  }
  return generated
}

function getVapidConfig(): VapidConfig {
  const envPub = process.env.CONFUCIUS_VAPID_PUBLIC_KEY?.trim()
  const envPriv = process.env.CONFUCIUS_VAPID_PRIVATE_KEY?.trim()
  const envSub = process.env.CONFUCIUS_VAPID_SUBJECT?.trim()

  let keys: VapidKeys | null = null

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
      keys = { publicKey: envPub, privateKey: envPriv }
      // An identical meta copy is redundant secret material; drop it. A
      // differing meta pair stays as the fallback if the env pair is
      // later removed.
      const meta = readMetaVapidKeys()
      if (meta && meta.publicKey === keys.publicKey && meta.privateKey === keys.privateKey) {
        deleteMetaVapidKeys()
      }
    }
  }

  if (!keys) keys = resolveStoredVapidKeys()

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

  return { publicKey: keys.publicKey, privateKey: keys.privateKey, subject }
}

/**
 * Derive the VAPID subject from the request origin once and persist it.
 * Later subscriptions from another origin must not flip the subject for
 * every device; an invalid stored value is repaired, a valid one is kept.
 * CONFUCIUS_VAPID_SUBJECT overrides derivation entirely.
 */
export function recordVapidSubjectFromRequest(req: Request): void {
  const envSub = process.env.CONFUCIUS_VAPID_SUBJECT?.trim()
  if (envSub) {
    if (normalizeVapidSubject(envSub)) return
    console.warn(
      "[confucius] Ignoring invalid CONFUCIUS_VAPID_SUBJECT; deriving VAPID subject from request origin",
    )
  }
  const storedSub = readMeta("vapid_subject")
  if (storedSub && normalizeVapidSubject(storedSub)) return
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

/**
 * Register or refresh a subscription. Distinct endpoints are capped at
 * MAX_PUSH_SUBSCRIPTIONS; refreshing a known endpoint or atomically
 * replacing an old one (replacesEndpoint) always works. At the cap,
 * subscriptions unseen for PUSH_SUBSCRIPTION_STALE_MS are pruned first
 * (a quiet device is only evicted under cap pressure, never just for
 * age). Still full after pruning: 409, and the owner disables an old
 * device to make room. Dead endpoints are also pruned on 404/410 at send.
 */
export function upsertPushSubscription(
  sub: PushSubscriptionInput,
  userAgent: string,
  opts?: { replacesEndpoint?: string },
): void {
  const db = ensureMigrated()
  const now = new Date()
  const nowIso = now.toISOString()
  const replacesEndpoint = opts?.replacesEndpoint?.trim() || undefined
  const tx = db.transaction(() => {
    if (replacesEndpoint && replacesEndpoint !== sub.endpoint) {
      db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(replacesEndpoint)
    }
    const existing = db.prepare("SELECT 1 FROM push_subscriptions WHERE endpoint = ?").get(sub.endpoint)
    if (!existing && countPushSubscriptions() >= MAX_PUSH_SUBSCRIPTIONS) {
      const cutoff = new Date(now.getTime() - PUSH_SUBSCRIPTION_STALE_MS).toISOString()
      db.prepare("DELETE FROM push_subscriptions WHERE last_seen_at < ?").run(cutoff)
      if (countPushSubscriptions() >= MAX_PUSH_SUBSCRIPTIONS) {
        throw conflict(
          `Too many subscribed devices (${MAX_PUSH_SUBSCRIPTIONS} max). Disable notifications on an old device, then try again.`,
        )
      }
    }
    db.prepare(
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, user_agent, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         user_agent = excluded.user_agent,
         last_seen_at = excluded.last_seen_at`,
    ).run(sub.endpoint, sub.keys.p256dh, sub.keys.auth, userAgent.slice(0, 300), nowIso, nowIso)
  })
  tx()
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
        try {
          ensureMigrated()
            .prepare("UPDATE push_subscriptions SET last_seen_at = ? WHERE endpoint = ?")
            .run(new Date().toISOString(), row.endpoint)
        } catch {
          // Best-effort freshness update; never fail a completed push send.
        }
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
export function scheduleCardPush(card: Card, opts?: { kind?: "card" | "follow-up"; sender?: PushSender }): void {
  try {
    if (countPushSubscriptions() === 0) return
    const payload = buildCardPushPayload(card, openInboxBadgeCount(), opts)
    void sendPushToAll(payload, { urgency: pushUrgencyFor(card.urgency), sender: opts?.sender }).catch((err) => {
      console.error("[confucius] push dispatch error:", err instanceof Error ? err.message : String(err))
    })
  } catch (err) {
    console.error("[confucius] push schedule error:", err instanceof Error ? err.message : String(err))
  }
}

/** Fire-and-forget chat notification from an agent. */
export function scheduleChatPush(card: Card): void {
  try {
    if (countPushSubscriptions() === 0) return
    const payload = buildChatPushPayload(card, openInboxBadgeCount())
    void sendPushToAll(payload, { urgency: pushUrgencyFor(card.urgency) }).catch((err) => {
      console.error("[confucius] chat push dispatch error:", err instanceof Error ? err.message : String(err))
    })
  } catch (err) {
    console.error("[confucius] chat push schedule error:", err instanceof Error ? err.message : String(err))
  }
}
