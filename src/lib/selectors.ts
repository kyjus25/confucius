import type { Card, Urgency } from "./types"
import { isStale } from "./format"

export const isOpen = (c: Card) => c.status === "open"
export const isClosed = (c: Card) => ["done", "dismissed", "resolved", "withdrawn", "acknowledged"].includes(c.status)
export const isResponded = (c: Card) => c.status === "responded"

const urgencyRank: Record<Urgency, number> = { urgent: 0, today: 1, normal: 2 }

export function groupInbox(cards: Card[]) {
  const open = cards.filter((c) => c.intent !== "track" && c.intent !== "note" && c.status === "open")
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
  const snoozed = cards.filter((c) => c.intent !== "track" && c.intent !== "note" && c.status === "snoozed").sort(byUrgencyThenTime)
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
  return cards.filter((c) => c.intent !== "track" && c.intent !== "note" && c.intent !== "know" && c.status === "open").length
}
