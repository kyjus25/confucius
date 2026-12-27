import type { Card } from "./types"
import { parseDeadline, relative } from "./format"

const DAY_MS = 24 * 60 * 60 * 1000

/** Window before expires_at when expiryState reports "soon". */
export const EXPIRING_SOON_MS = DAY_MS

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

export type ExpiryState = "none" | "active" | "soon" | "expired"

/**
 * Parse expires_at into the exact epoch ms when the card lapses.
 * - Date-only (YYYY-MM-DD) lapses at the end of that local calendar day
 *   (midnight starting the next day), matching deadlineTone semantics.
 * - Full ISO datetimes lapse at their parsed instant.
 * - Legacy/invalid values return null so renderers never crash.
 */
export function parseExpiryMs(value: string | undefined | null): number | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed) return null

  const dateOnly = DATE_ONLY_RE.exec(trimmed)
  if (dateOnly) {
    const year = Number(dateOnly[1])
    const month = Number(dateOnly[2])
    const day = Number(dateOnly[3])
    const check = new Date(year, month - 1, day)
    if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) {
      return null
    }
    return new Date(year, month - 1, day + 1).getTime()
  }

  const ms = new Date(trimmed).getTime()
  return Number.isNaN(ms) ? null : ms
}

/**
 * Derive expiry state for a card.
 *
 * Design choice:
 * - Only "open" and "snoozed" cards are eligible for expiry flagging.
 * - "responded" is excluded: once the owner answers, the card is awaiting the
 *   agent rather than owner debt.
 * - Frozen/terminal statuses ("done", "dismissed", "resolved", "withdrawn",
 *   "acknowledged") and unknown legacy statuses are never expired-flagged.
 * - Expiry NEVER changes status or auto-clears a card; it only marks and groups.
 */
export function expiryState(
  card: Pick<Card, "status" | "expires_at">,
  now = Date.now(),
): ExpiryState {
  if (card.status !== "open" && card.status !== "snoozed") return "none"
  const ms = parseExpiryMs(card.expires_at)
  if (ms === null) return "none"
  if (ms <= now) return "expired"
  if (ms - now <= EXPIRING_SOON_MS) return "soon"
  return "active"
}

export function isExpired(
  card: Pick<Card, "status" | "expires_at">,
  now = Date.now(),
): boolean {
  return expiryState(card, now) === "expired"
}

/** Compact date string for an expiry chip/metadata row (e.g. "Dec 24" or "Dec 24, 2025"). */
export function formatExpiryDate(value: string | undefined | null, now = Date.now()): string {
  if (typeof value !== "string" || !value.trim()) return ""
  const trimmed = value.trim()
  const d = parseDeadline(trimmed)
  if (Number.isNaN(d.getTime())) return trimmed
  return d.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}),
  })
}

/** Chip/banner label: "Expired Dec 24" (or "Expired" on unparseable legacy strings). */
export function expiredLabel(value: string | undefined | null, now = Date.now()): string {
  const date = formatExpiryDate(value, now)
  return date ? `Expired ${date}` : "Expired"
}

/** Relative time distance to/from the expiry instant, or null if invalid. */
export function expiryRelative(value: string | undefined | null, now = Date.now()): string | null {
  const ms = parseExpiryMs(value)
  if (ms === null) return null
  return relative(new Date(ms).toISOString(), now)
}
