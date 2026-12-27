// Pure helpers for map, countdown, and quote blocks.
// Kept framework-free so both components and unit tests can import them directly.

import type { Tone } from "../../lib/types"

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/
const ISO_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|([+-])(\d{2}):(\d{2}))?$/

export const MINUTE_MS = 60_000
export const HOUR_MS = 60 * MINUTE_MS
export const DAY_MS = 24 * HOUR_MS

/** Countdown tone escalation boundaries:
 * - neutral: > 7 days remaining
 * - warn: <= 7 days remaining
 * - bad: <= 24 hours remaining or overdue */
export const COUNTDOWN_WARN_MS = 7 * DAY_MS
export const COUNTDOWN_BAD_MS = 24 * HOUR_MS

/** Default urgency window used to compute deadline bar progress when `start` is omitted.
 * Progress rises linearly from 0% at >= 14 days remaining (50% at the 7d warn threshold,
 * ~93% at the 24h bad threshold) to 100% at or past the target. */
export const COUNTDOWN_DEFAULT_WINDOW_MS = 14 * DAY_MS

export interface MapLocationInput {
  href?: string
  query?: string
  lat?: number
  lng?: number
  address?: string
}

export function isValidHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false
  const trimmed = raw.trim()
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed) || /\s/.test(trimmed)) return false
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === "https:" && Boolean(parsed.hostname)
  } catch {
    return false
  }
}

/** Quote source hrefs must be an https URL or a safe root-relative path (/...).
 * Rejects http:, javascript:, data:, protocol-relative //, and control/whitespace chars. */
export function isValidQuoteHref(raw: unknown): raw is string {
  if (typeof raw !== "string") return false
  const trimmed = raw.trim()
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed) || /\s/.test(trimmed)) return false
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//") && !trimmed.startsWith("/\\")
  }
  return isValidHttpsUrl(trimmed)
}

export function isValidCoords(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  )
}

/** Build a safe HTTPS directions URL for a map block.
 * Priority: valid https `href`, else Google Maps directions using `query`, then `"lat,lng"`, then `address`.
 * Returns `null` for malformed legacy payloads with no usable destination. */
export function buildMapDirectionsUrl(block: MapLocationInput): string | null {
  if (!block || typeof block !== "object") return null
  if (isValidHttpsUrl(block.href)) return block.href.trim()

  const query = typeof block.query === "string" ? block.query.trim() : ""
  if (query) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`
  }

  if (isValidCoords(block.lat, block.lng)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${block.lat},${block.lng}`)}`
  }

  const address = typeof block.address === "string" ? block.address.trim() : ""
  if (address) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`
  }

  return null
}

/** Format valid finite coordinates for compact mono display (e.g. "45.5231, -122.6765"). */
export function formatMapCoords(lat?: number, lng?: number): string | null {
  if (!isValidCoords(lat, lng)) return null
  return `${(lat as number).toFixed(4)}, ${(lng as number).toFixed(4)}`
}

function isRealCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const check = new Date(Date.UTC(year, month - 1, day))
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  )
}

/** Parse a strict ISO date (YYYY-MM-DD, interpreted as UTC midnight for timezone-stable
 * calculations) or ISO datetime string into epoch ms. Returns `null` if invalid. */
export function parseIsoDateMs(raw: unknown): { ms: number; isDateOnly: boolean } | null {
  if (typeof raw !== "string") return null
  const value = raw.trim()
  if (!value) return null

  const dateOnly = ISO_DATE_ONLY_RE.exec(value)
  if (dateOnly) {
    const year = Number(dateOnly[1])
    const month = Number(dateOnly[2])
    const day = Number(dateOnly[3])
    if (!isRealCalendarDate(year, month, day)) return null
    return { ms: Date.UTC(year, month - 1, day), isDateOnly: true }
  }

  const dt = ISO_DATETIME_RE.exec(value)
  if (!dt) return null

  const year = Number(dt[1])
  const month = Number(dt[2])
  const day = Number(dt[3])
  const hour = Number(dt[4])
  const minute = Number(dt[5])
  const second = dt[6] !== undefined ? Number(dt[6]) : 0
  if (!isRealCalendarDate(year, month, day)) return null
  if (hour > 23 || minute > 59 || second > 59) return null
  if (dt[9] !== undefined) {
    const tzHour = Number(dt[10])
    const tzMin = Number(dt[11])
    if (tzHour > 23 || tzMin > 59) return null
  }

  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return null
  return { ms, isDateOnly: false }
}

function formatDurationParts(absMs: number): string {
  if (absMs < MINUTE_MS) return "<1m"
  if (absMs < HOUR_MS) {
    return `${Math.floor(absMs / MINUTE_MS)}m`
  }
  if (absMs < DAY_MS) {
    const hours = Math.floor(absMs / HOUR_MS)
    const mins = Math.floor((absMs % HOUR_MS) / MINUTE_MS)
    return mins > 0 ? `${hours}h ${String(mins).padStart(2, "0")}m` : `${hours}h`
  }
  const days = Math.floor(absMs / DAY_MS)
  const hours = Math.floor((absMs % DAY_MS) / HOUR_MS)
  return hours > 0 ? `${days}d ${hours}h` : `${days}d`
}

export interface CountdownState {
  valid: boolean
  remainingMs: number
  overdue: boolean
  tone: Extract<Tone, "neutral" | "warn" | "bad">
  /** Fraction in [0, 1] for the deadline progress bar. */
  progress: number
  /** Primary human-readable remaining/overdue string (e.g. "3d 4h", "12h 05m", "45m", "Overdue by 2h"). */
  display: string
}

/** Pure helper computing countdown display text, tone escalation, and bar progress.
 * - Tone: `neutral` (>7d), `warn` (<=7d), `bad` (<=24h and overdue).
 * - Progress: `(now - start) / (target - start)` clamped to [0, 1] when valid `start < target` is given;
 *   otherwise `1 - remaining / COUNTDOWN_DEFAULT_WINDOW_MS` (14d window) clamped to [0, 1]. */
export function countdownState(target: string, start?: string, now: number = Date.now()): CountdownState {
  const parsedTarget = parseIsoDateMs(target)
  if (!parsedTarget || !Number.isFinite(now)) {
    return {
      valid: false,
      remainingMs: 0,
      overdue: false,
      tone: "neutral",
      progress: 0,
      display: typeof target === "string" && target.trim() ? target.trim() : "Invalid date",
    }
  }

  const remainingMs = parsedTarget.ms - now
  const overdue = remainingMs < 0

  let tone: CountdownState["tone"]
  if (remainingMs <= COUNTDOWN_BAD_MS) tone = "bad"
  else if (remainingMs <= COUNTDOWN_WARN_MS) tone = "warn"
  else tone = "neutral"

  let progress: number
  const parsedStart = start ? parseIsoDateMs(start) : null
  if (parsedStart && parsedStart.ms < parsedTarget.ms) {
    const ratio = (now - parsedStart.ms) / (parsedTarget.ms - parsedStart.ms)
    progress = Math.min(1, Math.max(0, ratio))
  } else {
    const ratio = 1 - remainingMs / COUNTDOWN_DEFAULT_WINDOW_MS
    progress = Math.min(1, Math.max(0, ratio))
  }

  let display: string
  if (remainingMs === 0) {
    display = "Due now"
  } else if (overdue) {
    const abs = -remainingMs
    display = abs < MINUTE_MS ? "Overdue" : `Overdue by ${formatDurationParts(abs)}`
  } else {
    display = formatDurationParts(remainingMs)
  }

  return {
    valid: true,
    remainingMs,
    overdue,
    tone,
    progress,
    display,
  }
}

/** Format the target date line for display. Date-only strings format in UTC so they never shift by a day. */
export function formatCountdownTarget(target: string): { text: string; isDateOnly: boolean } {
  const parsed = parseIsoDateMs(target)
  if (!parsed) {
    return { text: typeof target === "string" ? target : "", isDateOnly: true }
  }
  const date = new Date(parsed.ms)
  if (parsed.isDateOnly) {
    return {
      isDateOnly: true,
      text: date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }),
    }
  }
  return {
    isDateOnly: false,
    text: date.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }),
  }
}
