// Owner-only backup export and safe restore (JSON + SQLite).
//
// Security & safety design:
// - JSON exports exclude all secrets: api_keys, agents.wake_token,
//   webhooks.secret, enrollment_tokens, wake_targets, push_subscriptions, and
//   vapid-keys.json. Agents must re-enroll or rotate keys after a JSON restore,
//   and restored webhooks receive fresh secrets in disabled state until rotated.
// - SQLite exports use VACUUM INTO for a consistent snapshot. They DO contain
//   database secrets (API key hashes, wake secrets, webhook signing secrets,
//   push subscriptions, etc.) and do NOT contain on-disk files
//   (vapid-keys.json, attachments, avatars).
// - Two-step import: dry-run validates compatibility and returns a stateless
//   HMAC confirm_token bound to SHA-256(payload) + format with a 10m TTL.
//   Dry-run writes nothing to the DB or filesystem.
// - Real import supports mode="replace" only in v1 (merge is out of scope).
// - Before any replace, an automatic rollback snapshot is created at
//   $DATA_DIR/backups/pre-import-<timestamp>.sqlite (keeping the latest 3).
// - JSON restore runs inside a single SQLite transaction with foreign keys ON,
//   preserves all IDs and the current instance's owner API key(s) so the owner
//   is never locked out, stages attachments with path-traversal sanitization,
//   and rolls back cleanly on any error.
// - SQLite restore validates the upload, checkpoints & closes the cached handle,
//   clears stale -wal/-shm sidecars, atomically swaps the DB file, and reopens
//   via ensureMigrated() so hot reload works without restart (restart_required: false).
//   Any post-close failure restores the original DB from the rollback snapshot.

import { Database } from "bun:sqlite"
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path"
import {
  BACKUP_CONFIRM_TTL_MS,
  BACKUP_FORMAT,
  BACKUP_JSON_EXCLUDED_SECRETS,
  BACKUP_MAX_ATTACHMENT_FILE_BYTES,
  BACKUP_MAX_ATTACHMENT_TOTAL_BYTES,
  BACKUP_MAX_IMPORT_BYTES,
  BACKUP_ROLLBACK_KEEP,
  BACKUP_VERSION,
  type BackupAgentRow,
  type BackupAttachmentRow,
  type BackupBlockSubmissionRow,
  type BackupCalendarEventRow,
  type BackupCardHistoryRow,
  type BackupCardRow,
  type BackupChatRow,
  type BackupCounts,
  type BackupDryRunResult,
  type BackupFormat,
  type BackupImportResult,
  type BackupJsonEnvelope,
  type BackupResponseRow,
  type BackupSkippedAttachment,
  type BackupUserRow,
  type BackupWebhookDeliveryRow,
  type BackupWebhookRow,
} from "../src/lib/types"
import { backupsDir, closeDb, dataDir, DB_SCHEMA_VERSION, dbPath, ensureMigrated } from "./db"
import { ApiError, badRequest, conflict, payloadTooLarge } from "./errors"
import { publishLive } from "./events"
import { backfillSearchIndex, populateSearchIndex } from "./search-index"
import { attachmentsDir } from "./service"
import { generateWebhookSecret, scheduleNextRetrySweep } from "./webhooks"

const SQLITE_MAGIC = new TextEncoder().encode("SQLite format 3\0")
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/
const PENDING_ATTACHMENT_SWAP_KEY = "pending_attachment_swap"
const SAFE_SWAP_DIR_RE = /^\.attachments-(?:restore|prev)-[a-f0-9]+$/

interface PendingAttachmentSwap {
  stageDir: string | null
  prevDir: string
  hasStage: boolean
}

export type AttachmentSwapStep =
  | "before_move_live"
  | "after_move_live"
  | "after_move_stage"
  | "after_clear_meta"
  | "before_remove_prev"

export interface BackupImportHooks {
  /** Optional seam for tests: called at named filesystem swap milestones. */
  onAttachmentSwapStep?: (step: AttachmentSwapStep) => void
}

export interface AttachmentReconcileResult {
  action: "none" | "completed_swap" | "restored_prev" | "cleaned"
  removed: string[]
  restoredPrev: boolean
}

const g = globalThis as typeof globalThis & {
  __confuciusBackupHmacSecret?: Buffer
  __confuciusBackupImportBusy?: boolean
  __confuciusBackupSnapSeq?: number
}

function hmacSecret(): Buffer {
  const envSecret = process.env.CONFUCIUS_BACKUP_SECRET?.trim()
  if (envSecret) return createHash("sha256").update(envSecret).digest()
  if (!g.__confuciusBackupHmacSecret) {
    g.__confuciusBackupHmacSecret = randomBytes(32)
  }
  return g.__confuciusBackupHmacSecret
}

export function hashBackupPayload(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex")
}

export function mintConfirmToken(
  format: BackupFormat,
  payloadHash: string,
  nowMs = Date.now(),
): { token: string; expiresAt: string } {
  const expiresAtMs = nowMs + BACKUP_CONFIRM_TTL_MS
  const sig = createHmac("sha256", hmacSecret())
    .update(`v1:${format}:${payloadHash}:${expiresAtMs}`)
    .digest("base64url")
  return {
    token: `bkp_${expiresAtMs}_${sig}`,
    expiresAt: new Date(expiresAtMs).toISOString(),
  }
}

export function verifyConfirmToken(
  token: string | undefined | null,
  format: BackupFormat,
  payloadHash: string,
  nowMs = Date.now(),
): void {
  const raw = token?.trim()
  if (!raw) {
    throw badRequest("Confirm token is required. Run a dry-run first and pass confirm_token.")
  }
  const m = /^bkp_(\d+)_([A-Za-z0-9_-]+)$/.exec(raw)
  if (!m) throw badRequest("Invalid confirm token")
  const expiresAtMs = Number(m[1])
  if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= 0) {
    throw badRequest("Invalid confirm token")
  }
  const expected = createHmac("sha256", hmacSecret())
    .update(`v1:${format}:${payloadHash}:${expiresAtMs}`)
    .digest("base64url")
  const actualBuf = Buffer.from(m[2], "utf8")
  const expectedBuf = Buffer.from(expected, "utf8")
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    throw badRequest("Confirm token does not match this backup payload")
  }
  if (nowMs > expiresAtMs) {
    throw badRequest("Confirm token has expired. Run a dry-run again.")
  }
}

export function backupFilename(format: BackupFormat, now = new Date()): string {
  const date = now.toISOString().slice(0, 10)
  return `confucius-backup-${date}.${format === "sqlite" ? "sqlite" : "json"}`
}

export function detectBackupFormat(bytes: Uint8Array): BackupFormat {
  if (bytes.length === 0) throw badRequest("Backup payload is empty")
  if (bytes.length > BACKUP_MAX_IMPORT_BYTES) {
    throw payloadTooLarge(`Backup exceeds the ${Math.round(BACKUP_MAX_IMPORT_BYTES / (1024 * 1024))} MB size limit`)
  }
  if (bytes.length >= SQLITE_MAGIC.length) {
    let isSqlite = true
    for (let i = 0; i < SQLITE_MAGIC.length; i++) {
      if (bytes[i] !== SQLITE_MAGIC[i]) {
        isSqlite = false
        break
      }
    }
    if (isSqlite) return "sqlite"
  }
  // Skip optional UTF-8 BOM and leading ASCII whitespace.
  let i = 0
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) {
    i++
  }
  if (i < bytes.length && bytes[i] === 0x7b /* '{' */) return "json"
  throw badRequest("Unsupported backup format: expected a Confucius JSON backup or SQLite database")
}

// ---------------------------------------------------------------------------
// Path traversal protection & attachment name sanitization
// ---------------------------------------------------------------------------

/** Sanitize an attachment display name: removes path separators, traversal
 * segments, control characters, and leading dots. */
export function sanitizeAttachmentName(raw: string): string {
  const cleaned = raw.replace(/[\x00-\x1f\x7f]/g, "").replace(/\\/g, "/")
  const parts = cleaned
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "." && s !== "..")
  const base = (parts[parts.length - 1] ?? "")
    .replace(/\.{2,}/g, "_")
    .replace(/^\.+/, "")
    .replace(/[^A-Za-z0-9._ -]+/g, "_")
    .trim()
    .slice(0, 120)
  return base || "file"
}

function sanitizeDiskSegment(raw: string, fallback: string, maxLen = 80): string {
  const cleaned = raw.replace(/[\x00-\x1f\x7f]/g, "").replace(/\\/g, "/")
  const parts = cleaned
    .split("/")
    .filter((s) => s.length > 0 && s !== "." && s !== "..")
  const seg = (parts[parts.length - 1] ?? "")
    .replace(/\.{2,}/g, "_")
    .replace(/^\.+/, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .slice(0, maxLen)
  return seg || fallback
}

/** Build a storage path strictly contained within `rootDir`. Throws 400 if
 * resolution ever escapes `rootDir`. */
export function resolveSafeAttachmentPath(rootDir: string, cardId: string | null, attId: string, name: string): string {
  const root = resolve(rootDir)
  const folder = cardId ? sanitizeDiskSegment(cardId, "card", 80) : "standalone"
  const safeId = sanitizeDiskSegment(attId, "att", 64)
  const safeFile = sanitizeDiskSegment(sanitizeAttachmentName(name), "file", 100)
  const target = resolve(root, folder, `${safeId}-${safeFile}`)
  const rel = relative(root, target)
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw badRequest("Invalid attachment path")
  }
  return target
}

function formatBytesLabel(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

// ---------------------------------------------------------------------------
// Export: JSON & SQLite
// ---------------------------------------------------------------------------

export interface ExportJsonOptions {
  maxFileBytes?: number
  maxTotalBytes?: number
  now?: Date
}

/** Build the versioned JSON backup envelope. Excludes all secrets. */
export function exportJsonBackup(opts: ExportJsonOptions = {}): BackupJsonEnvelope {
  const db = ensureMigrated()
  const maxFileBytes = opts.maxFileBytes ?? BACKUP_MAX_ATTACHMENT_FILE_BYTES
  const maxTotalBytes = opts.maxTotalBytes ?? BACKUP_MAX_ATTACHMENT_TOTAL_BYTES
  const exportedAt = (opts.now ?? new Date()).toISOString()

  const users = db
    .prepare("SELECT id, first_name, last_name, created_at FROM users ORDER BY id")
    .all() as BackupUserRow[]

  // Explicitly omit key_prefix, pfp_path, and wake_token (secret).
  const agents = db
    .prepare("SELECT id, name, description, owner, wake_url, last_seen, created_at FROM agents ORDER BY id")
    .all() as BackupAgentRow[]

  const cards = db
    .prepare(
      `SELECT id, schema_version, created_at, updated_at, expires_at, deadline,
              source_agent, intent, title, short_title, summary, recommendation,
              waiting_on, urgency, tags, status, snoozed_until, dedupe_key,
              change_note, links, relates_to, relations, dashboard, components, questions, provenance,
              history_summary, resolution
         FROM cards ORDER BY created_at, id`,
    )
    .all() as BackupCardRow[]

  const cardHistory = db
    .prepare("SELECT id, card_id, at, who, kind, note FROM card_history ORDER BY id")
    .all() as BackupCardHistoryRow[]

  const calendarEvents = db
    .prepare(
      "SELECT id, card_id, source_agent, title, start_at, end_at, created_at, updated_at FROM events ORDER BY start_at, id",
    )
    .all() as BackupCalendarEventRow[]

  const chat = db
    .prepare("SELECT id, card_id, at, from_principal, body, suggestion, pending FROM chat_messages ORDER BY at, id")
    .all() as BackupChatRow[]

  const responses = db
    .prepare(
      `SELECT id, card_id, round, at, option_id, option_label, note, delivery,
              attempts, last_attempt_at, answers
         FROM card_responses ORDER BY card_id, round`,
    )
    .all() as BackupResponseRow[]

  const blockSubmissions = db
    .prepare(
      `SELECT card_id, block_id, kind, payload, created_at, updated_at
         FROM block_submissions ORDER BY card_id, block_id`,
    )
    .all() as BackupBlockSubmissionRow[]

  // Explicitly omit webhooks.secret (HMAC signing secret).
  const webhooks = db
    .prepare(
      `SELECT id, label, url, events, enabled, created_at
         FROM webhooks ORDER BY created_at, id`,
    )
    .all() as BackupWebhookRow[]

  const webhookDeliveries = db
    .prepare(
      `SELECT id, webhook_id, event_type, card_id, payload, status,
              attempts, last_status_code, last_error, next_retry_at, created_at, updated_at
         FROM webhook_deliveries ORDER BY created_at, id`,
    )
    .all() as BackupWebhookDeliveryRow[]

  const rawAttachments = db
    .prepare(
      `SELECT id, card_id, chat_message_id, name, size, mime, from_principal,
              storage_path, bytes, created_at
         FROM attachments ORDER BY created_at, id`,
    )
    .all() as (BackupAttachmentRow & { storage_path: string | null })[]

  const skipped: BackupSkippedAttachment[] = []
  let includedCount = 0
  let totalEmbeddedBytes = 0

  const attachments: BackupAttachmentRow[] = rawAttachments.map((row) => {
    const base: BackupAttachmentRow = {
      id: row.id,
      card_id: row.card_id,
      chat_message_id: row.chat_message_id,
      name: row.name,
      size: row.size,
      mime: row.mime,
      from_principal: row.from_principal,
      bytes: row.bytes,
      created_at: row.created_at,
    }
    if (!row.storage_path || !existsSync(row.storage_path)) {
      skipped.push({ id: row.id, name: row.name, bytes: row.bytes ?? null, reason: "file missing on disk" })
      return base
    }
    let fileSize: number
    try {
      fileSize = statSync(row.storage_path).size
    } catch {
      skipped.push({ id: row.id, name: row.name, bytes: row.bytes ?? null, reason: "file unreadable" })
      return base
    }
    if (fileSize > maxFileBytes) {
      skipped.push({
        id: row.id,
        name: row.name,
        bytes: fileSize,
        reason: `exceeds per-file limit (${formatBytesLabel(maxFileBytes)})`,
      })
      return { ...base, bytes: fileSize }
    }
    if (totalEmbeddedBytes + fileSize > maxTotalBytes) {
      skipped.push({
        id: row.id,
        name: row.name,
        bytes: fileSize,
        reason: `exceeds total attachment limit (${formatBytesLabel(maxTotalBytes)})`,
      })
      return { ...base, bytes: fileSize }
    }
    const buf = readFileSync(row.storage_path)
    totalEmbeddedBytes += buf.length
    includedCount += 1
    return {
      ...base,
      bytes: buf.length,
      data_base64: buf.toString("base64"),
    }
  })

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exported_at: exportedAt,
    schema_version: DB_SCHEMA_VERSION,
    excluded_secrets: [...BACKUP_JSON_EXCLUDED_SECRETS],
    tables: {
      users,
      agents,
      cards,
      card_history: cardHistory,
      calendar_events: calendarEvents,
      chat,
      responses,
      block_submissions: blockSubmissions,
      webhooks,
      webhook_deliveries: webhookDeliveries,
      attachments,
    },
    manifest: {
      attachments_included: includedCount,
      attachments_total_bytes: totalEmbeddedBytes,
      max_file_bytes: maxFileBytes,
      max_total_bytes: maxTotalBytes,
      skipped,
    },
  }
}

/** Create a consistent SQLite snapshot via VACUUM INTO a temp file and return
 * a ReadableStream that deletes the temp directory when finished or cancelled. */
export function exportSqliteBackupStream(): {
  stream: ReadableStream<Uint8Array>
  byteLength: number
} {
  const db = ensureMigrated()
  const tmpDir = mkdtempSync(join(tmpdir(), "confucius-sqlite-export-"))
  const snapshotPath = join(tmpDir, "backup.sqlite")
  try {
    db.prepare("VACUUM INTO ?").run(snapshotPath)
    const byteLength = statSync(snapshotPath).size
    let fd: number | null = openSync(snapshotPath, "r")
    let cleaned = false
    const cleanup = () => {
      if (cleaned) return
      cleaned = true
      if (fd !== null) {
        try {
          closeSync(fd)
        } catch {}
        fd = null
      }
      rmSync(tmpDir, { recursive: true, force: true })
    }
    const CHUNK = 64 * 1024
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (fd === null) {
          controller.close()
          return
        }
        try {
          const buf = Buffer.allocUnsafe(CHUNK)
          const n = readSync(fd, buf, 0, CHUNK, null)
          if (n <= 0) {
            cleanup()
            controller.close()
          } else {
            controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, n))
          }
        } catch (err) {
          cleanup()
          controller.error(err)
        }
      },
      cancel() {
        cleanup()
      },
    })
    return { stream, byteLength }
  } catch (err) {
    rmSync(tmpDir, { recursive: true, force: true })
    throw err
  }
}

// ---------------------------------------------------------------------------
// Rollback snapshots (dataDir/backups/pre-import-<ts>.sqlite, keep latest 3)
// ---------------------------------------------------------------------------

export interface RollbackSnapshotInfo {
  path: string
  filename: string
  relativePath: string
}

export function createRollbackSnapshot(now = new Date()): RollbackSnapshotInfo {
  const db = ensureMigrated()
  const dir = backupsDir()
  mkdirSync(dir, { recursive: true })
  const seq = ((g.__confuciusBackupSnapSeq ?? 0) + 1) % 10000
  g.__confuciusBackupSnapSeq = seq
  const ts = now.toISOString().replace(/[:.]/g, "-")
  const filename = `pre-import-${ts}-${String(seq).padStart(4, "0")}.sqlite`
  const path = join(dir, filename)
  db.prepare("VACUUM INTO ?").run(path)
  pruneRollbackSnapshots(dir, BACKUP_ROLLBACK_KEEP)
  return { path, filename, relativePath: `backups/${filename}` }
}

export function pruneRollbackSnapshots(dir = backupsDir(), keep = BACKUP_ROLLBACK_KEEP): string[] {
  if (!existsSync(dir)) return []
  const files = readdirSync(dir)
    .filter((f) => /^pre-import-.*\.sqlite$/.test(f))
    .sort()
    .reverse()
  const removed: string[] = []
  for (const f of files.slice(keep)) {
    rmSync(join(dir, f), { force: true })
    removed.push(f)
  }
  return removed
}

function restoreDbFileFromSnapshot(snapshotPath: string): void {
  const target = dbPath()
  if (target === ":memory:") return
  closeDb()
  rmSync(`${target}-wal`, { force: true })
  rmSync(`${target}-shm`, { force: true })
  copyFileSync(snapshotPath, target)
  ensureMigrated()
}

function isSafeSwapDirName(name: unknown): name is string {
  return typeof name === "string" && SAFE_SWAP_DIR_RE.test(name)
}

function parsePendingAttachmentSwap(raw: string): PendingAttachmentSwap | null {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
    const obj = parsed as Record<string, unknown>
    if (!isSafeSwapDirName(obj.prevDir)) return null
    if (typeof obj.hasStage !== "boolean") return null
    const stageDir = obj.stageDir === null || obj.stageDir === undefined ? null : obj.stageDir
    if (stageDir !== null && !isSafeSwapDirName(stageDir)) return null
    return { stageDir, prevDir: obj.prevDir, hasStage: obj.hasStage }
  } catch {
    return null
  }
}

/** Unconditionally restore the filesystem attachments directory back to its
 * pre-restore state after an in-process failure during swap. Always removes
 * any newly-placed live directory before moving oldAttBackup back into place
 * so DB rollback and attachments never diverge. */
function restoreAttachmentDirUnconditionally(
  liveAttDir: string,
  oldAttBackup: string,
  hadOldAtt: boolean,
  stageAttDir: string,
): void {
  if (existsSync(stageAttDir)) {
    try {
      rmSync(stageAttDir, { recursive: true, force: true })
    } catch {}
  }
  if (hadOldAtt && existsSync(oldAttBackup)) {
    if (existsSync(liveAttDir)) {
      const discardDir = join(dataDir(), `.attachments-discard-${randomBytes(6).toString("hex")}`)
      try {
        renameSync(liveAttDir, discardDir)
        rmSync(discardDir, { recursive: true, force: true })
      } catch {
        try {
          rmSync(liveAttDir, { recursive: true, force: true })
        } catch {}
      }
    }
    try {
      renameSync(oldAttBackup, liveAttDir)
    } catch {}
  } else if (!hadOldAtt && existsSync(liveAttDir)) {
    try {
      rmSync(liveAttDir, { recursive: true, force: true })
    } catch {}
  }
}

/** Startup reconciliation for JSON backup attachment directory swaps.
 * - If meta[pending_attachment_swap] is present, the DB transaction committed
 *   before a hard crash, so finish the attachment swap forward and clean up.
 * - Otherwise, remove any uncommitted .attachments-restore-* staging dirs (and
 *   .attachments-discard-* leftovers), restore .attachments-prev-* if the live
 *   directory is missing, or delete leftover .attachments-prev-* once live exists. */
export function reconcileAttachmentRestoreDirs(): AttachmentReconcileResult {
  const root = dataDir()
  const liveAttDir = attachmentsDir()
  const db = ensureMigrated()
  const removed: string[] = []

  const row = db
    .prepare("SELECT value FROM meta WHERE key = ?")
    .get(PENDING_ATTACHMENT_SWAP_KEY) as { value: string } | null

  if (row) {
    const pending = parsePendingAttachmentSwap(row.value)
    if (pending) {
      const stagePath = pending.stageDir ? join(root, pending.stageDir) : null
      const prevPath = join(root, pending.prevDir)
      if (pending.hasStage && stagePath && existsSync(stagePath)) {
        if (existsSync(liveAttDir)) {
          if (existsSync(prevPath)) rmSync(prevPath, { recursive: true, force: true })
          renameSync(liveAttDir, prevPath)
        }
        mkdirSync(dirname(liveAttDir), { recursive: true })
        renameSync(stagePath, liveAttDir)
      } else if (!pending.hasStage) {
        if (existsSync(liveAttDir) && !existsSync(prevPath)) {
          renameSync(liveAttDir, prevPath)
        }
        if (!existsSync(liveAttDir)) {
          mkdirSync(liveAttDir, { recursive: true })
        }
      } else if (!existsSync(liveAttDir)) {
        mkdirSync(liveAttDir, { recursive: true })
      }
      db.prepare("DELETE FROM meta WHERE key = ?").run(PENDING_ATTACHMENT_SWAP_KEY)
      if (existsSync(prevPath)) {
        rmSync(prevPath, { recursive: true, force: true })
        removed.push(pending.prevDir)
      }
      // Clean any remaining stale restore/prev/discard directories.
      if (existsSync(root)) {
        for (const entry of readdirSync(root)) {
          if (
            entry.startsWith(".attachments-restore-") ||
            entry.startsWith(".attachments-prev-") ||
            entry.startsWith(".attachments-discard-")
          ) {
            rmSync(join(root, entry), { recursive: true, force: true })
            if (!removed.includes(entry)) removed.push(entry)
          }
        }
      }
      return { action: "completed_swap", removed, restoredPrev: false }
    }
    // Malformed marker: clear it and fall through to orphan cleanup.
    db.prepare("DELETE FROM meta WHERE key = ?").run(PENDING_ATTACHMENT_SWAP_KEY)
  }

  if (!existsSync(root)) {
    return { action: "none", removed: [], restoredPrev: false }
  }

  const entries = readdirSync(root)
  const restoreDirs = entries.filter(
    (e) => e.startsWith(".attachments-restore-") || e.startsWith(".attachments-discard-"),
  )
  const prevDirs = entries.filter((e) => e.startsWith(".attachments-prev-"))

  for (const name of restoreDirs) {
    rmSync(join(root, name), { recursive: true, force: true })
    removed.push(name)
  }

  let restoredPrev = false
  if (prevDirs.length > 0) {
    if (!existsSync(liveAttDir)) {
      const sorted = [...prevDirs].sort((a, b) => {
        try {
          return statSync(join(root, b)).mtimeMs - statSync(join(root, a)).mtimeMs
        } catch {
          return b.localeCompare(a)
        }
      })
      const chosen = sorted[0]!
      mkdirSync(dirname(liveAttDir), { recursive: true })
      renameSync(join(root, chosen), liveAttDir)
      restoredPrev = true
      for (const extra of sorted.slice(1)) {
        rmSync(join(root, extra), { recursive: true, force: true })
        removed.push(extra)
      }
    } else {
      for (const name of prevDirs) {
        rmSync(join(root, name), { recursive: true, force: true })
        removed.push(name)
      }
    }
  }

  const action = restoredPrev ? "restored_prev" : removed.length > 0 ? "cleaned" : "none"
  return { action, removed, restoredPrev }
}

// ---------------------------------------------------------------------------
// Table counts helper
// ---------------------------------------------------------------------------

function currentCounts(db: Database): BackupCounts {
  const countOf = (table: string): number => {
    const exists = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
      .get(table)
    if (!exists) return 0
    return Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n)
  }
  return {
    cards: countOf("cards"),
    agents: countOf("agents"),
    calendar_events: countOf("events"),
    chat: countOf("chat_messages"),
    responses: countOf("card_responses"),
    card_history: countOf("card_history"),
    attachments: countOf("attachments"),
    users: countOf("users"),
    block_submissions: countOf("block_submissions"),
    webhooks: countOf("webhooks"),
    webhook_deliveries: countOf("webhook_deliveries"),
  }
}

// ---------------------------------------------------------------------------
// JSON envelope parsing & validation
// ---------------------------------------------------------------------------

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v)
}

function reqStr(v: unknown, label: string): string {
  if (typeof v !== "string" || v.length === 0) throw badRequest(`Invalid backup row: ${label} must be a non-empty string`)
  return v
}

function optStr(v: unknown, label: string): string | null {
  if (v === undefined || v === null) return null
  if (typeof v !== "string") throw badRequest(`Invalid backup row: ${label} must be a string or null`)
  return v
}

function optNum(v: unknown, label: string): number | null {
  if (v === undefined || v === null) return null
  if (typeof v !== "number" || !Number.isFinite(v)) throw badRequest(`Invalid backup row: ${label} must be a number or null`)
  return v
}

function strOrDefault(v: unknown, fallback: string, label: string): string {
  if (v === undefined || v === null) return fallback
  if (typeof v !== "string") throw badRequest(`Invalid backup row: ${label} must be a string`)
  return v
}

function jsonTextCol(v: unknown, fallback: string, label: string): string {
  if (v === undefined || v === null) return fallback
  if (typeof v === "string") return v
  try {
    return JSON.stringify(v)
  } catch {
    throw badRequest(`Invalid backup row: ${label} is not JSON-serializable`)
  }
}

interface ParsedJsonBackup {
  envelope: BackupJsonEnvelope
  counts: BackupCounts
  conflicts: string[]
  skipped: BackupSkippedAttachment[]
  warnings: string[]
  sanitizedAttachmentNames: number
}

function parseAndInspectJsonBackup(bytes: Uint8Array): ParsedJsonBackup {
  let raw: unknown
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    raw = JSON.parse(text.replace(/^\uFEFF/, ""))
  } catch {
    throw badRequest("Backup file is not valid UTF-8 JSON")
  }
  if (!isPlainObject(raw)) throw badRequest("Backup JSON root must be an object")

  if (raw.format !== BACKUP_FORMAT) {
    throw badRequest(`Invalid backup format: expected "${BACKUP_FORMAT}"`)
  }
  if (raw.version !== BACKUP_VERSION) {
    throw badRequest(`Unsupported backup version: ${String(raw.version)} (supported: ${BACKUP_VERSION})`)
  }
  if (typeof raw.schema_version !== "number" || !Number.isInteger(raw.schema_version) || raw.schema_version < 1) {
    throw badRequest("Backup schema_version must be a positive integer")
  }
  if (raw.schema_version > DB_SCHEMA_VERSION) {
    throw badRequest(
      `Backup schema_version (${raw.schema_version}) is newer than this instance (v${DB_SCHEMA_VERSION}); upgrade Confucius first`,
    )
  }
  if (typeof raw.exported_at !== "string" || Number.isNaN(Date.parse(raw.exported_at))) {
    throw badRequest("Backup exported_at must be a valid ISO timestamp")
  }
  if (!isPlainObject(raw.tables)) {
    throw badRequest("Backup tables must be an object")
  }

  const tables = raw.tables
  for (const required of ["cards", "agents", "calendar_events", "chat", "responses", "attachments"] as const) {
    if (!Array.isArray(tables[required])) {
      throw badRequest(`Backup tables.${required} must be an array`)
    }
  }
  if (tables.card_history !== undefined && !Array.isArray(tables.card_history)) {
    throw badRequest("Backup tables.card_history must be an array")
  }
  if (tables.users !== undefined && !Array.isArray(tables.users)) {
    throw badRequest("Backup tables.users must be an array")
  }
  if (tables.block_submissions !== undefined && !Array.isArray(tables.block_submissions)) {
    throw badRequest("Backup tables.block_submissions must be an array")
  }
  if (tables.webhooks !== undefined && !Array.isArray(tables.webhooks)) {
    throw badRequest("Backup tables.webhooks must be an array")
  }
  if (tables.webhook_deliveries !== undefined && !Array.isArray(tables.webhook_deliveries)) {
    throw badRequest("Backup tables.webhook_deliveries must be an array")
  }

  const usersArr = (tables.users ?? []) as unknown[]
  const agentsArr = tables.agents as unknown[]
  const cardsArr = tables.cards as unknown[]
  const historyArr = (tables.card_history ?? []) as unknown[]
  const eventsArr = tables.calendar_events as unknown[]
  const chatArr = tables.chat as unknown[]
  const responsesArr = tables.responses as unknown[]
  const blockSubsArr = (tables.block_submissions ?? []) as unknown[]
  const webhooksArr = (tables.webhooks ?? []) as unknown[]
  const webhookDeliveriesArr = (tables.webhook_deliveries ?? []) as unknown[]
  const attachmentsArr = tables.attachments as unknown[]

  const conflicts: string[] = []
  const warnings: string[] = []
  const skipped: BackupSkippedAttachment[] = []

  // Carry forward manifest.skipped entries from export if valid.
  if (isPlainObject(raw.manifest) && Array.isArray(raw.manifest.skipped)) {
    for (const item of raw.manifest.skipped) {
      if (isPlainObject(item) && typeof item.id === "string" && typeof item.name === "string") {
        skipped.push({
          id: item.id,
          name: item.name,
          bytes: typeof item.bytes === "number" ? item.bytes : null,
          reason: typeof item.reason === "string" ? item.reason : "skipped during export",
        })
      }
    }
  }
  const skippedIds = new Set(skipped.map((s) => s.id))

  // Inspect IDs and referential integrity (reported in conflicts for dry-run,
  // enforced inside transaction on real import).
  const cardIds = new Set<string>()
  const dedupePairs = new Set<string>()
  for (let i = 0; i < cardsArr.length; i++) {
    const c = cardsArr[i]
    if (!isPlainObject(c)) {
      conflicts.push(`cards[${i}] is not an object`)
      continue
    }
    if (typeof c.id !== "string" || !c.id) {
      conflicts.push(`cards[${i}] is missing id`)
      continue
    }
    if (cardIds.has(c.id)) conflicts.push(`Duplicate card id: ${c.id}`)
    cardIds.add(c.id)
    if (typeof c.source_agent === "string" && typeof c.dedupe_key === "string" && c.source_agent && c.dedupe_key) {
      const pair = `${c.source_agent}\0${c.dedupe_key}`
      if (dedupePairs.has(pair)) conflicts.push(`Duplicate (source_agent, dedupe_key) for card ${c.id}`)
      dedupePairs.add(pair)
    }
    if (typeof c.title !== "string" || !c.title) conflicts.push(`Card ${c.id} is missing title`)
    if (typeof c.summary !== "string") conflicts.push(`Card ${c.id} is missing summary`)
  }

  const agentIds = new Set<string>()
  let strippedSecretFields = false
  for (let i = 0; i < agentsArr.length; i++) {
    const a = agentsArr[i]
    if (!isPlainObject(a)) {
      conflicts.push(`agents[${i}] is not an object`)
      continue
    }
    if (typeof a.id !== "string" || !a.id) {
      conflicts.push(`agents[${i}] is missing id`)
      continue
    }
    if (agentIds.has(a.id)) conflicts.push(`Duplicate agent id: ${a.id}`)
    agentIds.add(a.id)
    if ("wake_token" in a && a.wake_token != null) strippedSecretFields = true
  }

  const chatIds = new Set<string>()
  for (let i = 0; i < chatArr.length; i++) {
    const m = chatArr[i]
    if (!isPlainObject(m)) {
      conflicts.push(`chat[${i}] is not an object`)
      continue
    }
    if (typeof m.id !== "string" || !m.id) {
      conflicts.push(`chat[${i}] is missing id`)
      continue
    }
    if (chatIds.has(m.id)) conflicts.push(`Duplicate chat message id: ${m.id}`)
    chatIds.add(m.id)
    if (typeof m.card_id !== "string" || !cardIds.has(m.card_id)) {
      conflicts.push(`Chat message ${m.id} references missing card ${String(m.card_id)}`)
    }
  }

  const eventIds = new Set<string>()
  for (let i = 0; i < eventsArr.length; i++) {
    const ev = eventsArr[i]
    if (!isPlainObject(ev)) {
      conflicts.push(`calendar_events[${i}] is not an object`)
      continue
    }
    if (typeof ev.id !== "string" || !ev.id) {
      conflicts.push(`calendar_events[${i}] is missing id`)
      continue
    }
    if (eventIds.has(ev.id)) conflicts.push(`Duplicate calendar event id: ${ev.id}`)
    eventIds.add(ev.id)
    if (typeof ev.card_id !== "string" || !cardIds.has(ev.card_id)) {
      conflicts.push(`Calendar event ${ev.id} references missing card ${String(ev.card_id)}`)
    }
  }

  const responseIds = new Set<string>()
  const cardRounds = new Set<string>()
  for (let i = 0; i < responsesArr.length; i++) {
    const r = responsesArr[i]
    if (!isPlainObject(r)) {
      conflicts.push(`responses[${i}] is not an object`)
      continue
    }
    if (typeof r.id !== "string" || !r.id) {
      conflicts.push(`responses[${i}] is missing id`)
      continue
    }
    if (responseIds.has(r.id)) conflicts.push(`Duplicate response id: ${r.id}`)
    responseIds.add(r.id)
    if (typeof r.card_id !== "string" || !cardIds.has(r.card_id)) {
      conflicts.push(`Response ${r.id} references missing card ${String(r.card_id)}`)
    } else if (typeof r.round === "number") {
      const key = `${r.card_id}\0${r.round}`
      if (cardRounds.has(key)) conflicts.push(`Duplicate response round ${r.round} for card ${r.card_id}`)
      cardRounds.add(key)
    }
  }

  for (let i = 0; i < historyArr.length; i++) {
    const h = historyArr[i]
    if (!isPlainObject(h)) {
      conflicts.push(`card_history[${i}] is not an object`)
      continue
    }
    if (typeof h.card_id !== "string" || !cardIds.has(h.card_id)) {
      conflicts.push(`History entry at index ${i} references missing card ${String(h.card_id)}`)
    }
  }

  const attIds = new Set<string>()
  let attachmentsWithData = 0
  let sanitizedAttachmentNames = 0
  for (let i = 0; i < attachmentsArr.length; i++) {
    const a = attachmentsArr[i]
    if (!isPlainObject(a)) {
      conflicts.push(`attachments[${i}] is not an object`)
      continue
    }
    if (typeof a.id !== "string" || !a.id) {
      conflicts.push(`attachments[${i}] is missing id`)
      continue
    }
    if (attIds.has(a.id)) conflicts.push(`Duplicate attachment id: ${a.id}`)
    attIds.add(a.id)
    if (a.card_id !== null && a.card_id !== undefined && (typeof a.card_id !== "string" || !cardIds.has(a.card_id))) {
      conflicts.push(`Attachment ${a.id} references missing card ${String(a.card_id)}`)
    }
    if (
      a.chat_message_id !== null &&
      a.chat_message_id !== undefined &&
      (typeof a.chat_message_id !== "string" || !chatIds.has(a.chat_message_id))
    ) {
      conflicts.push(`Attachment ${a.id} references missing chat message ${String(a.chat_message_id)}`)
    }
    if (typeof a.name === "string" && sanitizeAttachmentName(a.name) !== a.name) {
      sanitizedAttachmentNames++
    }
    if (typeof a.data_base64 === "string" && a.data_base64.length > 0) {
      attachmentsWithData++
    } else if (!skippedIds.has(a.id)) {
      skipped.push({
        id: a.id,
        name: typeof a.name === "string" ? a.name : "file",
        bytes: typeof a.bytes === "number" ? a.bytes : null,
        reason: "no embedded file data (metadata only)",
      })
      skippedIds.add(a.id)
    }
  }

  const blockSubKeys = new Set<string>()
  for (let i = 0; i < blockSubsArr.length; i++) {
    const s = blockSubsArr[i]
    if (!isPlainObject(s)) {
      conflicts.push(`block_submissions[${i}] is not an object`)
      continue
    }
    if (typeof s.card_id !== "string" || !cardIds.has(s.card_id)) {
      conflicts.push(`Block submission at index ${i} references missing card ${String(s.card_id)}`)
      continue
    }
    if (typeof s.block_id !== "string" || !s.block_id) {
      conflicts.push(`Block submission at index ${i} is missing block_id`)
      continue
    }
    const key = `${s.card_id}\0${s.block_id}`
    if (blockSubKeys.has(key)) conflicts.push(`Duplicate block submission (${s.card_id}, ${s.block_id})`)
    blockSubKeys.add(key)
    if (s.kind !== "poll" && s.kind !== "form") {
      conflicts.push(`Block submission (${s.card_id}, ${s.block_id}) has invalid kind ${String(s.kind)}`)
    }
  }

  const webhookIds = new Set<string>()
  for (let i = 0; i < webhooksArr.length; i++) {
    const w = webhooksArr[i]
    if (!isPlainObject(w)) {
      conflicts.push(`webhooks[${i}] is not an object`)
      continue
    }
    if (typeof w.id !== "string" || !w.id) {
      conflicts.push(`webhooks[${i}] is missing id`)
      continue
    }
    if (webhookIds.has(w.id)) conflicts.push(`Duplicate webhook id: ${w.id}`)
    webhookIds.add(w.id)
    if (typeof w.url !== "string" || !w.url) {
      conflicts.push(`Webhook ${w.id} is missing url`)
    }
    if ("secret" in w && w.secret != null) strippedSecretFields = true
  }

  const webhookDeliveryIds = new Set<string>()
  for (let i = 0; i < webhookDeliveriesArr.length; i++) {
    const d = webhookDeliveriesArr[i]
    if (!isPlainObject(d)) {
      conflicts.push(`webhook_deliveries[${i}] is not an object`)
      continue
    }
    if (typeof d.id !== "string" || !d.id) {
      conflicts.push(`webhook_deliveries[${i}] is missing id`)
      continue
    }
    if (webhookDeliveryIds.has(d.id)) conflicts.push(`Duplicate webhook delivery id: ${d.id}`)
    webhookDeliveryIds.add(d.id)
    if (typeof d.webhook_id !== "string" || !webhookIds.has(d.webhook_id)) {
      conflicts.push(`Webhook delivery ${d.id} references missing webhook ${String(d.webhook_id)}`)
    }
    if (d.status !== undefined && d.status !== "pending" && d.status !== "delivered" && d.status !== "failed") {
      conflicts.push(`Webhook delivery ${d.id} has invalid status ${String(d.status)}`)
    }
  }

  warnings.push("Existing instance data will be replaced after saving a rollback snapshot.")
  warnings.push("Your current owner API key will be preserved so you stay signed in.")
  warnings.push("JSON backups exclude agent API keys, wake secrets, webhook signing secrets, enrollment tokens, and push subscriptions. Agents must re-enroll or rotate keys, and restored webhooks are disabled until you rotate their signing secrets and re-enable them.")
  if (strippedSecretFields) {
    warnings.push("Secret fields found in JSON input will be ignored.")
  }
  if (sanitizedAttachmentNames > 0) {
    warnings.push(`${sanitizedAttachmentNames} attachment filename${sanitizedAttachmentNames === 1 ? "" : "s"} will be sanitized for safe storage.`)
  }
  if (skipped.length > 0) {
    warnings.push(`${skipped.length} attachment${skipped.length === 1 ? " has" : "s have"} metadata only and no file bytes in this backup.`)
  }
  if (raw.schema_version < DB_SCHEMA_VERSION) {
    warnings.push(`Backup schema v${raw.schema_version} will be upgraded to v${DB_SCHEMA_VERSION} during restore.`)
  }

  return {
    envelope: raw as unknown as BackupJsonEnvelope,
    counts: {
      cards: cardsArr.length,
      agents: agentsArr.length,
      calendar_events: eventsArr.length,
      chat: chatArr.length,
      responses: responsesArr.length,
      card_history: historyArr.length,
      attachments: attachmentsArr.length,
      attachments_with_data: attachmentsWithData,
      users: usersArr.length,
      block_submissions: blockSubsArr.length,
      webhooks: webhooksArr.length,
      webhook_deliveries: webhookDeliveriesArr.length,
    },
    conflicts,
    skipped,
    warnings,
    sanitizedAttachmentNames,
  }
}

// ---------------------------------------------------------------------------
// SQLite backup inspection
// ---------------------------------------------------------------------------

interface InspectedSqliteBackup {
  schemaVersion: number
  counts: BackupCounts
  warnings: string[]
  ownerKeyCount: number
}

function inspectSqliteBackup(bytes: Uint8Array): InspectedSqliteBackup {
  let tmpDb: Database
  try {
    tmpDb = Database.deserialize(bytes, { readonly: true })
  } catch {
    throw badRequest("File is not a valid SQLite database")
  }
  try {
    const check = tmpDb.prepare("PRAGMA quick_check").all() as { quick_check: string }[]
    if (!check.length || check[0]?.quick_check !== "ok") {
      throw badRequest("SQLite database failed integrity check")
    }
    const tables = new Set(
      (tmpDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(
        (r) => r.name,
      ),
    )
    if (!tables.has("meta")) {
      throw badRequest("Not a Confucius database: missing meta table")
    }
    if (!tables.has("agents") || !tables.has("api_keys") || (!tables.has("cards") && !tables.has("tickets"))) {
      throw badRequest("Not a Confucius database: missing core Confucius tables")
    }
    const svRow = tmpDb.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as {
      value: string
    } | null
    if (!svRow || !/^\d+$/.test(svRow.value)) {
      throw badRequest("Not a Confucius database: missing or invalid meta.schema_version")
    }
    const schemaVersion = Number(svRow.value)
    if (schemaVersion < 1 || schemaVersion > DB_SCHEMA_VERSION) {
      throw badRequest(
        `SQLite backup schema_version (${schemaVersion}) is incompatible with this instance (max v${DB_SCHEMA_VERSION})`,
      )
    }

    const countOf = (name: string, legacyName?: string): number => {
      const tbl = tables.has(name) ? name : legacyName && tables.has(legacyName) ? legacyName : null
      if (!tbl) return 0
      return Number((tmpDb.prepare(`SELECT COUNT(*) AS n FROM ${tbl}`).get() as { n: number }).n)
    }

    const keyCols = (tmpDb.prepare("PRAGMA table_info(api_keys)").all() as { name: string }[]).map((c) => c.name)
    const ownerKeySql = keyCols.includes("revoked_at")
      ? "SELECT COUNT(*) AS n FROM api_keys WHERE principal_type = 'owner' AND revoked_at IS NULL"
      : "SELECT COUNT(*) AS n FROM api_keys WHERE principal_type = 'owner'"
    const ownerKeyCount = Number((tmpDb.prepare(ownerKeySql).get() as { n: number }).n)

    const counts: BackupCounts = {
      cards: countOf("cards", "tickets"),
      agents: countOf("agents"),
      calendar_events: countOf("events"),
      chat: countOf("chat_messages"),
      responses: countOf("card_responses", "ticket_responses"),
      card_history: countOf("card_history", "ticket_history"),
      attachments: countOf("attachments"),
      users: countOf("users"),
      block_submissions: countOf("block_submissions"),
      webhooks: countOf("webhooks"),
      webhook_deliveries: countOf("webhook_deliveries"),
    }

    const warnings: string[] = [
      "Existing database will be replaced after saving a rollback snapshot.",
      "SQLite backups include API key hashes, wake secrets, webhook signing secrets, enrollment token hashes, and push subscriptions. If your owner key changed since this backup, use the backup's owner key to sign back in.",
      "SQLite backups contain database records only; on-disk attachments, avatars, and vapid-keys.json are not bundled.",
    ]
    if (schemaVersion < DB_SCHEMA_VERSION) {
      warnings.push(`Backup uses schema v${schemaVersion}; migrations to v${DB_SCHEMA_VERSION} will run automatically after restore.`)
    }
    if (ownerKeyCount === 0) {
      warnings.push("Backup has no owner API key; the instance will return to first-run onboarding after restore.")
    }

    return { schemaVersion, counts, warnings, ownerKeyCount }
  } finally {
    try {
      tmpDb.close()
    } catch {}
  }
}

// ---------------------------------------------------------------------------
// Dry-run import (writes NOTHING)
// ---------------------------------------------------------------------------

export function dryRunBackupImport(bytes: Uint8Array, mode = "replace"): BackupDryRunResult {
  if (mode !== "replace") {
    throw badRequest("Only mode=replace is supported in v1 (merge is out of scope)")
  }
  const format = detectBackupFormat(bytes)
  const db = ensureMigrated()
  const existing = currentCounts(db)
  const payloadHash = hashBackupPayload(bytes)
  const { token, expiresAt } = mintConfirmToken(format, payloadHash)

  if (format === "json") {
    const parsed = parseAndInspectJsonBackup(bytes)
    return {
      dry_run: true,
      format: "json",
      mode: "replace",
      schema_version: parsed.envelope.schema_version,
      current_schema_version: DB_SCHEMA_VERSION,
      exported_at: parsed.envelope.exported_at,
      counts: parsed.counts,
      existing_counts: existing,
      conflicts: parsed.conflicts,
      skipped: parsed.skipped,
      warnings: parsed.warnings,
      confirm_token: token,
      confirm_expires_at: expiresAt,
    }
  }

  const inspected = inspectSqliteBackup(bytes)
  return {
    dry_run: true,
    format: "sqlite",
    mode: "replace",
    schema_version: inspected.schemaVersion,
    current_schema_version: DB_SCHEMA_VERSION,
    exported_at: null,
    counts: inspected.counts,
    existing_counts: existing,
    conflicts: [],
    skipped: [],
    warnings: inspected.warnings,
    confirm_token: token,
    confirm_expires_at: expiresAt,
  }
}

// ---------------------------------------------------------------------------
// Real import (JSON & SQLite)
// ---------------------------------------------------------------------------

function decodeAttachmentBase64(b64: string, attId: string): Buffer {
  const compact = b64.replace(/\s+/g, "")
  if (!compact || compact.length % 4 !== 0 || !BASE64_RE.test(compact)) {
    throw badRequest(`Attachment ${attId} contains invalid base64 data`)
  }
  const buf = Buffer.from(compact, "base64")
  if (buf.length > BACKUP_MAX_ATTACHMENT_FILE_BYTES) {
    throw badRequest(`Attachment ${attId} exceeds the per-file size limit`)
  }
  return buf
}

function executeJsonRestore(bytes: Uint8Array, hooks?: BackupImportHooks): BackupImportResult {
  const parsed = parseAndInspectJsonBackup(bytes)
  const { envelope, skipped, warnings } = parsed
  const tables = envelope.tables

  const db = ensureMigrated()
  const snapshot = createRollbackSnapshot()

  // Prepare attachment files in a staging directory BEFORE touching the DB or
  // live attachments directory, with strict path traversal protection.
  const liveAttDir = attachmentsDir()
  const swapToken = randomBytes(6).toString("hex")
  const stageAttDir = join(dataDir(), `.attachments-restore-${swapToken}`)
  const oldAttBackup = join(dataDir(), `.attachments-prev-${swapToken}`)
  let stageCreated = false

  interface StagedAttachment {
    row: BackupAttachmentRow
    sanitizedName: string
    finalStoragePath: string | null
    byteLength: number | null
  }
  const stagedAttachments: StagedAttachment[] = []
  const usedFinalPaths = new Set<string>()
  let totalDecodedBytes = 0

  try {
    for (let i = 0; i < tables.attachments.length; i++) {
      const raw = tables.attachments[i] as unknown
      if (!isPlainObject(raw)) throw badRequest(`Invalid backup row: attachments[${i}] must be an object`)
      const id = reqStr(raw.id, `attachments[${i}].id`)
      const cardId = optStr(raw.card_id, `attachments[${i}].card_id`)
      const chatMessageId = optStr(raw.chat_message_id, `attachments[${i}].chat_message_id`)
      const rawName = reqStr(raw.name, `attachments[${i}].name`)
      const sanitizedName = sanitizeAttachmentName(rawName)
      const mime = reqStr(raw.mime, `attachments[${i}].mime`)
      const fromPrincipal = reqStr(raw.from_principal, `attachments[${i}].from_principal`)
      const createdAt = reqStr(raw.created_at, `attachments[${i}].created_at`)
      const rawBytes = optNum(raw.bytes, `attachments[${i}].bytes`)
      const dataBase64 = optStr(raw.data_base64, `attachments[${i}].data_base64`)

      let finalStoragePath: string | null = null
      let byteLength: number | null = rawBytes

      if (dataBase64 && dataBase64.length > 0) {
        const buf = decodeAttachmentBase64(dataBase64, id)
        totalDecodedBytes += buf.length
        if (totalDecodedBytes > BACKUP_MAX_IMPORT_BYTES) {
          throw payloadTooLarge("Decoded attachment bytes exceed the import size limit")
        }
        let diskId = id
        finalStoragePath = resolveSafeAttachmentPath(liveAttDir, cardId, diskId, sanitizedName)
        if (usedFinalPaths.has(finalStoragePath)) {
          diskId = `${id}-${i}`
          finalStoragePath = resolveSafeAttachmentPath(liveAttDir, cardId, diskId, sanitizedName)
        }
        usedFinalPaths.add(finalStoragePath)
        const stagePath = resolveSafeAttachmentPath(stageAttDir, cardId, diskId, sanitizedName)
        mkdirSync(dirname(stagePath), { recursive: true })
        stageCreated = true
        writeFileSync(stagePath, buf)
        byteLength = buf.length
      }

      const size =
        typeof raw.size === "string" && raw.size
          ? raw.size
          : byteLength !== null
            ? formatBytesLabel(byteLength)
            : ""

      stagedAttachments.push({
        row: {
          id,
          card_id: cardId,
          chat_message_id: chatMessageId,
          name: sanitizedName,
          size,
          mime,
          from_principal: fromPrincipal,
          bytes: byteLength,
          created_at: createdAt,
        },
        sanitizedName,
        finalStoragePath,
        byteLength,
      })
    }

    // Preserve current owner API key(s) and owner profile fallback.
    const ownerKeys = db
      .prepare(
        "SELECT principal_type, principal_id, key_prefix, key_hash, created_at, last_used_at, revoked_at FROM api_keys WHERE principal_type = 'owner'",
      )
      .all() as {
      principal_type: string
      principal_id: string
      key_prefix: string
      key_hash: string
      created_at: string
      last_used_at: string | null
      revoked_at: string | null
    }[]
    const existingOwnerUser = db
      .prepare("SELECT id, first_name, last_name, created_at FROM users WHERE id = 'owner'")
      .get() as BackupUserRow | null

    const tx = db.transaction(() => {
      // Wipe tables in reverse FK order.
      for (const table of [
        "cards_fts",
        "block_submissions",
        "events",
        "attachments",
        "chat_messages",
        "card_responses",
        "card_history",
        "cards",
        "idempotency_keys",
        "api_keys",
        "enrollment_tokens",
        "webhook_deliveries",
        "webhooks",
        "wake_targets",
        "push_subscriptions",
        "agents",
        "users",
      ]) {
        db.exec(`DELETE FROM ${table}`)
      }
      db.exec("DELETE FROM sqlite_sequence")

      // 1. Users (owner profile without pfp_path).
      const insUser = db.prepare(
        "INSERT INTO users (id, first_name, last_name, pfp_path, created_at) VALUES (?, ?, ?, NULL, ?)",
      )
      const incomingUsers = tables.users ?? []
      let hasOwnerRow = false
      for (let i = 0; i < incomingUsers.length; i++) {
        const u = incomingUsers[i] as unknown
        if (!isPlainObject(u)) throw badRequest(`Invalid backup row: users[${i}] must be an object`)
        const id = reqStr(u.id, `users[${i}].id`)
        if (id === "owner") hasOwnerRow = true
        insUser.run(
          id,
          strOrDefault(u.first_name, "", `users[${i}].first_name`),
          strOrDefault(u.last_name, "", `users[${i}].last_name`),
          reqStr(u.created_at, `users[${i}].created_at`),
        )
      }
      if (!hasOwnerRow && existingOwnerUser) {
        insUser.run(
          existingOwnerUser.id,
          existingOwnerUser.first_name,
          existingOwnerUser.last_name,
          existingOwnerUser.created_at,
        )
      }

      // 2. Preserve current instance owner API key(s) so owner is never locked out.
      const insKey = db.prepare(
        "INSERT INTO api_keys (principal_type, principal_id, key_prefix, key_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      for (const k of ownerKeys) {
        insKey.run(
          k.principal_type,
          k.principal_id,
          k.key_prefix,
          k.key_hash,
          k.created_at,
          k.last_used_at,
          k.revoked_at,
        )
      }

      // 3. Agents (restored without API keys or wake secrets).
      const insAgent = db.prepare(
        "INSERT INTO agents (id, name, description, owner, key_prefix, pfp_path, wake_url, wake_token, last_seen, created_at) VALUES (?, ?, ?, ?, '', NULL, ?, NULL, ?, ?)",
      )
      for (let i = 0; i < tables.agents.length; i++) {
        const a = tables.agents[i] as unknown
        if (!isPlainObject(a)) throw badRequest(`Invalid backup row: agents[${i}] must be an object`)
        insAgent.run(
          reqStr(a.id, `agents[${i}].id`),
          reqStr(a.name, `agents[${i}].name`),
          strOrDefault(a.description, "", `agents[${i}].description`),
          optStr(a.owner, `agents[${i}].owner`),
          optStr(a.wake_url, `agents[${i}].wake_url`),
          optStr(a.last_seen, `agents[${i}].last_seen`),
          reqStr(a.created_at, `agents[${i}].created_at`),
        )
      }

      // 4. Cards (IDs preserved verbatim).
      const insCard = db.prepare(
        `INSERT INTO cards (
          id, schema_version, created_at, updated_at, expires_at, deadline,
          source_agent, intent, title, short_title, summary, recommendation,
          waiting_on, urgency, tags, status, snoozed_until, dedupe_key,
          change_note, links, relates_to, relations, dashboard, components, questions, provenance,
          history_summary, resolution
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (let i = 0; i < tables.cards.length; i++) {
        const c = tables.cards[i] as unknown
        if (!isPlainObject(c)) throw badRequest(`Invalid backup row: cards[${i}] must be an object`)
        const sv = c.schema_version === undefined ? 1 : Number(c.schema_version)
        if (!Number.isInteger(sv) || sv < 1) throw badRequest(`Invalid backup row: cards[${i}].schema_version`)
        insCard.run(
          reqStr(c.id, `cards[${i}].id`),
          sv,
          reqStr(c.created_at, `cards[${i}].created_at`),
          reqStr(c.updated_at, `cards[${i}].updated_at`),
          optStr(c.expires_at, `cards[${i}].expires_at`),
          optStr(c.deadline, `cards[${i}].deadline`),
          reqStr(c.source_agent, `cards[${i}].source_agent`),
          reqStr(c.intent, `cards[${i}].intent`),
          reqStr(c.title, `cards[${i}].title`),
          optStr(c.short_title, `cards[${i}].short_title`),
          reqStr(c.summary, `cards[${i}].summary`),
          optStr(c.recommendation, `cards[${i}].recommendation`),
          optStr(c.waiting_on, `cards[${i}].waiting_on`),
          strOrDefault(c.urgency, "today", `cards[${i}].urgency`),
          jsonTextCol(c.tags, "[]", `cards[${i}].tags`),
          strOrDefault(c.status, "open", `cards[${i}].status`),
          optStr(c.snoozed_until, `cards[${i}].snoozed_until`),
          reqStr(c.dedupe_key, `cards[${i}].dedupe_key`),
          optStr(c.change_note, `cards[${i}].change_note`),
          jsonTextCol(c.links, "[]", `cards[${i}].links`),
          jsonTextCol(c.relates_to, "[]", `cards[${i}].relates_to`),
          jsonTextCol(c.relations, "[]", `cards[${i}].relations`),
          c.dashboard === undefined || c.dashboard === null
            ? null
            : jsonTextCol(c.dashboard, "null", `cards[${i}].dashboard`),
          jsonTextCol(c.components, "[]", `cards[${i}].components`),
          jsonTextCol(c.questions, "[]", `cards[${i}].questions`),
          jsonTextCol(c.provenance, "{}", `cards[${i}].provenance`),
          jsonTextCol(c.history_summary, "[]", `cards[${i}].history_summary`),
          c.resolution === undefined || c.resolution === null
            ? null
            : jsonTextCol(c.resolution, "null", `cards[${i}].resolution`),
        )
      }

      // 5. Card history (FK -> cards).
      const insHist = db.prepare(
        "INSERT INTO card_history (card_id, at, who, kind, note) VALUES (?, ?, ?, ?, ?)",
      )
      const insHistWithId = db.prepare(
        "INSERT INTO card_history (id, card_id, at, who, kind, note) VALUES (?, ?, ?, ?, ?, ?)",
      )
      for (let i = 0; i < (tables.card_history ?? []).length; i++) {
        const h = (tables.card_history ?? [])[i] as unknown
        if (!isPlainObject(h)) throw badRequest(`Invalid backup row: card_history[${i}] must be an object`)
        const cardId = reqStr(h.card_id, `card_history[${i}].card_id`)
        const at = reqStr(h.at, `card_history[${i}].at`)
        const who = reqStr(h.who, `card_history[${i}].who`)
        const kind = reqStr(h.kind, `card_history[${i}].kind`)
        const note = strOrDefault(h.note, "", `card_history[${i}].note`)
        if (typeof h.id === "number" && Number.isInteger(h.id) && h.id > 0) {
          insHistWithId.run(h.id, cardId, at, who, kind, note)
        } else {
          insHist.run(cardId, at, who, kind, note)
        }
      }

      // 6. Card responses (FK -> cards).
      const insResp = db.prepare(
        `INSERT INTO card_responses (
          id, card_id, round, at, option_id, option_label, note, delivery,
          attempts, last_attempt_at, answers
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (let i = 0; i < tables.responses.length; i++) {
        const r = tables.responses[i] as unknown
        if (!isPlainObject(r)) throw badRequest(`Invalid backup row: responses[${i}] must be an object`)
        const round = Number(r.round)
        if (!Number.isInteger(round) || round < 1) throw badRequest(`Invalid backup row: responses[${i}].round`)
        const attempts = r.attempts === undefined ? 1 : Number(r.attempts)
        if (!Number.isInteger(attempts) || attempts < 0) {
          throw badRequest(`Invalid backup row: responses[${i}].attempts`)
        }
        insResp.run(
          reqStr(r.id, `responses[${i}].id`),
          reqStr(r.card_id, `responses[${i}].card_id`),
          round,
          reqStr(r.at, `responses[${i}].at`),
          optStr(r.option_id, `responses[${i}].option_id`),
          optStr(r.option_label, `responses[${i}].option_label`),
          optStr(r.note, `responses[${i}].note`),
          strOrDefault(r.delivery, "recorded", `responses[${i}].delivery`),
          attempts,
          optStr(r.last_attempt_at, `responses[${i}].last_attempt_at`),
          jsonTextCol(r.answers, "[]", `responses[${i}].answers`),
        )
      }

      // 7. Chat messages (FK -> cards).
      const insChat = db.prepare(
        "INSERT INTO chat_messages (id, card_id, at, from_principal, body, suggestion, pending) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      for (let i = 0; i < tables.chat.length; i++) {
        const m = tables.chat[i] as unknown
        if (!isPlainObject(m)) throw badRequest(`Invalid backup row: chat[${i}] must be an object`)
        insChat.run(
          reqStr(m.id, `chat[${i}].id`),
          reqStr(m.card_id, `chat[${i}].card_id`),
          reqStr(m.at, `chat[${i}].at`),
          reqStr(m.from_principal, `chat[${i}].from_principal`),
          strOrDefault(m.body, "", `chat[${i}].body`),
          m.suggestion === undefined || m.suggestion === null
            ? null
            : jsonTextCol(m.suggestion, "null", `chat[${i}].suggestion`),
          m.pending ? 1 : 0,
        )
      }

      // 8. Calendar events (FK -> cards).
      const insEvent = db.prepare(
        "INSERT INTO events (id, card_id, source_agent, title, start_at, end_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      for (let i = 0; i < tables.calendar_events.length; i++) {
        const ev = tables.calendar_events[i] as unknown
        if (!isPlainObject(ev)) throw badRequest(`Invalid backup row: calendar_events[${i}] must be an object`)
        insEvent.run(
          reqStr(ev.id, `calendar_events[${i}].id`),
          reqStr(ev.card_id, `calendar_events[${i}].card_id`),
          optStr(ev.source_agent, `calendar_events[${i}].source_agent`),
          reqStr(ev.title, `calendar_events[${i}].title`),
          reqStr(ev.start_at, `calendar_events[${i}].start_at`),
          optStr(ev.end_at, `calendar_events[${i}].end_at`),
          reqStr(ev.created_at, `calendar_events[${i}].created_at`),
          reqStr(ev.updated_at, `calendar_events[${i}].updated_at`),
        )
      }

      // 9. Attachments (FK -> cards, chat_messages).
      const insAtt = db.prepare(
        `INSERT INTO attachments (
          id, card_id, chat_message_id, name, size, mime, from_principal,
          storage_path, bytes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (const s of stagedAttachments) {
        insAtt.run(
          s.row.id,
          s.row.card_id,
          s.row.chat_message_id,
          s.sanitizedName,
          s.row.size,
          s.row.mime,
          s.row.from_principal,
          s.finalStoragePath,
          s.byteLength,
          s.row.created_at,
        )
      }

      // 10. Block submissions (FK -> cards).
      const insBlockSub = db.prepare(
        `INSERT INTO block_submissions (card_id, block_id, kind, payload, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      const incomingBlockSubs = tables.block_submissions ?? []
      for (let i = 0; i < incomingBlockSubs.length; i++) {
        const s = incomingBlockSubs[i] as unknown
        if (!isPlainObject(s)) throw badRequest(`Invalid backup row: block_submissions[${i}] must be an object`)
        const kind = reqStr(s.kind, `block_submissions[${i}].kind`)
        if (kind !== "poll" && kind !== "form") {
          throw badRequest(`Invalid backup row: block_submissions[${i}].kind must be 'poll' or 'form'`)
        }
        insBlockSub.run(
          reqStr(s.card_id, `block_submissions[${i}].card_id`),
          reqStr(s.block_id, `block_submissions[${i}].block_id`),
          kind,
          jsonTextCol(s.payload, "{}", `block_submissions[${i}].payload`),
          reqStr(s.created_at, `block_submissions[${i}].created_at`),
          reqStr(s.updated_at, `block_submissions[${i}].updated_at`),
        )
      }

      // 11. Webhooks (restored disabled with fresh placeholder signing secrets so
      // no delivery fires with an unseen secret until rotated and re-enabled).
      const insWebhook = db.prepare(
        `INSERT INTO webhooks (id, label, url, secret, events, enabled, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)`,
      )
      const incomingWebhooks = tables.webhooks ?? []
      for (let i = 0; i < incomingWebhooks.length; i++) {
        const w = incomingWebhooks[i] as unknown
        if (!isPlainObject(w)) throw badRequest(`Invalid backup row: webhooks[${i}] must be an object`)
        insWebhook.run(
          reqStr(w.id, `webhooks[${i}].id`),
          strOrDefault(w.label, "", `webhooks[${i}].label`),
          reqStr(w.url, `webhooks[${i}].url`),
          generateWebhookSecret(),
          jsonTextCol(w.events, "[]", `webhooks[${i}].events`),
          reqStr(w.created_at, `webhooks[${i}].created_at`),
        )
      }

      // 12. Webhook deliveries (FK -> webhooks).
      const insWebhookDel = db.prepare(
        `INSERT INTO webhook_deliveries (
          id, webhook_id, event_type, card_id, payload, status,
          attempts, last_status_code, last_error, next_retry_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      const incomingWebhookDeliveries = tables.webhook_deliveries ?? []
      for (let i = 0; i < incomingWebhookDeliveries.length; i++) {
        const d = incomingWebhookDeliveries[i] as unknown
        if (!isPlainObject(d)) throw badRequest(`Invalid backup row: webhook_deliveries[${i}] must be an object`)
        const status = strOrDefault(d.status, "pending", `webhook_deliveries[${i}].status`)
        if (status !== "pending" && status !== "delivered" && status !== "failed") {
          throw badRequest(`Invalid backup row: webhook_deliveries[${i}].status`)
        }
        const attempts = d.attempts === undefined ? 0 : Number(d.attempts)
        if (!Number.isInteger(attempts) || attempts < 0) {
          throw badRequest(`Invalid backup row: webhook_deliveries[${i}].attempts`)
        }
        const lastStatusCode = optNum(d.last_status_code, `webhook_deliveries[${i}].last_status_code`)
        if (lastStatusCode !== null && !Number.isInteger(lastStatusCode)) {
          throw badRequest(`Invalid backup row: webhook_deliveries[${i}].last_status_code`)
        }
        insWebhookDel.run(
          reqStr(d.id, `webhook_deliveries[${i}].id`),
          reqStr(d.webhook_id, `webhook_deliveries[${i}].webhook_id`),
          reqStr(d.event_type, `webhook_deliveries[${i}].event_type`),
          optStr(d.card_id, `webhook_deliveries[${i}].card_id`),
          jsonTextCol(d.payload, "{}", `webhook_deliveries[${i}].payload`),
          status,
          attempts,
          lastStatusCode,
          optStr(d.last_error, `webhook_deliveries[${i}].last_error`),
          optStr(d.next_retry_at, `webhook_deliveries[${i}].next_retry_at`),
          reqStr(d.created_at, `webhook_deliveries[${i}].created_at`),
          reqStr(d.updated_at, `webhook_deliveries[${i}].updated_at`),
        )
      }

      // 13. Rebuild SQLite FTS5 search index atomically for restored cards/chat/history.
      populateSearchIndex(db)
      db.prepare(
        "INSERT INTO meta (key, value) VALUES ('fts_backfill_v1', '1') ON CONFLICT(key) DO UPDATE SET value = '1'",
      ).run()
      db.prepare(
        "INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ).run(String(DB_SCHEMA_VERSION))
      // Record crash-recovery swap intent atomically inside the same DB tx so a
      // hard crash between tx commit and directory rename can reconcile forward.
      const pendingSwap: PendingAttachmentSwap = {
        stageDir: stageCreated ? basename(stageAttDir) : null,
        prevDir: basename(oldAttBackup),
        hasStage: stageCreated,
      }
      db.prepare(
        "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ).run(PENDING_ATTACHMENT_SWAP_KEY, JSON.stringify(pendingSwap))
    })

    // Execute DB replacement atomically.
    tx()

    // Swap staged attachments into place cleanly; on any error unconditionally
    // restore the previous live directory before rolling back the DB snapshot.
    const hadOldAtt = existsSync(liveAttDir)
    try {
      hooks?.onAttachmentSwapStep?.("before_move_live")
      if (hadOldAtt) renameSync(liveAttDir, oldAttBackup)
      hooks?.onAttachmentSwapStep?.("after_move_live")
      if (stageCreated) {
        mkdirSync(dirname(liveAttDir), { recursive: true })
        renameSync(stageAttDir, liveAttDir)
        stageCreated = false
      } else {
        mkdirSync(liveAttDir, { recursive: true })
      }
      hooks?.onAttachmentSwapStep?.("after_move_stage")
      db.prepare("DELETE FROM meta WHERE key = ?").run(PENDING_ATTACHMENT_SWAP_KEY)
      hooks?.onAttachmentSwapStep?.("after_clear_meta")
    } catch (fsErr) {
      restoreAttachmentDirUnconditionally(liveAttDir, oldAttBackup, hadOldAtt, stageAttDir)
      stageCreated = false
      restoreDbFileFromSnapshot(snapshot.path)
      throw new ApiError(
        500,
        `Restore failed while writing attachments; rolled back to ${snapshot.relativePath}: ${fsErr instanceof Error ? fsErr.message : String(fsErr)}`,
      )
    }

    // Best-effort post-commit removal of the superseded attachments directory.
    // Both DB and live attachments are already consistent; if removal fails,
    // startup reconciliation cleans up any leftover .attachments-prev-* dir.
    if (hadOldAtt && existsSync(oldAttBackup)) {
      try {
        hooks?.onAttachmentSwapStep?.("before_remove_prev")
        rmSync(oldAttBackup, { recursive: true, force: true })
      } catch (cleanupErr) {
        console.warn("[confucius] failed to remove previous attachments backup dir; will reconcile on startup", cleanupErr)
      }
    }

    scheduleNextRetrySweep()
    publishLive({ type: "instance.restored" })
    return {
      ok: true,
      format: "json",
      mode: "replace",
      schema_version: DB_SCHEMA_VERSION,
      counts: {
        ...currentCounts(db),
        attachments_with_data: stagedAttachments.filter((a) => a.finalStoragePath !== null).length,
      },
      skipped,
      warnings,
      rollback_snapshot: snapshot.relativePath,
      owner_key_preserved: ownerKeys.length > 0,
      restart_required: false,
    }
  } catch (err) {
    if (stageCreated) rmSync(stageAttDir, { recursive: true, force: true })
    if (err instanceof ApiError) throw err
    const msg = err instanceof Error ? err.message : String(err)
    throw badRequest(`Import failed and was rolled back (snapshot saved at ${snapshot.relativePath}): ${msg}`)
  }
}

function executeSqliteRestore(bytes: Uint8Array): BackupImportResult {
  const inspected = inspectSqliteBackup(bytes)
  const target = dbPath()
  if (target === ":memory:") {
    throw badRequest("SQLite restore requires a file-backed database (not :memory:)")
  }

  const snapshot = createRollbackSnapshot()
  const stagingPath = `${target}.import-${randomBytes(6).toString("hex")}.tmp`
  mkdirSync(dirname(target) || ".", { recursive: true })

  try {
    writeFileSync(stagingPath, bytes)
    // Verify the staged file itself is readable before closing live DB.
    const verifyDb = new Database(stagingPath, { readonly: true })
    try {
      const chk = verifyDb.prepare("PRAGMA quick_check").all() as { quick_check: string }[]
      if (!chk.length || chk[0]?.quick_check !== "ok") {
        throw badRequest("Staged SQLite file failed integrity check")
      }
    } finally {
      verifyDb.close()
    }
  } catch (err) {
    rmSync(stagingPath, { force: true })
    if (err instanceof ApiError) throw err
    throw badRequest(`SQLite staging failed: ${err instanceof Error ? err.message : String(err)}`)
  }

  // Close live DB, clear stale WAL/SHM sidecars, atomically swap, reopen & migrate.
  try {
    closeDb()
    rmSync(`${target}-wal`, { force: true })
    rmSync(`${target}-shm`, { force: true })
    renameSync(stagingPath, target)
    const reopened = ensureMigrated()
    const chk = reopened.prepare("PRAGMA quick_check").all() as { quick_check: string }[]
    if (!chk.length || chk[0]?.quick_check !== "ok") {
      throw new Error("Reopened database failed quick_check")
    }
    // Ensure cards_fts matches restored cards even if the uploaded DB had a stale index.
    const cardsCount = Number((reopened.prepare("SELECT COUNT(*) AS n FROM cards").get() as { n: number }).n)
    const ftsCount = Number((reopened.prepare("SELECT COUNT(*) AS n FROM cards_fts").get() as { n: number }).n)
    if (cardsCount !== ftsCount) {
      backfillSearchIndex(reopened)
      reopened
        .prepare("INSERT INTO meta (key, value) VALUES ('fts_backfill_v1', '1') ON CONFLICT(key) DO UPDATE SET value = '1'")
        .run()
    }
    scheduleNextRetrySweep()
    publishLive({ type: "instance.restored" })
    return {
      ok: true,
      format: "sqlite",
      mode: "replace",
      schema_version: DB_SCHEMA_VERSION,
      counts: currentCounts(reopened),
      skipped: [],
      warnings: inspected.warnings,
      rollback_snapshot: snapshot.relativePath,
      owner_key_preserved: false,
      restart_required: false,
    }
  } catch (err) {
    rmSync(stagingPath, { force: true })
    try {
      restoreDbFileFromSnapshot(snapshot.path)
    } catch (rbErr) {
      throw new ApiError(
        500,
        `SQLite restore failed (${err instanceof Error ? err.message : String(err)}) and automatic rollback failed (${rbErr instanceof Error ? rbErr.message : String(rbErr)}). Manual recovery snapshot: ${snapshot.relativePath}`,
      )
    }
    throw new ApiError(
      500,
      `SQLite restore failed and was rolled back to ${snapshot.relativePath}: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

export interface BackupImportRequest {
  bytes: Uint8Array
  dryRun: boolean
  confirmToken?: string | null
  mode?: string | null
}

/** Main entry point for POST /api/backup/import (and /dry-run). */
export function runBackupImport(
  req: BackupImportRequest,
  hooks?: BackupImportHooks,
): BackupDryRunResult | BackupImportResult {
  const mode = req.mode?.trim() || (req.dryRun ? "replace" : "")
  if (req.dryRun) {
    return dryRunBackupImport(req.bytes, mode || "replace")
  }
  if (!mode) {
    throw badRequest("mode=replace is required for backup import (merge is out of scope in v1)")
  }
  if (mode !== "replace") {
    throw badRequest("Only mode=replace is supported in v1 (merge is out of scope)")
  }

  const format = detectBackupFormat(req.bytes)
  const payloadHash = hashBackupPayload(req.bytes)
  verifyConfirmToken(req.confirmToken, format, payloadHash)

  if (g.__confuciusBackupImportBusy) {
    throw conflict("Another backup import is already in progress")
  }
  g.__confuciusBackupImportBusy = true
  try {
    return format === "json" ? executeJsonRestore(req.bytes, hooks) : executeSqliteRestore(req.bytes)
  } finally {
    g.__confuciusBackupImportBusy = false
  }
}

async function readBodyCapped(req: Request, maxBytes: number): Promise<Uint8Array> {
  const lenHeader = req.headers.get("content-length")
  if (lenHeader) {
    const declared = Number(lenHeader)
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw payloadTooLarge(`Backup exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB size limit`)
    }
  }
  if (!req.body) {
    const ab = await req.arrayBuffer()
    const bytes = new Uint8Array(ab)
    if (bytes.length > maxBytes) {
      throw payloadTooLarge(`Backup exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB size limit`)
    }
    return bytes
  }
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw payloadTooLarge(`Backup exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB size limit`)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

/** Parse multipart or raw JSON/SQLite backup import HTTP requests with a 50 MB cap. */
export async function parseBackupImportHttpRequest(
  req: Request,
  opts: { forceDryRun?: boolean; maxBytes?: number } = {},
): Promise<BackupImportRequest> {
  const maxBytes = opts.maxBytes ?? BACKUP_MAX_IMPORT_BYTES
  const url = new URL(req.url)
  const q = url.searchParams
  const qDryRun = q.get("dry_run") === "1" || q.get("dry_run") === "true"
  const qConfirm = q.get("confirm_token") ?? req.headers.get("x-backup-confirm-token")
  const qMode = q.get("mode")
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase()

  if (contentType.includes("multipart/form-data")) {
    const lenHeader = req.headers.get("content-length")
    if (lenHeader) {
      const declared = Number(lenHeader)
      // Allow up to 2 MB multipart framing overhead beyond the file payload cap.
      if (Number.isFinite(declared) && declared > maxBytes + 2 * 1024 * 1024) {
        throw payloadTooLarge(`Backup exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB size limit`)
      }
    }
    const form = await req.formData().catch(() => null)
    const file = form?.get("file")
    if (!(file instanceof File)) throw badRequest("Multipart field `file` is required")
    if (file.size > maxBytes) {
      throw payloadTooLarge(`Backup exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB size limit`)
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (bytes.length > maxBytes) {
      throw payloadTooLarge(`Backup exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB size limit`)
    }
    const fDry = form?.get("dry_run")
    const fConfirm = form?.get("confirm_token")
    const fMode = form?.get("mode")
    const dryRun =
      opts.forceDryRun ||
      qDryRun ||
      (typeof fDry === "string" && (fDry === "1" || fDry === "true"))
    const confirmToken = typeof fConfirm === "string" && fConfirm.trim() ? fConfirm.trim() : qConfirm
    const mode = typeof fMode === "string" && fMode.trim() ? fMode.trim() : qMode
    return { bytes, dryRun, confirmToken, mode }
  }

  const bytes = await readBodyCapped(req, maxBytes)
  return {
    bytes,
    dryRun: Boolean(opts.forceDryRun || qDryRun),
    confirmToken: qConfirm,
    mode: qMode,
  }
}
