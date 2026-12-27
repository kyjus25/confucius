// Retry-safe idempotency for mutating writes (POST /api/cards and
// POST /api/cards/{id}/chat, plus their /api/tickets aliases).
//
// Concurrency approach: bun:sqlite is synchronous and single-threaded within
// the JS event loop, and SQLite's BEGIN IMMEDIATE acquires the write lock up
// front (honoring busy_timeout = 5000ms for multi-connection access). Wrapping
// expired-row cleanup + key lookup + write + PK insert inside one IMMEDIATE
// transaction guarantees two simultaneous requests with the same key cannot
// double-create a card, chat message, history entry, or wake/push trigger.
//
// Replay semantics: replays return the exact stored response_json and status
// from the original call with response header `Idempotent-Replay: true`. For
// chat, that stored card snapshot may be stale relative to later card
// mutations; returning the original response verbatim is intentional so
// retries always see the same response and stable chat message id.

import { createHash } from "node:crypto"
import { ensureMigrated } from "./db"
import { badRequest, conflict } from "./errors"
import {
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IDEMPOTENCY_KEY_MIN_LENGTH,
  IDEMPOTENCY_WINDOW_HOURS,
} from "../src/lib/types"

export {
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IDEMPOTENCY_KEY_MIN_LENGTH,
  IDEMPOTENCY_WINDOW_HOURS,
}

export const IDEMPOTENCY_HEADER = "Idempotency-Key"
export const IDEMPOTENT_REPLAY_HEADER = "Idempotent-Replay"
export const IDEMPOTENCY_WINDOW_MS = IDEMPOTENCY_WINDOW_HOURS * 60 * 60 * 1000

export const CARD_CREATE_IDEMPOTENCY_SCOPE = "cards:create"
export const cardChatIdempotencyScope = (cardId: string) => `cards:chat:${cardId}`

// Printable ASCII without spaces: 0x21 ('!') through 0x7E ('~').
const IDEMPOTENCY_KEY_RE = /^[\x21-\x7E]{8,128}$/

/** Validate a supplied Idempotency-Key value (header or body). */
export function validateIdempotencyKey(raw: unknown, source: "header" | "body" = "header"): string {
  const label = source === "header" ? "Idempotency-Key header" : "idempotency_key"
  if (typeof raw !== "string" || !IDEMPOTENCY_KEY_RE.test(raw)) {
    throw badRequest(
      `Invalid ${label}: must be ${IDEMPOTENCY_KEY_MIN_LENGTH}-${IDEMPOTENCY_KEY_MAX_LENGTH} printable ASCII characters with no spaces`,
    )
  }
  return raw
}

/** Extract and validate an optional idempotency key. Header wins if both are
 * present; returns null when neither is supplied (no-key path unchanged). */
export function extractIdempotencyKey(req: Request, body: Record<string, unknown>): string | null {
  const headerVal = req.headers.get("idempotency-key")
  if (headerVal !== null) return validateIdempotencyKey(headerVal, "header")
  if (body.idempotency_key !== undefined && body.idempotency_key !== null) {
    return validateIdempotencyKey(body.idempotency_key, "body")
  }
  return null
}

/** Return a copy of body without the transport-only top-level idempotency_key
 * field so retries switching between header and body hash identically and
 * `idempotency_key` never leaks into card payload fields. */
export function stripIdempotencyKey(body: Record<string, unknown>): Record<string, unknown> {
  if (!("idempotency_key" in body)) return body
  const { idempotency_key: _ignored, ...rest } = body
  return rest
}

/** Deterministic canonical JSON serializer with recursive lexicographical key
 * ordering. Matches JSON.stringify semantics for primitives, arrays, toJSON,
 * and undefined omission while eliminating key-order sensitivity. */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null"
  if (typeof value === "object" && typeof (value as { toJSON?: unknown }).toJSON === "function") {
    return canonicalJson((value as { toJSON: () => unknown }).toJSON())
  }
  if (Array.isArray(value)) {
    const parts = value.map((item) => {
      if (item === undefined || typeof item === "function" || typeof item === "symbol") return "null"
      return canonicalJson(item)
    })
    return `[${parts.join(",")}]`
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record).sort()
    const entries: string[] = []
    for (const k of keys) {
      const v = record[k]
      if (v === undefined || typeof v === "function" || typeof v === "symbol") continue
      entries.push(`${JSON.stringify(k)}:${canonicalJson(v)}`)
    }
    return `{${entries.join(",")}}`
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? JSON.stringify(value) : "null"
  }
  if (typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value)
  }
  return "null"
}

/** SHA-256 hex digest of canonical JSON payload. */
export function hashIdempotencyPayload(payload: unknown): string {
  return createHash("sha256").update(canonicalJson(payload)).digest("hex")
}

interface IdempotencyRow {
  payload_hash: string
  response_json: string
  status: number
  created_at: string
}

export interface IdempotentResult {
  responseJson: string
  status: number
  replay: boolean
}

export interface ExecuteIdempotentOptions<T> {
  principalId: string
  scope: string
  key: string | null
  payload: unknown
  execute: () => T
  status?: number
  nowMs?: number
}

/** Execute a write with optional idempotency-key deduplication.
 * - No key: executes directly with no DB overhead or replay header.
 * - Matching key + same hash within 24h: returns original stored response with
 *   replay=true; `execute` is not called (no duplicate write/history/wake).
 * - Matching key + different hash within 24h: throws 409 Conflict, nothing written.
 * - Expired key (>= 24h old): purged and treated as a fresh operation. */
export function executeIdempotent<T>(opts: ExecuteIdempotentOptions<T>): IdempotentResult {
  const status = opts.status ?? 200
  if (opts.key === null) {
    return { responseJson: JSON.stringify(opts.execute()), status, replay: false }
  }

  const db = ensureMigrated()
  const payloadHash = hashIdempotencyPayload(opts.payload)
  const key = opts.key

  const tx = db.transaction((): IdempotentResult => {
    const nowMs = opts.nowMs ?? Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const cutoffMs = nowMs - IDEMPOTENCY_WINDOW_MS
    const cutoffIso = new Date(cutoffMs).toISOString()

    // Opportunistic cleanup of expired keys on write.
    db.prepare("DELETE FROM idempotency_keys WHERE created_at <= ?").run(cutoffIso)

    const existing = db
      .prepare(
        "SELECT payload_hash, response_json, status, created_at FROM idempotency_keys WHERE principal_id = ? AND scope = ? AND key = ?",
      )
      .get(opts.principalId, opts.scope, key) as IdempotencyRow | null

    if (existing) {
      const createdMs = Date.parse(existing.created_at)
      const isExpired = !Number.isNaN(createdMs) && createdMs <= cutoffMs
      if (isExpired) {
        db.prepare("DELETE FROM idempotency_keys WHERE principal_id = ? AND scope = ? AND key = ?").run(
          opts.principalId,
          opts.scope,
          key,
        )
      } else {
        if (existing.payload_hash !== payloadHash) {
          throw conflict(`Idempotency-Key "${key}" was already used with a different request payload`)
        }
        return {
          responseJson: existing.response_json,
          status: existing.status,
          replay: true,
        }
      }
    }

    const result = opts.execute()
    const responseJson = JSON.stringify(result)
    db.prepare(
      `INSERT INTO idempotency_keys (principal_id, scope, key, payload_hash, response_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(opts.principalId, opts.scope, key, payloadHash, responseJson, status, nowIso)

    return { responseJson, status, replay: false }
  })

  return tx.immediate()
}

export function idempotentJsonResponse(res: IdempotentResult): Response {
  const headers: Record<string, string> = { "content-type": "application/json; charset=utf-8" }
  if (res.replay) headers[IDEMPOTENT_REPLAY_HEADER] = "true"
  return new Response(res.responseJson, { status: res.status, headers })
}

export function clearIdempotencyKeys(): void {
  ensureMigrated().exec("DELETE FROM idempotency_keys")
}
