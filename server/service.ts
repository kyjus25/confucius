// Business operations behind the Nitro handlers. Authorization boundary
// (PRD 5.8/5.13): the human decides/snoozes/dismisses; the owning agent
// pushes updates, follow-up questions, Done/Resolved/Withdrawn; cross-agent
// input lands in chat as a suggestion and can never mutate the card.
// Done/Resolved (and other terminal states) are frozen.

import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { badRequest, conflict, forbidden, notFound, payloadTooLarge } from "./errors"
import {
  listAgentDirectoryRaw,
  listAgents,
  ONLINE_WINDOW_MS,
  type AgentCardAggregateRow,
  type AgentRow,
  type Principal,
} from "./db"
import {
  deleteCalendarEvent,
  findCardsByDedupe,
  getBlockSubmission,
  getAttachment,
  getCalendarEvent,
  getResponse,
  getCard,
  getCardByDedupe,
  insertCalendarEvent,
  insertStandaloneAttachment,
  listAttachments,
  legacyEventId,
  listCalendarEvents,
  listCards,
  listRelationIndex,
  persistCard,
  pollResponses,
  searchCards,
  setAttachmentStorage,
  syncLegacyEvent,
  updateCalendarEvent,
  upsertBlockSubmission,
  type CalendarEventFilters,
  type StoredCalendarEvent,
  type StoredResponse,
  type CardFilters,
} from "./store"
import { scheduleDecisionWake, scheduleWake } from "./wake"
import { emitWebhookEvent } from "./webhooks"
import {
  scheduleCardPush,
  scheduleChatPush,
  shouldNotifyCardCreate,
  shouldNotifyCardUpdate,
  shouldNotifyChat,
  shouldNotifyFollowUp,
  type PushSender,
} from "./push"
import {
  assertEventRange,
  assertNoSelfRelations,
  findInteractiveBlock,
  validateAnswers,
  validateAttachments,
  validateFormSubmission,
  validatePollSubmission,
  validatePush,
  validateQuestions,
  type CalendarEventPatch,
  type CalendarEventPayload,
  type PushPayload,
} from "./validate"
import { hydrateCardRelations } from "../src/lib/relations"
import { buildResponseRound, answerSummary } from "../src/lib/response"
import { isExpired, parseExpiryMs } from "../src/lib/expiry"
import {
  ATTACHMENT_MAX_UPLOAD_BYTES,
  SCHEMA_VERSION,
  type Agent,
  type AgentCapability,
  type AgentCardStats,
  type AgentScope,
  type Attachment,
  type CalendarEvent,
  type Card,
  type CardIntent,
  type CardStatus,
  type ChatMessage,
  type HistoryEntry,
  type Question,
  type SearchResponse,
} from "../src/lib/types"
import type { ParsedSearchParams } from "../src/lib/search"

const TERMINAL: Card["status"][] = ["done", "dismissed", "resolved", "withdrawn", "acknowledged"]
const nowIso = () => new Date().toISOString()
const uid = () => crypto.randomUUID()

const agentDisplayName = (id: string) => listAgents().find((a) => a.id === id)?.name ?? id

/** Date model: deadline = must act by (stays on the card); calendar
 * events = when things happen (own resource, many per card);
 * expires_at = decision lapses. The old single event_at/event_end
 * push fields remain as a deprecated alias syncing one linked event,
 * so agents written against them keep working; new code uses
 * /api/calendar-events. */
function resolveLegacyAlias(
  cardId: string | null,
  provided: Set<string>,
  eventAt: string | null | undefined,
  eventEnd: string | null | undefined,
): { start: string; end?: string | null } | { delete: true } | null {
  if (!provided.has("event_at") && !provided.has("event_end")) return null
  if (provided.has("event_at") && !eventAt) {
    if (eventEnd) throw badRequest("event_end requires event_at")
    return { delete: true }
  }
  const existing = cardId ? getCalendarEvent(legacyEventId(cardId)) : null
  const start = provided.has("event_at") ? eventAt! : existing?.start_at
  if (!start) throw badRequest("event_end requires event_at")
  const end = provided.has("event_end") ? eventEnd : existing?.end_at
  assertEventRange(start, end)
  return { start, end }
}

function syncLegacyAlias(
  card: Card,
  provided: Set<string>,
  eventAt: string | null | undefined,
  eventEnd: string | null | undefined,
): Card {
  const resolved = resolveLegacyAlias(card.id, provided, eventAt, eventEnd)
  if (!resolved) return card
  if ("delete" in resolved) syncLegacyEvent(card, null, null)
  else syncLegacyEvent(card, resolved.start, resolved.end)
  return getCard(card.id) ?? card
}

function load(id: string): Card {
  const t = getCard(id)
  if (!t) throw notFound("Card not found")
  return t
}

function assertNotFrozen(t: Card) {
  if (TERMINAL.includes(t.status))
    throw conflict(
      `Card is ${t.status} and frozen. Push a new card with a new dedupe_key and link it via relates_to.`,
      { code: "frozen", card: t },
    )
}

function assertBaseUpdatedAt(t: Card, baseUpdatedAt?: string) {
  if (baseUpdatedAt === undefined) return
  const expected = baseUpdatedAt.trim()
  if (!expected) throw badRequest("Field base_updated_at must be a non-empty string")
  if (t.status === "responded") {
    throw conflict("Card was already responded to since you last loaded it.", {
      code: "already_responded",
      card: t,
    })
  }
  if (t.updated_at !== expected) {
    throw conflict("Card changed since you last loaded it.", {
      code: "stale",
      card: t,
    })
  }
}

function assertOwner(p: Principal, action: string) {
  if (p.role !== "owner") throw forbidden(`Only the owner can ${action}`)
}

function assertOwningAgentOrOwner(t: Card, p: Principal, action: string) {
  if (p.role === "agent" && t.source_agent !== p.agentId)
    throw forbidden(`Only the owning agent (${agentDisplayName(t.source_agent)}) can ${action}; cross-agent changes are suggestions via chat`)
}

/** Explicit scope & capability descriptor derived directly from the
 * authorization boundaries above (assertOwner, assertOwningAgentOrOwner)
 * and the agent route handlers. All authenticated agents can read all
 * cards, decisions, search results, calendar events, and attachments;
 * writes stay scoped to the owning agent and self-profile; owner-only
 * actions remain explicitly false. */
export const AGENT_SCOPE: AgentScope = "read-all-write-own"

export const AGENT_CAPABILITIES: readonly AgentCapability[] = [
  { id: "cards:read_all", label: "Read all cards & decisions", allowed: true },
  { id: "cards:push", label: "Push cards", allowed: true },
  { id: "cards:patch_own", label: "Patch & close own cards", allowed: true },
  { id: "decisions:poll", label: "Read decisions, ack own", allowed: true },
  { id: "chat:post", label: "Chat (suggestions cross-agent)", allowed: true },
  { id: "calendar:own_cards", label: "Read calendar events, edit own", allowed: true },
  { id: "attachments:own", label: "Read attachments, upload own", allowed: true },
  { id: "profile:self", label: "Edit own profile", allowed: true },
  { id: "cards:decide", label: "Decide, dismiss, or snooze", allowed: false },
  { id: "agents:enroll", label: "Enroll agents", allowed: false },
  { id: "agents:manage", label: "Manage keys & wake URL", allowed: false },
] as const

const ALL_STATUSES: readonly CardStatus[] = [
  "open",
  "responded",
  "done",
  "dismissed",
  "snoozed",
  "resolved",
  "withdrawn",
  "acknowledged",
]
const ALL_INTENTS: readonly CardIntent[] = ["decide", "act", "know", "track", "note"]

export function emptyAgentCardStats(): AgentCardStats {
  return {
    total: 0,
    open: 0,
    responded: 0,
    snoozed: 0,
    done: 0,
    byStatus: {
      open: 0,
      responded: 0,
      done: 0,
      dismissed: 0,
      snoozed: 0,
      resolved: 0,
      withdrawn: 0,
      acknowledged: 0,
    },
    byIntent: {
      decide: 0,
      act: 0,
      know: 0,
      track: 0,
      note: 0,
    },
  }
}

export function aggregateAgentCardStats(rows: readonly AgentCardAggregateRow[]): {
  stats: AgentCardStats
  lastCardActivity: string | null
} {
  const stats = emptyAgentCardStats()
  let lastCardActivity: string | null = null
  let lastActivityMs = -Infinity

  for (const row of rows) {
    const count = Number(row.count) || 0
    if (count <= 0) continue
    stats.total += count
    if ((ALL_STATUSES as readonly string[]).includes(row.status)) {
      const status = row.status as CardStatus
      stats.byStatus[status] += count
      if (status === "open") stats.open += count
      else if (status === "responded") stats.responded += count
      else if (status === "snoozed") stats.snoozed += count
      else if (TERMINAL.includes(status)) stats.done += count
    }
    if ((ALL_INTENTS as readonly string[]).includes(row.intent)) {
      stats.byIntent[row.intent as CardIntent] += count
    }
    if (row.last_activity) {
      const ms = new Date(row.last_activity).getTime()
      if (!Number.isNaN(ms) && ms > lastActivityMs) {
        lastActivityMs = ms
        lastCardActivity = row.last_activity
      } else if (lastCardActivity === null) {
        lastCardActivity = row.last_activity
      }
    }
  }

  return { stats, lastCardActivity }
}

/** Directory view for the owner; agent callers keep the existing basic
 * agent list payload without cross-agent stats or key revocation state. */
export function listAgentsFor(p: Principal, now = Date.now()): Agent[] | AgentRow[] {
  if (p.role !== "owner") return listAgents()
  returnOverdueSnoozed(now)
  const { agents, keyStates, cardAggregates } = listAgentDirectoryRaw()
  const rowsByAgent = new Map<string, AgentCardAggregateRow[]>()
  for (const row of cardAggregates) {
    const list = rowsByAgent.get(row.source_agent)
    if (list) list.push(row)
    else rowsByAgent.set(row.source_agent, [row])
  }

  return agents.map((r) => {
    const keyState = keyStates.get(r.id)
    const hasKey = keyState?.hasKey ?? false
    const keyRevoked = keyState?.keyRevoked ?? false
    const keyRevokedAt = keyState?.keyRevokedAt ?? null
    const keyPrefix = keyState?.keyPrefix || r.key_prefix
    const lastSeen = r.last_seen ?? r.created_at
    const lastSeenMs = new Date(lastSeen).getTime()
    const online = hasKey && !keyRevoked && !Number.isNaN(lastSeenMs) && now - lastSeenMs < ONLINE_WINDOW_MS
    const { stats, lastCardActivity } = aggregateAgentCardStats(rowsByAgent.get(r.id) ?? [])
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      owner: r.owner,
      keyPrefix,
      lastSeen,
      online,
      pfpUrl: r.pfp_path ? `/api/avatars/agent/${r.id}` : undefined,
      wakeUrl: r.wake_url ?? undefined,
      hasWakeToken: !!r.wake_token,
      createdAt: r.created_at,
      hasWakeUrl: !!r.wake_url,
      hasWakeSecret: !!r.wake_token,
      hasKey,
      keyRevoked,
      keyRevokedAt,
      lastCardActivity,
      scope: AGENT_SCOPE,
      capabilities: AGENT_CAPABILITIES.map((c) => ({ ...c })),
      stats,
    }
  })
}

const log = (t: Card, who: HistoryEntry["who"], kind: HistoryEntry["kind"], note: string): Card => ({
  ...t,
  history: [...t.history, { at: nowIso(), who, kind, note }],
})

// --- Reads -------------------------------------------------------------------

/** A snoozed card whose return time has passed goes back to open.
 * Both the background sweep (server/snooze-sweep.ts) and card reads call
 * returnOverdueSnoozed, so a card returns on time with the app closed and
 * is never served as snoozed past its deadline. */
export function isSnoozeOverdue(t: Pick<Card, "status" | "snoozed_until">, now = Date.now()): boolean {
  if (t.status !== "snoozed" || !t.snoozed_until) return false
  const until = new Date(t.snoozed_until).getTime()
  return !Number.isNaN(until) && until <= now
}

/** Return every overdue card to open (persisted, with a system history entry
 * and the usual card.updated live event) and notify once per inbox card.
 * Reading and persisting is synchronous, so whichever caller gets here first
 * is the only one that sees the card as snoozed, and the only one to notify. */
export function returnOverdueSnoozed(now = Date.now(), opts?: { sender?: PushSender }): Card[] {
  return listCards({ status: "snoozed" })
    .filter((t) => isSnoozeOverdue(t, now))
    .map((t) => {
      const saved = persistCard(
        log(
          { ...t, status: "open" as const, snoozed_until: undefined, updated_at: nowIso() },
          "system",
          "snoozed",
          "Snooze ended, returned to inbox",
        ),
      )
      if (shouldNotifyCardUpdate(t, saved)) scheduleCardPush(saved, { sender: opts?.sender })
      return saved
    })
}

export const EXPIRED_HISTORY_NOTE = "Expired, awaiting owner"

/**
 * Mark newly expired open cards on read (parity with returnOverdueSnoozed).
 *
 * Design invariants:
 * - Expiry NEVER auto-clears, auto-dismisses, auto-resolves, or changes status.
 * - Frozen/terminal statuses, responded cards, and still-snoozed cards are not
 *   marked here (snoozed cards are marked once returnOverdueSnoozed opens them).
 * - Deduplicated: writes ONE system history entry per expiry window (only when
 *   no system "expired" entry exists at or after the parsed expires_at instant).
 * - Persisting emits SSE card.updated (and dashboard.updated for track cards).
 * - Does NOT wake the owning agent: the owner decides archive behavior first.
 */
export function markExpiredCards(now = Date.now()): Card[] {
  const at = new Date(now).toISOString()
  return listCards({ status: "open", hasExpiresAt: true })
    .filter((t) => {
      if (!isExpired(t, now)) return false
      const expMs = parseExpiryMs(t.expires_at)
      if (expMs === null) return false
      return !t.history.some((h) => {
        if (h.who !== "system" || h.kind !== "expired") return false
        const hMs = new Date(h.at).getTime()
        return !Number.isNaN(hMs) && hMs >= expMs
      })
    })
    .map((t) =>
      persistCard({
        ...t,
        history: [...t.history, { at, who: "system" as const, kind: "expired" as const, note: EXPIRED_HISTORY_NOTE }],
      }),
    )
}

function hydrateCardsFor(p: Principal, cards: Card[]): Card[] {
  if (cards.length === 0) return cards
  const index = listRelationIndex()
  return hydrateCardRelations(cards, index, { role: p.role, agentId: p.agentId })
}

function hydrateCardFor(p: Principal, card: Card): Card {
  return hydrateCardsFor(p, [card])[0]
}

export function listCardsFor(p: Principal, filters: CardFilters): Card[] {
  returnOverdueSnoozed()
  markExpiredCards()
  const cards = listCards(filters)
  return hydrateCardsFor(p, cards)
}

export function searchCardsFor(_p: Principal, params: ParsedSearchParams, now?: number): SearchResponse {
  returnOverdueSnoozed(now)
  return searchCards(params, { now })
}

export function getCardFor(p: Principal, id: string): Card {
  returnOverdueSnoozed()
  markExpiredCards()
  const t = load(id)
  return hydrateCardFor(p, t)
}

// --- Push (create-or-update by dedupe_key) -------------------------------------

const PATCHABLE = [
  "intent", "title", "short_title", "summary", "recommendation", "waiting_on", "urgency", "tags",
  "expires_at", "deadline", "links", "relates_to", "relations", "dashboard", "components", "questions", "provenance", "attachments",
] as const

const URGENCY_RANK = { urgent: 0, today: 1, normal: 2 } as const

/** Escalating a snoozed card's urgency wakes it back to open. Shared by pushCard and patchCard. */
export function wakeIfSnoozedAndEscalated<T extends Pick<Card, "status" | "urgency" | "snoozed_until">>(
  prev: Pick<Card, "status" | "urgency">,
  next: T,
): T {
  if (prev.status === "snoozed" && URGENCY_RANK[next.urgency] < URGENCY_RANK[prev.urgency]) {
    return { ...next, status: "open", snoozed_until: undefined }
  }
  return next
}

export function pushCard(p: Principal, payload: PushPayload): Card {
  let source: string | undefined = payload.source_agent
  if (p.role === "agent") {
    if (source && source !== p.agentId) throw forbidden("Agents can only push cards as themselves")
    source = p.agentId
  }

  let existing: Card | null = null
  if (source) {
    existing = getCardByDedupe(source, payload.dedupe_key)
  } else {
    const matches = findCardsByDedupe(payload.dedupe_key)
    if (matches.length === 1) {
      existing = matches[0]
      source = existing.source_agent
    } else if (matches.length > 1) {
      throw badRequest(`dedupe_key "${payload.dedupe_key}" exists for multiple agents; pass source_agent`)
    }
  }
  if (!source) throw badRequest("source_agent is required to create a card")

  const at = nowIso()
  if (existing) {
    assertOwningAgentOrOwner(existing, p, "update this card")
    assertNotFrozen(existing)
    const provided = new Set(payload.provided)
    if (provided.has("relations") && payload.relations) assertNoSelfRelations(existing.id, payload.relations)
    let next: Card = { ...existing, updated_at: at }
    for (const f of PATCHABLE) {
      if (!provided.has(f) && !(f === "intent" && provided.has("kind"))) continue
      if (f === "attachments") next.attachments = payload.attachments
      else if (f === "expires_at" || f === "deadline") next[f] = payload[f] ?? undefined
      else if (f === "dashboard") next.dashboard = payload.dashboard ?? undefined
      else (next as unknown as Record<string, unknown>)[f] = (payload as unknown as Record<string, unknown>)[f]
    }
    next = wakeIfSnoozedAndEscalated(existing, next)
    resolveLegacyAlias(existing.id, provided, payload.event_at, payload.event_end)
    const note = payload.change_note ?? "Updated in place"
    next.change_note = note
    next.history_summary = [...existing.history_summary, note]
    const saved = persistCard(log(next, source as Card["source_agent"], "updated", note))
    const finalCard = syncLegacyAlias(saved, provided, payload.event_at, payload.event_end)
    if (p.role === "agent" && shouldNotifyCardUpdate(existing, finalCard)) scheduleCardPush(finalCard)
    return hydrateCardFor(p, finalCard)
  }

  const provided = new Set(payload.provided)
  resolveLegacyAlias(null, provided, payload.event_at, payload.event_end)
  const cardId = uid()
  const relations = payload.relations ?? []
  assertNoSelfRelations(cardId, relations)
  const created: Card = {
    id: cardId,
    schema_version: payload.schema_version,
    created_at: at,
    updated_at: at,
    expires_at: payload.expires_at ?? undefined,
    deadline: payload.deadline ?? undefined,
    events: [],
    source_agent: source as Card["source_agent"],
    intent: payload.intent,
    title: payload.title,
    short_title: payload.short_title,
    summary: payload.summary,
    recommendation: payload.recommendation,
    waiting_on: payload.waiting_on,
    urgency: payload.urgency,
    tags: payload.tags,
    status: "open",
    dedupe_key: payload.dedupe_key,
    change_note: payload.change_note,
    links: payload.links,
    relates_to: payload.relates_to,
    relations,
    dashboard: payload.dashboard ?? undefined,
    components: payload.components,
    questions: payload.questions,
    responses: [],
    provenance: payload.provenance ?? { basis: "Pushed by agent", infoAge: at, confidence: "high" },
    history: [{ at, who: source as Card["source_agent"], kind: "created", note: payload.change_note ?? "Card created" }],
    history_summary: payload.change_note ? [payload.change_note] : [],
    chat: [],
    attachments: payload.attachments,
  }
  const finalCard = syncLegacyAlias(persistCard(created), provided, payload.event_at, payload.event_end)
  if (p.role === "agent" && shouldNotifyCardCreate(finalCard)) scheduleCardPush(finalCard)
  return hydrateCardFor(p, finalCard)
}

// --- Patch ---------------------------------------------------------------------

export function patchCard(p: Principal, id: string, patch: Partial<PushPayload> & { change_note?: string }): Card {
  const t = load(id)
  assertOwningAgentOrOwner(t, p, "patch this card")
  assertNotFrozen(t)
  if (patch.relations !== undefined) assertNoSelfRelations(t.id, patch.relations)
  let next: Card = { ...t, updated_at: nowIso() }
  for (const f of PATCHABLE) {
    if (!(f in patch)) continue
    if (f === "attachments") continue // attachments change via push/upload only
    if (f === "expires_at" || f === "deadline") next[f] = patch[f] ?? undefined
    else if (f === "dashboard") next.dashboard = patch.dashboard ?? undefined
    else (next as unknown as Record<string, unknown>)[f] = (patch as unknown as Record<string, unknown>)[f]
  }
  next = wakeIfSnoozedAndEscalated(t, next)
  const provided = new Set(Object.keys(patch))
  resolveLegacyAlias(t.id, provided, patch.event_at, patch.event_end)
  if (patch.schema_version) next.schema_version = SCHEMA_VERSION
  const note = patch.change_note ?? "Updated"
  next.change_note = note
  next.history_summary = [...t.history_summary, note]
  const saved = persistCard(log(next, t.source_agent, "updated", note))
  const finalCard = syncLegacyAlias(saved, provided, patch.event_at, patch.event_end)
  if (p.role === "agent" && shouldNotifyCardUpdate(t, finalCard)) scheduleCardPush(finalCard)
  return hydrateCardFor(p, finalCard)
}

// --- Calendar events -----------------------------------------------------------
// Own resource linked to a card/dashboard card by card_id.
// Reads are open to all authenticated principals (matching cards);
// writes (create, patch, delete) stay restricted to the owning agent
// and owner (403 for cross-agent mutations). Events are not card
// mutations, so a frozen card can still gain a historical event; the
// calendar hides terminal cards' events either way.

function loadCardForEventRead(cardId: string): Card {
  const t = getCard(cardId)
  if (!t) throw notFound(`Card not found: ${cardId} (card_id must be an existing card id)`)
  return t
}

function loadCardForEventWrite(p: Principal, cardId: string, action: string): Card {
  const t = loadCardForEventRead(cardId)
  assertOwningAgentOrOwner(t, p, action)
  return t
}

function loadCalendarEventRead(id: string): StoredCalendarEvent {
  const ev = getCalendarEvent(id)
  if (!ev) throw notFound("Calendar event not found")
  return ev
}

function loadCalendarEventWrite(p: Principal, id: string, action: string): StoredCalendarEvent {
  const ev = loadCalendarEventRead(id)
  if (p.role === "agent" && ev.source_agent !== p.agentId) {
    throw forbidden(`Only the owning agent (${agentDisplayName(ev.source_agent)}) can ${action}`)
  }
  return ev
}

export function listCalendarEventsFor(_p: Principal, filters: CalendarEventFilters): StoredCalendarEvent[] {
  if (filters.cardId) loadCardForEventRead(filters.cardId)
  return listCalendarEvents(filters)
}

export function getCalendarEventFor(_p: Principal, id: string): StoredCalendarEvent {
  return loadCalendarEventRead(id)
}

export function createCalendarEvent(p: Principal, payload: CalendarEventPayload): StoredCalendarEvent {
  let cardId = payload.card_id
  if (!cardId && payload.card) {
    // Inline shorthand: one call calendars the happening AND creates
    // its provenance card (note intent unless overridden: calendar/
    // search/history only, never dashboard or inbox).
    const inline = payload.card
    const card = pushCard(p, validatePush({
      intent: "note",
      urgency: "normal",
      ...inline,
      title: inline.title ?? payload.title,
      summary: inline.summary ?? payload.title,
      dedupe_key: inline.dedupe_key ?? `calendar:${payload.title}:${payload.start_at}`,
    }))
    cardId = card.id
  }
  if (!cardId) throw badRequest("Calendar events require a card: pass card_id or inline card")
  loadCardForEventWrite(p, cardId, "add calendar events to this card")
  const at = nowIso()
  const ev: CalendarEvent = {
    id: uid(),
    card_id: cardId,
    title: payload.title,
    start_at: payload.start_at,
    end_at: payload.end_at,
    created_at: at,
    updated_at: at,
  }
  return insertCalendarEvent(ev, p.agentId)
}

export function patchCalendarEvent(p: Principal, id: string, patch: CalendarEventPatch): StoredCalendarEvent {
  const existing = loadCalendarEventWrite(p, id, "update this calendar event")
  if (patch.card_id && patch.card_id !== existing.card_id) {
    loadCardForEventWrite(p, patch.card_id, "move calendar events to this card")
  }
  const next: CalendarEvent = {
    id: existing.id,
    card_id: patch.card_id === undefined ? existing.card_id : patch.card_id!,
    title: patch.title ?? existing.title,
    start_at: patch.start_at ?? existing.start_at,
    end_at: patch.end_at === undefined ? existing.end_at : (patch.end_at ?? undefined),
    created_at: existing.created_at,
    updated_at: nowIso(),
  }
  assertEventRange(next.start_at, next.end_at)
  return updateCalendarEvent(next)
}

export function deleteCalendarEventFor(p: Principal, id: string): void {
  loadCalendarEventWrite(p, id, "delete this calendar event")
  deleteCalendarEvent(id)
}

// --- Human actions ---------------------------------------------------------------

export function respond(p: Principal, id: string, answersRaw: unknown, baseUpdatedAt?: string): Card {
  assertOwner(p, "respond to cards")
  const t = load(id)
  assertNotFrozen(t)
  assertBaseUpdatedAt(t, baseUpdatedAt)
  if (t.questions.length === 0) throw conflict("Card has no questions to answer", { card: t })
  const answers = validateAnswers(t, answersRaw)
  const at = nowIso()
  const round = t.responses.length + 1
  const submission = buildResponseRound(answers, round, at, `dec-${uid()}`)
  const next: Card = {
    ...t,
    status: "responded",
    updated_at: at,
    change_note: `Round ${round} answered`,
    responses: [...t.responses, submission],
  }
  const saved = persistCard(log(next, "owner", "responded", `Round ${round}: ${answerSummary(answers)}`))
  scheduleDecisionWake(saved)
  void emitWebhookEvent(saved, "confucius.decide")
  return hydrateCardFor(p, saved)
}

export function dismiss(p: Principal, id: string, reason: string, baseUpdatedAt?: string): Card {
  assertOwner(p, "dismiss cards")
  const t = load(id)
  assertNotFrozen(t)
  assertBaseUpdatedAt(t, baseUpdatedAt)
  if (!reason?.trim()) throw badRequest("Dismissal requires a reason")
  const at = nowIso()
  const round = t.responses.length + 1
  // A dismissal is a decision round with a note instead of answers (the
  // agents page renders it as "Dismissed"); buildResponseRound assumes >=1.
  const dismissal: Card["responses"][number] = {
    id: `dec-${uid()}`,
    round,
    at,
    answers: [],
    note: reason.trim(),
    delivery: "recorded",
    attempts: 1,
  }
  const next: Card = {
    ...t,
    status: "dismissed",
    updated_at: at,
    resolution: { kind: "Dismissed", at, detail: `“${reason.trim()}”` },
    responses: [...t.responses, dismissal],
  }
  const saved = persistCard(log(next, "owner", "dismissed", reason.trim()))
  scheduleDecisionWake(saved)
  void emitWebhookEvent(saved, "confucius.dismissed")
  return hydrateCardFor(p, saved)
}

export function snooze(p: Principal, id: string, until: string, label?: string, baseUpdatedAt?: string): Card {
  assertOwner(p, "snooze cards")
  const t = load(id)
  assertNotFrozen(t)
  assertBaseUpdatedAt(t, baseUpdatedAt)
  if (!until || Number.isNaN(new Date(until).getTime())) throw badRequest("snooze requires a valid `until` ISO timestamp")
  const next: Card = { ...t, status: "snoozed", snoozed_until: until, updated_at: nowIso() }
  return hydrateCardFor(p, persistCard(log(next, "owner", "snoozed", `Snoozed ${label ?? until}`)))
}

export function unsnooze(p: Principal, id: string): Card {
  assertOwner(p, "unsnooze cards")
  const t = load(id)
  assertNotFrozen(t)
  const next: Card = { ...t, status: "open", snoozed_until: undefined, updated_at: nowIso() }
  return hydrateCardFor(p, persistCard(log(next, "owner", "snoozed", "Unsnoozed")))
}

export function acknowledge(p: Principal, id: string): Card {
  assertOwner(p, "acknowledge cards")
  const t = load(id)
  if (t.intent !== "know" || t.status !== "open") return hydrateCardFor(p, t)
  const at = nowIso()
  const next: Card = { ...t, status: "acknowledged", updated_at: at, resolution: { kind: "Acknowledged", at, detail: "Opened." } }
  return hydrateCardFor(p, persistCard(log(next, "owner", "acknowledged", "FYI opened")))
}

export function statusCheck(p: Principal, id: string): Card {
  assertOwner(p, "request a status check")
  const t = load(id)
  assertNotFrozen(t)
  // Recorded for the owning agent to poll; Confucius itself never simulates
  // the agent. The agent re-verifies and patches/withdraws the card.
  const note = t.intent === "track" ? "Asked agent to recalculate" : "Asked agent to check status"
  const saved = persistCard(log(t, "owner", "status_check", note))
  scheduleWake(saved, "status_check")
  return hydrateCardFor(p, saved)
}

export function submitBlock(p: Principal, cardId: string, blockId: string, body: Record<string, unknown>): Card {
  assertOwner(p, "submit poll or form responses")
  const t = load(cardId)
  assertNotFrozen(t)
  const block = findInteractiveBlock(t.components, blockId)
  if (!block) throw notFound(`Interactive block "${blockId}" not found on this card`)
  const existing = getBlockSubmission(t.id, block.id)
  const at = nowIso()

  if (block.type === "poll") {
    const payload = validatePollSubmission(block, body)
    if (block.allow_change === false && existing?.kind === "poll") {
      throw conflict("This poll does not allow changing your vote")
    }
    upsertBlockSubmission(t.id, block.id, "poll", payload, at)
    const action = existing?.kind === "poll" ? "Changed vote" : "Voted"
    const note = `${action} on "${block.question}": ${payload.optionLabel ?? payload.optionId}`
    const saved = persistCard(log({ ...t, updated_at: at }, "owner", "responded", note))
    scheduleWake(saved, "poll", { block_id: block.id })
    return hydrateCardFor(p, saved)
  }

  const payload = validateFormSubmission(block, body)
  upsertBlockSubmission(t.id, block.id, "form", payload, at)
  const count = Object.keys(payload.answers).length
  const label = block.title ?? block.id
  const action = existing?.kind === "form" ? "Updated form" : "Submitted form"
  const note = `${action} "${label}" (${count} ${count === 1 ? "field" : "fields"})`
  const saved = persistCard(log({ ...t, updated_at: at }, "owner", "responded", note))
  scheduleWake(saved, "form", { block_id: block.id })
  return hydrateCardFor(p, saved)
}

// --- Agent actions ---------------------------------------------------------------

function closeOut(t: Card, status: Card["status"], kind: HistoryEntry["kind"], resolutionKind: NonNullable<Card["resolution"]>["kind"], detail: string, who: HistoryEntry["who"]): Card {
  const at = nowIso()
  const next: Card = { ...t, status, updated_at: at, change_note: undefined, resolution: { kind: resolutionKind, at, detail } }
  return persistCard(log(next, who, kind, detail))
}

export function markDone(p: Principal, id: string, detail?: string): Card {
  const t = load(id)
  assertOwningAgentOrOwner(t, p, "mark this card Done")
  if (t.status !== "responded") throw conflict("Only a responded card can be marked Done")
  const text = detail?.trim() || `${agentDisplayName(t.source_agent)} marked it Done.`
  return hydrateCardFor(p, closeOut(t, "done", "done", "Done", text, t.source_agent))
}

export function resolveCard(p: Principal, id: string, detail?: string): Card {
  const t = load(id)
  assertOwningAgentOrOwner(t, p, "resolve this card")
  assertNotFrozen(t)
  const text = detail?.trim() || `${agentDisplayName(t.source_agent)} resolved it.`
  return hydrateCardFor(p, closeOut(t, "resolved", "resolved", "Resolved", text, t.source_agent))
}

export function withdrawCard(p: Principal, id: string, detail?: string): Card {
  const t = load(id)
  assertOwningAgentOrOwner(t, p, "withdraw this card")
  assertNotFrozen(t)
  const text = detail?.trim() || "Withdrawn by agent (resolved elsewhere)."
  return hydrateCardFor(p, closeOut(t, "withdrawn", "withdrawn", "Withdrawn", text, t.source_agent))
}

export function addQuestions(p: Principal, id: string, questionsRaw: unknown, note?: string): Card {
  const t = load(id)
  assertOwningAgentOrOwner(t, p, "add follow-up questions")
  if (t.status !== "responded") throw conflict("Follow-up questions require a responded card")
  const questions: Question[] = validateQuestions(questionsRaw)
  if (questions.length === 0) throw badRequest("questions must be a non-empty array")
  const text = note?.trim() || `${agentDisplayName(t.source_agent)}: ${questions.length} follow-up question${questions.length === 1 ? "" : "s"}`
  const next: Card = { ...t, status: "open", questions, updated_at: nowIso(), change_note: text }
  const saved = persistCard(log(next, t.source_agent, "questions", text))
  if (p.role === "agent" && shouldNotifyFollowUp(saved)) scheduleCardPush(saved, { kind: "follow-up" })
  return hydrateCardFor(p, saved)
}

// --- Chat ------------------------------------------------------------------------

/** Resolve chat attachments that name an already uploaded file. The upload
 * created the attachment row, so the message takes that row over (it moves from
 * the card, or from standalone, to the message) instead of inserting the same
 * id a second time. Ids with no stored file pass through as plain metadata. */
function claimChatAttachments(p: Principal, t: Card, requested: Attachment[], isSuggestion: boolean) {
  const attachments: Attachment[] = []
  const standaloneIds: string[] = []
  const seen = new Set<string>()
  for (const a of requested) {
    if (seen.has(a.id)) continue
    seen.add(a.id)
    const stored = getAttachment(a.id)
    if (!stored) {
      attachments.push(a)
      continue
    }
    if (stored.card_id && stored.card_id !== t.id) throw badRequest("Attachment belongs to another card")
    if (t.chat.some((m) => m.attachments?.some((x) => x.id === a.id)))
      throw conflict("Attachment is already on another message in this thread")
    if (p.role === "agent" && stored.from !== p.agentId && (isSuggestion || !stored.card_id))
      throw forbidden("Agents can only send attachments they uploaded")
    if (!stored.card_id) standaloneIds.push(a.id)
    // Stored metadata wins over whatever the client echoed back.
    attachments.push({ id: stored.id, name: stored.name, size: stored.size, mime: stored.mime, from: stored.from })
  }
  return { attachments, standaloneIds, cardAttachments: t.attachments.filter((a) => !seen.has(a.id)) }
}

export function postChat(p: Principal, id: string, body: string, attachmentsRaw?: unknown): Card {
  const t = load(id)
  assertNotFrozen(t)
  if (!body?.trim() && !attachmentsRaw) throw badRequest("Chat message requires a body or attachments")
  const isSuggestion = p.role === "agent" && t.source_agent !== p.agentId
  const claimed = attachmentsRaw
    ? claimChatAttachments(p, t, validateAttachments(attachmentsRaw, p.agentId), isSuggestion)
    : undefined
  const attachments = claimed?.attachments
  const msg: ChatMessage = isSuggestion
    ? {
        id: uid(),
        at: nowIso(),
        from: p.agentId as ChatMessage["from"],
        body: body ?? "",
        attachments,
        suggestion: { by: p.agentId as NonNullable<ChatMessage["suggestion"]>["by"], summary: body ?? "" },
      }
    : { id: uid(), at: nowIso(), from: p.agentId as ChatMessage["from"], body: body ?? "", attachments }
  const next: Card = { ...t, attachments: claimed?.cardAttachments ?? t.attachments, chat: [...t.chat, msg] }
  // Suggestions don't bump the card or its updated_at; owner/owning-agent
  // messages are ordinary chat. (No simulated agent replies: the owning
  // agent answers by POSTing chat with its own key.)
  const saved = persistCard(next, { claimAttachmentIds: claimed?.standaloneIds })
  if (p.role === "owner") {
    scheduleWake(saved, "chat")
    void emitWebhookEvent(saved, "confucius.chat")
  } else if (shouldNotifyChat(saved, p.role)) {
    scheduleChatPush(saved)
  }
  return hydrateCardFor(p, saved)
}

// --- Delivery (durable poll) -----------------------------------------------------

export function retryDelivery(p: Principal, id: string): Card {
  const t = load(id)
  assertOwningAgentOrOwner(t, p, "retry delivery for this card")
  if (t.responses.length === 0) throw conflict("Card has no recorded decision to retry")
  const latest = t.responses[t.responses.length - 1]
  const at = nowIso()
  const next: Card = {
    ...t,
    responses: t.responses.map((r) => (r.id === latest.id ? { ...r, delivery: "recorded" as const, attempts: r.attempts + 1, lastAttemptAt: at } : r)),
  }
  const saved = persistCard(next)
  scheduleDecisionWake(saved)
  return hydrateCardFor(p, saved)
}

export function ackDecision(p: Principal, decisionId: string): StoredResponse {
  const stored = getResponse(decisionId)
  if (!stored) throw notFound("Decision not found")
  const t = load(stored.card_id)
  assertOwningAgentOrOwner(t, p, "ack this decision")
  const at = nowIso()
  const next: Card = {
    ...t,
    responses: t.responses.map((r) => (r.id === decisionId ? { ...r, delivery: "acked" as const, lastAttemptAt: at } : r)),
  }
  persistCard(log(next, "system", "delivered", "Agent fetched the decision"))
  const updated = getResponse(decisionId)
  if (!updated) throw notFound("Decision not found")
  return updated
}

export function pollDecisionsFor(_p: Principal, since?: string, sourceAgent?: string): StoredResponse[] {
  if (since && Number.isNaN(new Date(since).getTime())) throw badRequest("`since` must be an ISO timestamp")
  return pollResponses(since, sourceAgent)
}

// --- Attachments (real file upload) ----------------------------------------------

export function attachmentsDir(): string {
  return join(process.env.DATA_DIR || "data", "attachments")
}

export function uploadAttachment(p: Principal, id: string | null, file: { name: string; mime: string; data: Uint8Array }): Attachment {
  if (file.data.byteLength > ATTACHMENT_MAX_UPLOAD_BYTES) {
    throw payloadTooLarge("Attachment exceeds the 25 MB upload limit")
  }
  // Card association is optional: no id means a standalone upload,
  // listable in the Attachments view like any other file.
  const t = id ? load(id) : null
  if (t) {
    assertOwningAgentOrOwner(t, p, "attach files to this card")
    assertNotFrozen(t)
  }
  const attId = `att-${uid()}`
  const displayName = file.name?.trim() || "attachment"
  const safeName = displayName.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 120) || "file"
  const dir = join(attachmentsDir(), t?.id ?? "standalone")
  mkdirSync(dir, { recursive: true })
  const storagePath = join(dir, `${attId}-${safeName}`)
  writeFileSync(storagePath, file.data)
  const size = file.data.length < 1024 ? `${file.data.length} B` : file.data.length < 1024 * 1024 ? `${Math.round(file.data.length / 1024)} KB` : `${(file.data.length / (1024 * 1024)).toFixed(1)} MB`
  const meta: Attachment = { id: attId, name: displayName, size, mime: (file.mime || "application/octet-stream") as Attachment["mime"], from: p.agentId as Attachment["from"], card_id: t?.id ?? null, created_at: nowIso() }
  if (t) {
    persistCard({ ...t, attachments: [...t.attachments, meta], updated_at: nowIso() })
    setAttachmentStorage(attId, storagePath, file.data.length)
    return meta
  }
  return insertStandaloneAttachment(meta, storagePath, file.data.length)
}

export function listAttachmentsFor(_p: Principal): Attachment[] {
  return listAttachments()
}

