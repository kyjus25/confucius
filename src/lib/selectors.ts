import type { Card, Urgency } from "./types"
import { isStale } from "./format"

export type InboxView = "today" | "review" | "stale" | "know" | "responded" | "snoozed" | "done"

export const INBOX_VIEWS: readonly InboxView[] = [
  "today",
  "review",
  "stale",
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
  know: { label: "Know", description: "Updates and FYIs from your agents" },
  responded: { label: "Responded", description: "Answered cards awaiting agent follow-up" },
  snoozed: { label: "Snoozed", description: "Paused cards scheduled to return later" },
  done: { label: "Done", description: "Completed, resolved, and dismissed cards" },
}

/** Snoozed past its return time counts as open. The server sweeps on
 * read; this guard keeps stale data from rendering "returns 6d ago". */
export const isSnoozeOverdue = (c: Card, now = Date.now()) =>
  c.status === "snoozed" && !!c.snoozed_until && new Date(c.snoozed_until).getTime() <= now
export const isOpen = (c: Card) => c.status === "open" || isSnoozeOverdue(c)
export const isClosed = (c: Card) => ["done", "dismissed", "resolved", "withdrawn", "acknowledged"].includes(c.status)
export const isResponded = (c: Card) => c.status === "responded"

const urgencyRank: Record<Urgency, number> = { urgent: 0, today: 1, normal: 2 }

export function groupInbox(cards: Card[]) {
  const open = cards.filter((c) => c.intent !== "track" && c.intent !== "note" && isOpen(c))
  const byUrgencyThenTime = (a: Card, b: Card) => {
    const u = urgencyRank[a.urgency] - urgencyRank[b.urgency]
    if (u !== 0) return u
    return +new Date(b.updated_at) - +new Date(a.updated_at)
  }
  const fyi = open.filter((c) => c.intent === "know").sort(byUrgencyThenTime)
  const actionable = open.filter((c) => c.intent !== "know")
  const stale = actionable.filter((c) => isStale(c.created_at)).sort(byUrgencyThenTime)
  const fresh = actionable.filter((c) => !isStale(c.created_at))
  const today = fresh.filter((c) => c.urgency !== "normal").sort(byUrgencyThenTime)
  const review = fresh.filter((c) => c.urgency === "normal").sort(byUrgencyThenTime)
  const snoozed = cards.filter((c) => c.intent !== "track" && c.intent !== "note" && c.status === "snoozed" && !isSnoozeOverdue(c)).sort(byUrgencyThenTime)
  const responded = cards.filter((c) => c.intent !== "track" && c.intent !== "note" && c.status === "responded").sort(byUrgencyThenTime)
  // Done encompasses every terminal status: done, resolved,
  // dismissed, acknowledged, withdrawn. Responded is not done;
  // it is awaiting the agent. Matches the board Done column.
  const done = cards
    .filter((c) => c.intent !== "track" && c.intent !== "note" && isClosed(c))
    .sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at))
  return { today, review, stale, fyi, snoozed, responded, done, total: open.length }
}

export function needsAnswerCount(cards: Card[]) {
  return cards.filter((c) => c.intent !== "track" && c.intent !== "note" && c.intent !== "know" && isOpen(c)).length
}
