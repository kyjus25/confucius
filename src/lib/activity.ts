import { agentName } from "./agents"
import { eventLabel, parseDeadline } from "./format"
import { answerDisplayLabel, answerSummary } from "./response"
import type { Card, DeliveryStatus, HistoryEntry, ResponseRound } from "./types"

export type KnownActivityKind = HistoryEntry["kind"] | "chat" | "event"

/** Extensible so unknown/legacy persisted history kinds never crash rendering. */
export type ActivityKind = KnownActivityKind | (string & {})

export interface ActivityActor {
  role: "owner" | "agent" | "system"
  id: string
  name: string
}

export interface ActivityItem {
  id: string
  kind: ActivityKind
  at: string
  atMs: number
  actor: ActivityActor
  label: string
  detail?: string
  /** Optional end ISO date/datetime for calendar events. */
  endAt?: string
  /** True when `at` is a date-only YYYY-MM-DD string (calendar events). */
  dateOnly?: boolean
  /** True for future-dated calendar events relative to `now`. */
  upcoming?: boolean
  /** Response round number when derived from a ResponseRound. */
  round?: number
  /** Delivery status carried from a ResponseRound. */
  delivery?: DeliveryStatus
  /** True when a chat message is a cross-agent suggestion. */
  suggestion?: boolean
}

export interface ActivityDayGroup {
  key: string
  label: string
  upcoming?: boolean
  items: ActivityItem[]
}

export interface ActivityOptions {
  now?: number
  /** Optional resolver for actor display names; defaults to `agentName`. */
  resolveActorName?: (id: string) => string
}

/** Max timestamp delta (ms) when deduplicating paired history + response round writes. */
export const ACTIVITY_DEDUPE_WINDOW_MS = 5_000

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/
const ROUND_PREFIX_RE = /^round\s+(\d+)\b/i

type InternalActivityItem = ActivityItem & { seq: number }

export function humanizeActivityKind(kind: string): string {
  const cleaned = kind.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ")
  if (!cleaned) return "Activity"
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}

function parseTimestampMs(value: string | undefined): number {
  if (!value) return Number.NEGATIVE_INFINITY
  const ms = parseDeadline(value).getTime()
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms
}

function makeActor(
  id: string | undefined,
  fallbackId: string,
  resolveName: (id: string) => string,
): ActivityActor {
  const safeId = id?.trim() || fallbackId?.trim() || "system"
  if (safeId === "owner") return { role: "owner", id: "owner", name: resolveName("owner") }
  if (safeId === "system") return { role: "system", id: "system", name: resolveName("system") }
  return { role: "agent", id: safeId, name: resolveName(safeId) }
}

function formatResponseRound(round: ResponseRound): { label: string; detail?: string } {
  const answers = round.answers ?? []
  if (answers.length === 1) {
    const a = answers[0]
    const answerText = a.displayLabel?.trim() || answerDisplayLabel(a)
    const label = round.round > 1 ? `Round ${round.round}: ${answerText}` : `Responded: ${answerText}`
    const prompt = a.prompt?.trim()
    return { label, detail: prompt || undefined }
  }
  if (answers.length > 1) {
    const label = round.round > 1 ? `Responded (Round ${round.round})` : `Responded (${answers.length} answers)`
    const detail = answers
      .map((a) => {
        const answerText = a.displayLabel?.trim() || answerDisplayLabel(a)
        const prompt = a.prompt?.trim()
        return prompt ? `${prompt}: ${answerText}` : answerText
      })
      .join("\n")
    return { label, detail }
  }
  const fallback = round.optionLabel?.trim() || round.note?.trim() || (answers.length ? answerSummary(answers) : "")
  return {
    label: fallback ? `Responded: ${fallback}` : "Responded",
    detail: undefined,
  }
}

function formatHistoryEntry(h: HistoryEntry): { label: string; detail?: string } {
  const note = h.note?.trim() ?? ""
  switch (h.kind) {
    case "created":
      return { label: note || "Card created" }
    case "updated":
      return { label: note || "Card updated" }
    case "responded":
      return { label: note || "Responded" }
    case "questions":
      return { label: note || "Added follow-up questions" }
    case "snoozed":
      return { label: note || "Snoozed" }
    case "dismissed":
      return {
        label: "Dismissed",
        detail: note && !/^dismissed\.?$/i.test(note) ? note : undefined,
      }
    case "done":
      return {
        label: "Marked done",
        detail: note && !/^marked done\.?$/i.test(note) ? note : undefined,
      }
    case "resolved":
      return {
        label: "Resolved",
        detail: note && !/^resolved\.?$/i.test(note) ? note : undefined,
      }
    case "acknowledged":
      return {
        label: "Acknowledged",
        detail: note && !/^acknowledged\.?$/i.test(note) ? note : undefined,
      }
    case "status_check":
      return { label: note || "Status check requested" }
    case "delivered":
      return { label: note || "Decision delivered" }
    case "withdrawn":
      return {
        label: "Withdrawn",
        detail: note && !/^withdrawn\.?$/i.test(note) ? note : undefined,
      }
    case "stale":
      return { label: note || "Marked stale" }
    case "expired":
      return { label: note || "Expired, awaiting owner" }
    default:
      return { label: note || humanizeActivityKind(String(h.kind ?? "")) }
  }
}

function findMatchingRound(
  rounds: readonly ResponseRound[],
  used: Set<number>,
  hAtMs: number,
  predicate: (r: ResponseRound) => boolean,
  preferredRound?: number,
): number {
  let bestIdx = -1
  let bestDelta = Number.POSITIVE_INFINITY

  for (let idx = 0; idx < rounds.length; idx++) {
    if (used.has(idx)) continue
    const r = rounds[idx]
    if (!predicate(r)) continue
    const rMs = parseTimestampMs(r.at)
    const delta = Number.isFinite(hAtMs) && Number.isFinite(rMs) ? Math.abs(rMs - hAtMs) : Number.POSITIVE_INFINITY
    const roundMatch = preferredRound !== undefined && r.round === preferredRound
    if (delta <= ACTIVITY_DEDUPE_WINDOW_MS || (roundMatch && delta <= 60_000)) {
      if (delta < bestDelta) {
        bestDelta = delta
        bestIdx = idx
      }
    }
  }

  return bestIdx
}

/**
 * Merges a card's history entries, response rounds, chat messages, and linked
 * calendar events into one unified, stably sorted activity stream.
 *
 * Deduplication rule:
 * - Submitting answers (`respond`) writes both a `ResponseRound` and a
 *   `history` entry with `kind: "responded"` at the same timestamp. We keep one
 *   richer entry derived from the `ResponseRound` (preserving round number,
 *   per-question answers, and delivery status) and drop the paired history row
 *   when timestamps match within `ACTIVITY_DEDUPE_WINDOW_MS` (5s) or match by
 *   round number within 60s.
 * - Dismissing a card (`dismiss`) writes both a zero-answer `ResponseRound`
 *   (carrying `note` + delivery) and a `history` entry with `kind: "dismissed"`.
 *   We merge them into a single `dismissed` entry carrying the reason and
 *   delivery status.
 *
 * Ordering rule:
 * - Future-dated calendar events (`kind === "event"` with `start_at > now`) are
 *   marked `upcoming: true` and placed first, ordered soonest-first so the next
 *   happening is immediately visible.
 * - All present and past items (history, responses, chat, and past/today events)
 *   follow in latest-first order to match the audit log, with stable causal
 *   tie-breaking for same-millisecond bursts.
 */
export function buildActivity(
  card: Pick<Card, "source_agent" | "history" | "responses" | "chat" | "events">,
  options: ActivityOptions = {},
): ActivityItem[] {
  const now = options.now ?? Date.now()
  const resolveName = options.resolveActorName ?? agentName
  const history = card.history ?? []
  const responses = card.responses ?? []
  const chat = card.chat ?? []
  const events = card.events ?? []

  const items: InternalActivityItem[] = []
  const usedRounds = new Set<number>()
  let nextSeq = 0

  // 1. Walk history entries in append order, upgrading paired responded/dismissed doubles.
  for (let i = 0; i < history.length; i++) {
    const h = history[i]
    const seq = nextSeq++
    const hAtMs = parseTimestampMs(h.at)

    if (h.kind === "responded") {
      const roundMatch = ROUND_PREFIX_RE.exec(h.note?.trim() ?? "")
      const preferredRound = roundMatch ? Number(roundMatch[1]) : undefined
      const matchedIdx = findMatchingRound(
        responses,
        usedRounds,
        hAtMs,
        (r) => (r.answers?.length ?? 0) > 0,
        preferredRound,
      )
      if (matchedIdx !== -1) {
        usedRounds.add(matchedIdx)
        const r = responses[matchedIdx]
        const { label, detail } = formatResponseRound(r)
        items.push({
          id: `response-${r.id}`,
          kind: "responded",
          at: r.at || h.at,
          atMs: parseTimestampMs(r.at || h.at),
          actor: makeActor("owner", card.source_agent, resolveName),
          label,
          detail,
          round: r.round,
          delivery: r.delivery,
          seq,
        })
        continue
      }
    }

    if (h.kind === "dismissed") {
      const matchedIdx = findMatchingRound(
        responses,
        usedRounds,
        hAtMs,
        (r) => (r.answers?.length ?? 0) === 0,
      )
      if (matchedIdx !== -1) {
        usedRounds.add(matchedIdx)
        const r = responses[matchedIdx]
        const reason = h.note?.trim() || r.note?.trim()
        items.push({
          id: `dismissed-${r.id}`,
          kind: "dismissed",
          at: h.at || r.at,
          atMs: parseTimestampMs(h.at || r.at),
          actor: makeActor(h.who, "owner", resolveName),
          label: "Dismissed",
          detail: reason && !/^dismissed\.?$/i.test(reason) ? reason : undefined,
          round: r.round,
          delivery: r.delivery,
          seq,
        })
        continue
      }
    }

    const { label, detail } = formatHistoryEntry(h)
    items.push({
      id: `history-${i}-${h.kind}-${h.at}`,
      kind: h.kind,
      at: h.at,
      atMs: hAtMs,
      actor: makeActor(h.who, card.source_agent, resolveName),
      label,
      detail,
      seq,
    })
  }

  // 2. Append any response rounds that had no paired history entry.
  for (let i = 0; i < responses.length; i++) {
    if (usedRounds.has(i)) continue
    const r = responses[i]
    const seq = nextSeq++
    const atMs = parseTimestampMs(r.at)
    if ((r.answers?.length ?? 0) === 0) {
      const reason = r.note?.trim()
      items.push({
        id: `dismissed-${r.id}`,
        kind: "dismissed",
        at: r.at,
        atMs,
        actor: makeActor("owner", card.source_agent, resolveName),
        label: "Dismissed",
        detail: reason && !/^dismissed\.?$/i.test(reason) ? reason : undefined,
        round: r.round,
        delivery: r.delivery,
        seq,
      })
    } else {
      const { label, detail } = formatResponseRound(r)
      items.push({
        id: `response-${r.id}`,
        kind: "responded",
        at: r.at,
        atMs,
        actor: makeActor("owner", card.source_agent, resolveName),
        label,
        detail,
        round: r.round,
        delivery: r.delivery,
        seq,
      })
    }
  }

  // 3. Merge chat messages (including cross-agent suggestions).
  for (let i = 0; i < chat.length; i++) {
    const m = chat[i]
    const seq = nextSeq++
    const atMs = parseTimestampMs(m.at)
    const body = m.body?.trim() ?? ""
    const attCount = m.attachments?.length ?? 0

    if (m.suggestion) {
      const summary = m.suggestion.summary?.trim() || body
      items.push({
        id: `chat-${m.id}`,
        kind: "chat",
        at: m.at,
        atMs,
        actor: makeActor(m.suggestion.by, m.from, resolveName),
        label: "Suggested a change",
        detail: summary || undefined,
        suggestion: true,
        seq,
      })
    } else {
      const attNote =
        attCount > 0 ? `${attCount} ${attCount === 1 ? "attachment" : "attachments"}` : undefined
      const label = body ? "Commented" : attCount > 0 ? "Shared an attachment" : "Commented"
      const detail =
        body && attNote
          ? `${body} (${attNote})`
          : body || (attCount > 0 ? m.attachments!.map((a) => a.name).join(", ") : undefined)
      items.push({
        id: `chat-${m.id}`,
        kind: "chat",
        at: m.at,
        atMs,
        actor: makeActor(m.from, card.source_agent, resolveName),
        label,
        detail,
        seq,
      })
    }
  }

  // 4. Merge linked calendar events.
  for (let i = 0; i < events.length; i++) {
    const ev = events[i]
    const seq = nextSeq++
    const dateOnly = DATE_ONLY_RE.test(ev.start_at)
    const atMs = parseTimestampMs(ev.start_at)
    const upcoming = Number.isFinite(atMs) && atMs > now
    items.push({
      id: `event-${ev.id}`,
      kind: "event",
      at: ev.start_at,
      atMs,
      actor: makeActor(ev.source_agent ?? card.source_agent, card.source_agent, resolveName),
      label: ev.title?.trim() || "Calendar event",
      detail: eventLabel(ev.start_at, ev.end_at),
      endAt: ev.end_at,
      dateOnly,
      upcoming,
      seq,
    })
  }

  const upcomingItems = items
    .filter((item) => item.upcoming)
    .sort((a, b) => a.atMs - b.atMs || a.seq - b.seq)

  const timelineItems = items
    .filter((item) => !item.upcoming)
    .sort((a, b) => {
      const aValid = Number.isFinite(a.atMs)
      const bValid = Number.isFinite(b.atMs)
      if (aValid && bValid && a.atMs !== b.atMs) return b.atMs - a.atMs
      if (aValid !== bValid) return aValid ? -1 : 1
      return b.seq - a.seq
    })

  return [...upcomingItems, ...timelineItems].map(({ seq: _seq, ...item }) => item)
}

function localDayKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

function formatDayGroupLabel(d: Date, nowDate: Date, yesterdayDate: Date): string {
  if (d.toDateString() === nowDate.toDateString()) return "Today"
  if (d.toDateString() === yesterdayDate.toDateString()) return "Yesterday"
  return d.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== nowDate.getFullYear() ? { year: "numeric" } : {}),
  })
}

/**
 * Groups an ordered list of activity items into day buckets:
 * - Pinned "Upcoming" group at the top for future-dated calendar events.
 * - "Today", "Yesterday", and formatted calendar dates for chronological items.
 */
export function groupActivityByDay(
  items: readonly ActivityItem[],
  now = Date.now(),
): ActivityDayGroup[] {
  const nowDate = new Date(now)
  const yesterdayDate = new Date(now)
  yesterdayDate.setDate(nowDate.getDate() - 1)

  const groups: ActivityDayGroup[] = []
  const byKey = new Map<string, ActivityDayGroup>()

  for (const item of items) {
    let key: string
    let label: string
    let upcoming = false

    if (item.upcoming) {
      key = "upcoming"
      label = "Upcoming"
      upcoming = true
    } else if (!Number.isFinite(item.atMs)) {
      key = "earlier"
      label = "Earlier"
    } else {
      const d = new Date(item.atMs)
      key = localDayKey(d)
      label = formatDayGroupLabel(d, nowDate, yesterdayDate)
    }

    let group = byKey.get(key)
    if (!group) {
      group = { key, label, ...(upcoming ? { upcoming: true } : {}), items: [] }
      byKey.set(key, group)
      groups.push(group)
    }
    group.items.push(item)
  }

  return groups
}
