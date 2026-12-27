import type { Card, Urgency } from "./types"
import { isStale } from "./format"
import { expiryState, isExpired, type ExpiryState } from "./expiry"

export { expiryState, isExpired, type ExpiryState }

export type InboxView = "today" | "review" | "stale" | "expired" | "know" | "responded" | "snoozed" | "done"

export const INBOX_VIEWS: readonly InboxView[] = [
  "today",
  "review",
  "stale",
  "expired",
  "know",
  "responded",
  "snoozed",
  "done",
] as const

export function isInboxView(v: unknown): v is InboxView {
  return typeof v === "string" && (INBOX_VIEWS as readonly string[]).includes(v)
}

export const inboxViewMeta: Record<InboxView, { label: string; description: string }> = {
  today: { label: "Today", description: "Urgent and due-today cards" },
  review: { label: "Needs review", description: "Open cards waiting for your decision or action" },
  stale: { label: "Stale", description: "Open cards untouched for over 7 days" },
  expired: { label: "Expired", description: "Open cards past their expiry date, awaiting your decision or dismissal" },
  know: { label: "Know", description: "Updates and FYIs from your agents" },
  responded: { label: "Responded", description: "Answered cards awaiting agent follow-up" },
  snoozed: { label: "Snoozed", description: "Paused cards scheduled to return later" },
  done: { label: "Done", description: "Completed, resolved, and dismissed cards" },
}

/** Snoozed past its return time counts as open. The server sweeps on
 * read; this guard keeps stale data from rendering "returns 6d ago". */
export const isSnoozeOverdue = (c: Card, now = Date.now()) =>
  c.status === "snoozed" && !!c.snoozed_until && new Date(c.snoozed_until).getTime() <= now
export const isOpen = (c: Card, now = Date.now()) => c.status === "open" || isSnoozeOverdue(c, now)
export const isClosed = (c: Card) => ["done", "dismissed", "resolved", "withdrawn", "acknowledged"].includes(c.status)
export const isResponded = (c: Card) => c.status === "responded"

const urgencyRank: Record<Urgency, number> = { urgent: 0, today: 1, normal: 2 }

export function groupInbox(cards: Card[], now = Date.now()) {
  const open = cards.filter((c) => c.intent !== "track" && c.intent !== "note" && isOpen(c, now))
  const byUrgencyThenTime = (a: Card, b: Card) => {
    const u = urgencyRank[a.urgency] - urgencyRank[b.urgency]
    if (u !== 0) return u
    return +new Date(b.updated_at) - +new Date(a.updated_at)
  }
  const expired = open.filter((c) => isExpired(c, now)).sort(byUrgencyThenTime)
  const activeOpen = open.filter((c) => !isExpired(c, now))
  const fyi = activeOpen.filter((c) => c.intent === "know").sort(byUrgencyThenTime)
  const actionable = activeOpen.filter((c) => c.intent !== "know")
  const stale = actionable.filter((c) => isStale(c.created_at, now)).sort(byUrgencyThenTime)
  const fresh = actionable.filter((c) => !isStale(c.created_at, now))
  const today = fresh.filter((c) => c.urgency !== "normal").sort(byUrgencyThenTime)
  const review = fresh.filter((c) => c.urgency === "normal").sort(byUrgencyThenTime)
  const snoozed = cards
    .filter((c) => c.intent !== "track" && c.intent !== "note" && c.status === "snoozed" && !isSnoozeOverdue(c, now))
    .sort(byUrgencyThenTime)
  const responded = cards
    .filter((c) => c.intent !== "track" && c.intent !== "note" && c.status === "responded")
    .sort(byUrgencyThenTime)
  // Done encompasses every terminal status: done, resolved,
  // dismissed, acknowledged, withdrawn. Responded is not done;
  // it is awaiting the agent. Matches the board Done column.
  const done = cards
    .filter((c) => c.intent !== "track" && c.intent !== "note" && isClosed(c))
    .sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at))
  // Active open count excludes expired cards so expired decisions do not inflate review counts.
  return { today, review, stale, expired, fyi, snoozed, responded, done, total: activeOpen.length }
}

export function needsAnswerCount(cards: Card[], now = Date.now()) {
  return cards.filter(
    (c) => c.intent !== "track" && c.intent !== "note" && c.intent !== "know" && isOpen(c, now) && !isExpired(c, now),
  ).length
}
