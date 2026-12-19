import type { Ticket, Urgency } from "./types"
import { isStale } from "./format"

export const isOpen = (c: Ticket) => c.status === "open"
export const isClosed = (c: Ticket) => ["done", "dismissed", "resolved", "withdrawn", "acknowledged"].includes(c.status)
export const isResponded = (c: Ticket) => c.status === "responded"

const urgencyRank: Record<Urgency, number> = { now: 0, today: 1, whenever: 2 }

export function groupInbox(tickets: Ticket[]) {
  const open = tickets.filter((c) => c.kind !== "dashboard" && c.status === "open")
  const byUrgencyThenTime = (a: Ticket, b: Ticket) => {
    const u = urgencyRank[a.urgency] - urgencyRank[b.urgency]
    if (u !== 0) return u
    return +new Date(b.updated_at) - +new Date(a.updated_at)
  }
  const fyi = open.filter((c) => c.kind === "fyi").sort(byUrgencyThenTime)
  const actionable = open.filter((c) => c.kind !== "fyi")
  const stale = actionable.filter((c) => isStale(c.created_at)).sort(byUrgencyThenTime)
  const fresh = actionable.filter((c) => !isStale(c.created_at))
  const today = fresh.filter((c) => c.urgency !== "whenever").sort(byUrgencyThenTime)
  const review = fresh.filter((c) => c.urgency === "whenever").sort(byUrgencyThenTime)
  const snoozed = tickets.filter((c) => c.status === "snoozed").sort(byUrgencyThenTime)
  const responded = tickets.filter((c) => c.kind !== "dashboard" && c.status === "responded").sort(byUrgencyThenTime)
  // Done encompasses every terminal status: done, resolved,
  // dismissed, acknowledged, withdrawn. Responded is not done;
  // it is awaiting the agent. Matches the board Done column.
  const done = tickets
    .filter((c) => c.kind !== "dashboard" && isClosed(c))
    .sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at))
  return { today, review, stale, fyi, snoozed, responded, done, total: open.length }
}

export function needsAnswerCount(tickets: Ticket[]) {
  return tickets.filter((c) => c.kind !== "dashboard" && c.kind !== "fyi" && c.status === "open").length
}
