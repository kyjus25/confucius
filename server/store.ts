// Card repository over bun:sqlite.
// Scalar card fields are columns; tags/links/components/questions/
// provenance/history_summary/resolution are JSON text columns. History,
// response rounds, chat and attachments are their own tables (append-mostly,
// queried for poll delivery) and are reassembled into the exact Card shape
// the UI types declare (src/lib/types.ts).

import { ensureMigrated, type AgentRow } from "./db"
import { publishLive, type LiveEventType } from "./events"
import {
  buildCardSearchDoc,
  buildFtsQuery,
  buildSearchSnippet,
  detectMatchedFields,
  extractSearchTokens,
  syncCardSearchIndex,
} from "./search-index"
import { answerSummary, withDisplayLabels } from "../src/lib/response"
import type { ParsedSearchParams } from "../src/lib/search"
import { declaredRelationsOf, type RelationIndexEntry } from "../src/lib/relations"
import type {
  Answer,
  Attachment,
  BlockSubmission,
  BlockSubmissionKind,
  BlockSubmissionPayload,
  CalendarEvent,
  CardRelation,
  ChatMessage,
  Decision,
  HistoryEntry,
  ResponseRound,
  SearchHit,
  SearchResponse,
  Card,
} from "../src/lib/types"

type Row = Record<string, unknown>

const parseJson = <T,>(text: unknown, fallback: T): T => {
  if (text == null) return fallback
  try {
    return JSON.parse(String(text)) as T
  } catch {
    return fallback
  }
}

const str = (v: unknown): string | undefined => (v == null ? undefined : String(v))

interface AttachmentRow extends Row {
  id: string
  card_id: string | null
  chat_message_id: string | null
  name: string
  size: string
  mime: string
  from_principal: string
  storage_path: string | null
  bytes: number | null
}

const attachmentFromRow = (r: AttachmentRow): Attachment => ({
  id: r.id,
  name: r.name,
  size: r.size,
  mime: r.mime as Attachment["mime"],
  from: r.from_principal as Attachment["from"],
  card_id: r.card_id,
  created_at: r.created_at ? String(r.created_at) : undefined,
})

function responseFromRow(r: Row): ResponseRound {
  const answers = withDisplayLabels(parseJson<Answer[]>(r.answers, []))
  return {
    id: String(r.id),
    round: Number(r.round),
    at: String(r.at),
    optionId: str(r.option_id),
    // Read-time summary so rounds recorded before displayLabel existed
    // still surface custom text instead of a bare "Custom".
    optionLabel: answers.length ? answerSummary(answers) : str(r.option_label),
    note: str(r.note),
    delivery: String(r.delivery) as ResponseRound["delivery"],
    attempts: Number(r.attempts),
    lastAttemptAt: str(r.last_attempt_at),
    answers,
  }
}

function cardFromRow(r: Row, rel: RelatedMaps, cardId: string): Card {
  const responses = rel.responses.get(cardId) ?? []
  const status = String(r.status)
  const latest = ["responded", "done", "dismissed"].includes(status) ? responses[responses.length - 1] : undefined
  const decision: Decision | undefined = latest
    ? {
        id: latest.id,
        at: latest.at,
        optionId: latest.optionId,
        optionLabel: latest.optionLabel,
        note: latest.note,
        delivery: latest.delivery,
        attempts: latest.attempts,
        lastAttemptAt: latest.lastAttemptAt,
      }
    : undefined
  // Dismissals record a decision row too (see service.dismiss); its note is
  // the reason and it is also the card.decision the agents page renders.
  return {
    id: cardId,
    schema_version: Number(r.schema_version),
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
    expires_at: str(r.expires_at),
    deadline: str(r.deadline),
    events: rel.events.get(cardId) ?? [],
    source_agent: String(r.source_agent) as Card["source_agent"],
    intent: (({decision:"decide",attention:"act",fyi:"know",dashboard:"track"} as Record<string,string>)[String(r.intent ?? r.kind)] ?? String(r.intent ?? r.kind)) as Card["intent"],
    title: String(r.title),
    short_title: str(r.short_title),
    summary: String(r.summary),
    recommendation: str(r.recommendation),
    waiting_on: str(r.waiting_on),
    urgency: String(r.urgency) as Card["urgency"],
    tags: parseJson<string[]>(r.tags, []),
    status: String(r.status) as Card["status"],
    snoozed_until: str(r.snoozed_until),
    dedupe_key: String(r.dedupe_key),
    change_note: str(r.change_note),
    links: parseJson(r.links, []),
    relates_to: parseJson(r.relates_to, []),
    relations: declaredRelationsOf(parseJson<CardRelation[]>(r.relations, [])),
    dashboard: parseJson(r.dashboard, undefined) as Card["dashboard"],
    components: parseJson(r.components, []),
    block_submissions: rel.blockSubmissions.get(cardId) ?? [],
    questions: parseJson(r.questions, []),
    responses,
    provenance: parseJson(r.provenance, { basis: "", infoAge: String(r.created_at) }),
    history: rel.history.get(cardId) ?? [],
    history_summary: parseJson<string[]>(r.history_summary, []),
    chat: rel.chat.get(cardId) ?? [],
    attachments: rel.attachments.get(cardId) ?? [],
    decision,
    resolution: parseJson(r.resolution, undefined) as Card["resolution"],
  }
}

interface RelatedMaps {
  history: Map<string, HistoryEntry[]>
  responses: Map<string, ResponseRound[]>
  chat: Map<string, ChatMessage[]>
  attachments: Map<string, Attachment[]>
  events: Map<string, CalendarEvent[]>
  blockSubmissions: Map<string, BlockSubmission[]>
}

/** Sort key for an event start: date-only means that calendar day. */
export const eventStartMs = (value: string): number =>
  new Date(value.length === 10 ? `${value}T00:00:00` : value).getTime()

export function calendarEventFromRow(r: Row): CalendarEvent {
  return {
    id: String(r.id),
    card_id: String(r.card_id),
    title: String(r.title),
    start_at: String(r.start_at),
    end_at: str(r.end_at),
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  }
}

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const arr = map.get(key)
  if (arr) arr.push(value)
  else map.set(key, [value])
}

function loadRelated(ids: string[]): RelatedMaps {
  const rel: RelatedMaps = {
    history: new Map(),
    responses: new Map(),
    chat: new Map(),
    attachments: new Map(),
    events: new Map(),
    blockSubmissions: new Map(),
  }
  if (ids.length === 0) return rel
  const db = ensureMigrated()
  const ph = ids.map(() => "?").join(",")
  const chatAttachments = new Map<string, Attachment[]>()

  const hist = db.prepare(`SELECT * FROM card_history WHERE card_id IN (${ph}) ORDER BY card_id, id`).all(...ids) as Row[]
  for (const h of hist)
    pushTo(rel.history, String(h.card_id), {
      at: String(h.at),
      who: String(h.who) as HistoryEntry["who"],
      kind: String(h.kind) as HistoryEntry["kind"],
      note: String(h.note),
    })

  const resps = db.prepare(`SELECT * FROM card_responses WHERE card_id IN (${ph}) ORDER BY card_id, round`).all(...ids) as Row[]
  for (const r of resps) pushTo(rel.responses, String(r.card_id), responseFromRow(r))

  const chats = db.prepare(`SELECT * FROM chat_messages WHERE card_id IN (${ph}) ORDER BY card_id, at, rowid`).all(...ids) as Row[]
  for (const c of chats) {
    pushTo(rel.chat, String(c.card_id), {
      id: String(c.id),
      at: String(c.at),
      from: String(c.from_principal) as ChatMessage["from"],
      body: String(c.body),
      suggestion: parseJson(c.suggestion, undefined) as ChatMessage["suggestion"],
      pending: Number(c.pending) === 1 ? true : undefined,
      attachments: chatAttachments.get(String(c.id)),
    })
  }

  const atts = db
    .prepare(`SELECT * FROM attachments WHERE card_id IN (${ph}) ORDER BY card_id, created_at, rowid`)
    .all(...ids) as AttachmentRow[]
  for (const a of atts) {
    if (a.chat_message_id) {
      pushTo(chatAttachments, a.chat_message_id, attachmentFromRow(a))
    } else {
      if (a.card_id) pushTo(rel.attachments, a.card_id, attachmentFromRow(a))
    }
  }
  // Chat rows were built before their attachments were loaded; patch in place.
  for (const msgs of rel.chat.values()) {
    for (const m of msgs) {
      const list = chatAttachments.get(m.id)
      if (list) m.attachments = list
    }
  }

  const evs = db.prepare(`SELECT * FROM events WHERE card_id IN (${ph}) ORDER BY card_id, start_at, created_at`).all(...ids) as Row[]
  for (const e of evs) pushTo(rel.events, String(e.card_id), calendarEventFromRow(e))
  for (const list of rel.events.values()) list.sort((a, b) => eventStartMs(a.start_at) - eventStartMs(b.start_at))

  const subs = db
    .prepare(`SELECT card_id, block_id, kind, payload, updated_at FROM block_submissions WHERE card_id IN (${ph}) ORDER BY card_id, created_at, block_id`)
    .all(...ids) as Row[]
  for (const s of subs) {
    const parsed = blockSubmissionFromRow(s)
    if (parsed) pushTo(rel.blockSubmissions, String(s.card_id), parsed)
  }
  return rel
}

function blockSubmissionFromRow(r: Row): BlockSubmission | null {
  const kind = String(r.kind)
  if (kind !== "poll" && kind !== "form") return null
  const fallback = kind === "poll" ? { optionId: "" } : { answers: {} }
  return {
    block_id: String(r.block_id),
    kind,
    payload: parseJson(r.payload, fallback),
    updated_at: String(r.updated_at),
  } as BlockSubmission
}

export interface CardFilters {
  status?: string
  intent?: string
  sourceAgent?: string
  tag?: string
  hasExpiresAt?: boolean
}

export function listCards(filters: CardFilters = {}): Card[] {
  const db = ensureMigrated()
  const where: string[] = []
  const params: (string | number | null)[] = []
  if (filters.status) {
    where.push("status = ?")
    params.push(filters.status)
  }
  if (filters.intent) {
    where.push("intent = ?")
    params.push(({decision:"decide",attention:"act",fyi:"know",dashboard:"track"} as Record<string,string>)[filters.intent] ?? filters.intent)
  }
  if (filters.sourceAgent) {
    where.push("source_agent = ?")
    params.push(filters.sourceAgent)
  }
  if (filters.hasExpiresAt) {
    where.push("expires_at IS NOT NULL")
  }
  const sql = `SELECT * FROM cards${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY updated_at DESC, created_at DESC`
  const rows = db.prepare(sql).all(...params) as Row[]
  const rel = loadRelated(rows.map((r) => String(r.id)))
  const cards = rows.map((r) => cardFromRow(r, rel, String(r.id)))
  return filters.tag ? cards.filter((t) => t.tags.includes(filters.tag!)) : cards
}

export function getCard(id: string): Card | null {
  return getCardDirect(id)
}

function getCardDirect(id: string): Card | null {
  const db = ensureMigrated()
  const row = db.prepare("SELECT * FROM cards WHERE id = ?").get(id) as Row | null
  if (!row) return null
  return cardFromRow(row, loadRelated([id]), id)
}

export function getCardByDedupe(sourceAgent: string, dedupeKey: string): Card | null {
  const db = ensureMigrated()
  const row = db.prepare("SELECT * FROM cards WHERE source_agent = ? AND dedupe_key = ?").get(sourceAgent, dedupeKey) as Row | null
  return row ? getCardDirect(String(row.id)) : null
}

export function findCardsByDedupe(dedupeKey: string): Card[] {
  const db = ensureMigrated()
  const rows = db.prepare("SELECT id FROM cards WHERE dedupe_key = ?").all(dedupeKey) as Row[]
  return rows.map((r) => getCardDirect(String(r.id))).filter((t): t is Card => !!t)
}

/** Lightweight relation projection used at read time to compute inverse edges
 * and resolve visible target summaries without loading chat/history/blocks. */
export function listRelationIndex(sourceAgent?: string): RelationIndexEntry[] {
  const db = ensureMigrated()
  const sql = sourceAgent
    ? "SELECT id, title, status, intent, urgency, source_agent, relations FROM cards WHERE source_agent = ?"
    : "SELECT id, title, status, intent, urgency, source_agent, relations FROM cards"
  const rows = (sourceAgent ? db.prepare(sql).all(sourceAgent) : db.prepare(sql).all()) as Row[]
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    status: String(r.status) as Card["status"],
    intent: (({ decision: "decide", attention: "act", fyi: "know", dashboard: "track" } as Record<string, string>)[
      String(r.intent ?? r.kind)
    ] ?? String(r.intent ?? r.kind)) as Card["intent"],
    urgency: String(r.urgency) as Card["urgency"],
    source_agent: String(r.source_agent),
    relations: declaredRelationsOf(parseJson<CardRelation[]>(r.relations, [])),
  }))
}

// --- Persistence -----------------------------------------------------------

const CARD_COLS = [
  "schema_version", "created_at", "updated_at", "expires_at", "deadline", "source_agent", "intent", "title", "short_title",
  "summary", "recommendation", "waiting_on", "urgency", "tags", "status", "snoozed_until", "dedupe_key",
  "change_note", "links", "relates_to", "relations", "dashboard", "components", "questions", "provenance", "history_summary", "resolution",
] as const

function cardParams(t: Card): (string | number | null)[] {
  return [
    t.schema_version, t.created_at, t.updated_at, t.expires_at ?? null, t.deadline ?? null, t.source_agent, t.intent, t.title,
    t.short_title ?? null, t.summary, t.recommendation ?? null, t.waiting_on ?? null, t.urgency,
    JSON.stringify(t.tags), t.status, t.snoozed_until ?? null, t.dedupe_key, t.change_note ?? null,
    JSON.stringify(t.links), JSON.stringify(t.relates_to), JSON.stringify(declaredRelationsOf(t.relations)),
    t.dashboard ? JSON.stringify(t.dashboard) : null, JSON.stringify(t.components),
    JSON.stringify(t.questions), JSON.stringify(t.provenance), JSON.stringify(t.history_summary),
    t.resolution ? JSON.stringify(t.resolution) : null,
  ]
}

/** Upsert a whole Card (row + history/responses/chat/attachments) atomically.
 * `claimAttachmentIds` names standalone uploads (card_id null) that this write
 * moves onto the card; the caller has already checked who may move them. */
export function persistCard(t: Card, opts: { claimAttachmentIds?: readonly string[] } = {}): Card {
  const db = ensureMigrated()
  // Snapshot pre-write state so the live stream can name the change
  // (created vs status transition vs delivery vs plain update). Every
  // mutation funnels through here, including wake-delivery write-backs
  // and decision acks, so this is the one publish point for cards.
  const prev = db.prepare("SELECT status FROM cards WHERE id = ?").get(t.id) as { status: string } | null
  const prevDelivery = (
    db.prepare("SELECT delivery FROM card_responses WHERE card_id = ? ORDER BY round DESC LIMIT 1").get(t.id) as {
      delivery: string
    } | null
  )?.delivery
  // Preserve on-disk attachment paths/metadata that the Card shape doesn't carry.
  const existingPaths = new Map(
    (db.prepare("SELECT id, storage_path, bytes, created_at FROM attachments WHERE card_id = ?").all(t.id) as AttachmentRow[]).map(
      (a) => [a.id, a],
    ),
  )
  const claimIds = opts.claimAttachmentIds ?? []
  for (const id of claimIds) {
    const row = db.prepare("SELECT id, storage_path, bytes, created_at FROM attachments WHERE id = ? AND card_id IS NULL").get(id) as AttachmentRow | null
    if (row) existingPaths.set(row.id, row)
  }
  const tx = db.transaction(() => {
    const cols = CARD_COLS.join(", ")
    const ph = CARD_COLS.map(() => "?").join(", ")
    const updates = CARD_COLS.map((c) => `${c} = excluded.${c}`).join(", ")
    db.prepare(`INSERT INTO cards (id, ${cols}) VALUES (?, ${ph}) ON CONFLICT(id) DO UPDATE SET ${updates}`)
      .run(t.id, ...cardParams(t))

    db.prepare("DELETE FROM card_history WHERE card_id = ?").run(t.id)
    const hist = db.prepare("INSERT INTO card_history (card_id, at, who, kind, note) VALUES (?, ?, ?, ?, ?)")
    for (const h of t.history) hist.run(t.id, h.at, h.who, h.kind, h.note)

    db.prepare("DELETE FROM card_responses WHERE card_id = ?").run(t.id)
    const resp = db.prepare(
      "INSERT INTO card_responses (id, card_id, round, at, option_id, option_label, note, delivery, attempts, last_attempt_at, answers) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    for (const r of t.responses)
      resp.run(r.id, t.id, r.round, r.at, r.optionId ?? null, r.optionLabel ?? null, r.note ?? null, r.delivery, r.attempts, r.lastAttemptAt ?? null, JSON.stringify(r.answers))

    // Attachments first (chat rows cascade them; reinsert after chat).
    db.prepare("DELETE FROM attachments WHERE card_id = ?").run(t.id)
    for (const id of claimIds) db.prepare("DELETE FROM attachments WHERE id = ? AND card_id IS NULL").run(id)
    db.prepare("DELETE FROM chat_messages WHERE card_id = ?").run(t.id)
    const chat = db.prepare("INSERT INTO chat_messages (id, card_id, at, from_principal, body, suggestion, pending) VALUES (?, ?, ?, ?, ?, ?, ?)")
    for (const m of t.chat)
      chat.run(m.id, t.id, m.at, m.from, m.body, m.suggestion ? JSON.stringify(m.suggestion) : null, m.pending ? 1 : 0)

    const att = db.prepare(
      "INSERT INTO attachments (id, card_id, chat_message_id, name, size, mime, from_principal, storage_path, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    const insertAtt = (a: Attachment, chatId: string | null, fallbackAt: string) => {
      const prev = existingPaths.get(a.id)
      // Rows are rewritten on every card write: keep the original upload date.
      const createdAt = prev?.created_at ? String(prev.created_at) : (a.created_at ?? fallbackAt)
      att.run(a.id, t.id, chatId, a.name, a.size, a.mime, a.from, prev?.storage_path ?? null, prev?.bytes ?? null, createdAt)
    }
    for (const a of t.attachments) insertAtt(a, null, t.updated_at)
    for (const m of t.chat) for (const a of m.attachments ?? []) insertAtt(a, m.id, m.at)

    syncCardSearchIndex(db, t)
  })
  tx()
  const saved = getCardDirect(t.id) ?? t
  const base = {
    card_id: saved.id,
    source_agent: saved.source_agent,
    intent: saved.intent,
    status: saved.status,
    title: saved.title,
  }
  const statusEvent: Partial<Record<Card["status"], LiveEventType>> = {
    responded: "card.responded",
    done: "card.done",
    dismissed: "card.dismissed",
    snoozed: "card.snoozed",
    resolved: "card.resolved",
    withdrawn: "card.withdrawn",
    acknowledged: "card.acknowledged",
  }
  const latest = saved.responses[saved.responses.length - 1]
  if (!prev) publishLive({ type: "card.created", ...base })
  else if (prev.status !== saved.status) publishLive({ type: statusEvent[saved.status] ?? "card.updated", ...base })
  else if (latest && prevDelivery !== undefined && prevDelivery !== latest.delivery)
    publishLive({ type: "delivery.updated", ...base, delivery: latest.delivery, decision_id: latest.id })
  else publishLive({ type: "card.updated", ...base })
  if (saved.intent === "track") publishLive({ type: "dashboard.updated", ...base })
  return saved
}

export interface StoredAttachment extends Attachment {
  storage_path: string | null
  bytes: number | null
  card_id: string | null
}

export function getAttachment(id: string): StoredAttachment | null {
  const db = ensureMigrated()
  const r = db.prepare("SELECT * FROM attachments WHERE id = ?").get(id) as AttachmentRow | null
  if (!r) return null
  return { ...attachmentFromRow(r), storage_path: r.storage_path, bytes: r.bytes, card_id: r.card_id }
}

/** Response-round lookup for the decisions poll / ack endpoints. */
export interface StoredResponse extends ResponseRound {
  card_id: string
  card_title: string
  source_agent: string
}

export function getResponse(id: string): StoredResponse | null {
  const db = ensureMigrated()
  const r = db
    .prepare(
      `SELECT r.*, t.title AS card_title, t.source_agent FROM card_responses r
         JOIN cards t ON t.id = r.card_id WHERE r.id = ?`,
    )
    .get(id) as Row | null
  if (!r) return null
  return { ...responseFromRow(r), card_id: String(r.card_id), card_title: String(r.card_title), source_agent: String(r.source_agent) }
}

export interface DecisionPollRow extends StoredResponse {}

/** Stored timestamps are UTC `toISOString()` text, so `since` must take the
 * same form before SQLite compares them. A time without a zone means UTC. */
function toUtcIso(value: string): string {
  const v = value.trim()
  const zoneless = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/i.test(v)
  return new Date(zoneless ? `${v}Z` : v).toISOString()
}

export function pollResponses(sinceIso: string | undefined, sourceAgent: string | undefined): DecisionPollRow[] {
  const db = ensureMigrated()
  const where: string[] = []
  const params: (string | number | null)[] = []
  if (sourceAgent) {
    where.push("t.source_agent = ?")
    params.push(sourceAgent)
  }
  if (sinceIso) {
    where.push("r.at > ?")
    params.push(toUtcIso(sinceIso))
  }
  const rows = db
    .prepare(
      `SELECT r.*, t.title AS card_title, t.source_agent FROM card_responses r
         JOIN cards t ON t.id = r.card_id
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY r.at ASC`,
    )
    .all(...params) as Row[]
  return rows.map((r) => ({
    ...responseFromRow(r),
    card_id: String(r.card_id),
    card_title: String(r.card_title),
    source_agent: String(r.source_agent),
  }))
}

export function deleteCard(id: string): boolean {
  const db = ensureMigrated()
  const r = db.prepare("DELETE FROM cards WHERE id = ?").run(id)
  db.prepare("DELETE FROM cards_fts WHERE card_id = ?").run(id)
  return r.changes > 0
}

export function deleteAllCards(): void {
  const db = ensureMigrated()
  db.exec("DELETE FROM block_submissions")
  db.exec("DELETE FROM cards")
  db.exec("DELETE FROM cards_fts")
  db.exec("DELETE FROM idempotency_keys")
}

const DAY_MS = 24 * 60 * 60 * 1000

export interface SearchOptions {
  restrictToAgent?: string
  now?: number
}

export function searchCards(params: ParsedSearchParams, opts: SearchOptions = {}): SearchResponse {
  const db = ensureMigrated()
  const now = opts.now ?? Date.now()
  const tokens = params.q ? extractSearchTokens(params.q) : []

  // Non-empty query containing only punctuation has no FTS tokens and matches nothing.
  if (params.q && tokens.length === 0) {
    return { results: [], total: 0, limit: params.limit }
  }

  const where: string[] = []
  const sqlParams: (string | number | null)[] = []

  if (tokens.length > 0) {
    where.push("cards_fts MATCH ?")
    sqlParams.push(buildFtsQuery(tokens))
  }
  if (opts.restrictToAgent) {
    where.push("c.source_agent = ?")
    sqlParams.push(opts.restrictToAgent)
  }
  if (params.agent) {
    where.push("c.source_agent = ?")
    sqlParams.push(params.agent)
  }
  if (params.intent) {
    where.push("c.intent = ?")
    sqlParams.push(params.intent)
  }
  if (params.statuses && params.statuses.length > 0) {
    where.push(`c.status IN (${params.statuses.map(() => "?").join(", ")})`)
    sqlParams.push(...params.statuses)
  }
  if (params.age === "stale") {
    where.push("c.status = 'open'")
  }

  const fromJoin = tokens.length > 0 ? "FROM cards c JOIN cards_fts ON cards_fts.card_id = c.id" : "FROM cards c"
  const sql = `SELECT c.* ${fromJoin}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY c.updated_at DESC, c.created_at DESC`
  const rows = db.prepare(sql).all(...sqlParams) as Row[]

  const filteredRows = rows.filter((r) => {
    const createdMs = Date.parse(String(r.created_at))
    if (Number.isNaN(createdMs)) return false
    if (params.fromMs !== undefined && createdMs < params.fromMs) return false
    if (params.toMs !== undefined && createdMs > params.toMs) return false
    switch (params.age) {
      case "today":
        return createdMs >= now - DAY_MS
      case "week":
        return createdMs >= now - 7 * DAY_MS
      case "month":
        return createdMs >= now - 30 * DAY_MS
      case "stale":
        return createdMs < now - 7 * DAY_MS && String(r.status) === "open"
      case "any":
      default:
        return true
    }
  })

  if (filteredRows.length === 0) {
    return { results: [], total: 0, limit: params.limit }
  }

  const rel = loadRelated(filteredRows.map((r) => String(r.id)))
  const scored = filteredRows.map((r) => {
    const card = cardFromRow(r, rel, String(r.id))
    const doc = buildCardSearchDoc(card)
    const { matchedIn, titleMatchTier } = detectMatchedFields(doc, tokens)
    return {
      card,
      doc,
      matchedIn,
      titleMatchTier,
      updatedMs: Date.parse(card.updated_at) || 0,
      createdMs: Date.parse(card.created_at) || 0,
    }
  })

  scored.sort((a, b) => {
    if (b.titleMatchTier !== a.titleMatchTier) return b.titleMatchTier - a.titleMatchTier
    if (b.updatedMs !== a.updatedMs) return b.updatedMs - a.updatedMs
    return b.createdMs - a.createdMs
  })

  const total = scored.length
  const results: SearchHit[] = scored.slice(0, params.limit).map((s) => ({
    card: s.card,
    matched_in: s.matchedIn,
    snippet: buildSearchSnippet(s.doc, s.matchedIn, tokens),
  }))

  return { results, total, limit: params.limit }
}

// --- Block submissions (poll / form) -----------------------------------------
// Stored in their own table (PRIMARY KEY(card_id, block_id)) so agent re-pushes
// of components[] never wipe owner answers; persistCard never touches this table.

export function getBlockSubmission(cardId: string, blockId: string): BlockSubmission | null {
  const db = ensureMigrated()
  const row = db
    .prepare("SELECT block_id, kind, payload, updated_at FROM block_submissions WHERE card_id = ? AND block_id = ?")
    .get(cardId, blockId) as Row | null
  return row ? blockSubmissionFromRow(row) : null
}

export function upsertBlockSubmission(
  cardId: string,
  blockId: string,
  kind: BlockSubmissionKind,
  payload: BlockSubmissionPayload,
  at: string,
): BlockSubmission {
  const db = ensureMigrated()
  db.prepare(
    `INSERT INTO block_submissions (card_id, block_id, kind, payload, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(card_id, block_id) DO UPDATE SET
       kind = excluded.kind,
       payload = excluded.payload,
       updated_at = excluded.updated_at`,
  ).run(cardId, blockId, kind, JSON.stringify(payload), at, at)
  return { block_id: blockId, kind, payload, updated_at: at } as BlockSubmission
}

export type { AgentRow }

export function insertStandaloneAttachment(meta: Attachment, storagePath: string, bytes: number): Attachment {
  ensureMigrated().prepare("INSERT INTO attachments (id, card_id, chat_message_id, name, size, mime, from_principal, storage_path, bytes, created_at) VALUES (?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?)")
    .run(meta.id, meta.name, meta.size, meta.mime, meta.from, storagePath, bytes, meta.created_at ?? new Date().toISOString())
  publishLive({ type: "attachment.created", source_agent: meta.from === "owner" ? undefined : meta.from, title: meta.name })
  return meta
}

export function listAttachments(sourceAgent?: string): Attachment[] {
  const rows = ensureMigrated().prepare("SELECT * FROM attachments ORDER BY created_at DESC, rowid DESC").all() as AttachmentRow[]
  return rows.filter(r => !sourceAgent || r.from_principal === sourceAgent).map(attachmentFromRow)
}

export function setAttachmentStorage(id: string, storagePath: string, bytes: number): void {
  ensureMigrated().prepare("UPDATE attachments SET storage_path=?, bytes=? WHERE id=?").run(storagePath, bytes, id)
}

// --- Calendar events -----------------------------------------------------------
// Own resource over the events table; card_id points at a card
// or dashboard card (same cards table). Card payloads embed the
// linked rows read-only (loadRelated); mutations happen only here, so
// persistCard never touches this table.

export interface StoredCalendarEvent extends CalendarEvent {
  /** Owning agent of the referenced card, or the creator of a
   * standalone event (auth scoping). */
  source_agent: string
  card_intent: string | null
}

const EVENT_SELECT = `SELECT e.*, COALESCE(t.source_agent, e.source_agent) AS ref_source_agent, t.intent AS card_intent
  FROM events e LEFT JOIN cards t ON t.id = e.card_id`

function storedEventFromRow(r: Row): StoredCalendarEvent {
  return {
    ...calendarEventFromRow(r),
    source_agent: String(r.ref_source_agent ?? ""),
    card_intent: r.card_intent == null ? null : String(r.card_intent),
  }
}

export interface CalendarEventFilters {
  cardId?: string
  sourceAgent?: string
  from?: string
  to?: string
}

export function listCalendarEvents(filters: CalendarEventFilters = {}): StoredCalendarEvent[] {
  const db = ensureMigrated()
  const where: string[] = []
  const params: string[] = []
  if (filters.cardId) {
    where.push("e.card_id = ?")
    params.push(filters.cardId)
  }
  if (filters.sourceAgent) {
    where.push("(t.source_agent = ? OR e.source_agent = ?)")
    params.push(filters.sourceAgent, filters.sourceAgent)
  }
  const rows = db
    .prepare(`${EVENT_SELECT}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY e.start_at, e.created_at`)
    .all(...params) as Row[]
  let events = rows.map(storedEventFromRow)
  // Range filters compare parsed instants, not ISO text, so date-only
  // and offset datetimes order correctly.
  if (filters.from) events = events.filter((e) => eventStartMs(e.start_at) >= eventStartMs(filters.from!))
  if (filters.to) events = events.filter((e) => eventStartMs(e.start_at) <= eventStartMs(filters.to!))
  return events.sort((a, b) => eventStartMs(a.start_at) - eventStartMs(b.start_at))
}

export function getCalendarEvent(id: string): StoredCalendarEvent | null {
  const row = ensureMigrated().prepare(`${EVENT_SELECT} WHERE e.id = ?`).get(id) as Row | null
  return row ? storedEventFromRow(row) : null
}

function publishCalendarEvent(type: LiveEventType, ev: StoredCalendarEvent): void {
  publishLive({
    type,
    card_id: ev.card_id,
    event_id: ev.id,
    source_agent: ev.source_agent,
    intent: ev.card_intent ?? undefined,
    title: ev.title,
  })
}

export function insertCalendarEvent(ev: CalendarEvent, sourceAgent?: string): StoredCalendarEvent {
  ensureMigrated()
    .prepare("INSERT INTO events (id, card_id, source_agent, title, start_at, end_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(ev.id, ev.card_id, sourceAgent ?? null, ev.title, ev.start_at, ev.end_at ?? null, ev.created_at, ev.updated_at)
  const saved = getCalendarEvent(ev.id)!
  publishCalendarEvent("calendar_event.created", saved)
  return saved
}

export function updateCalendarEvent(ev: CalendarEvent): StoredCalendarEvent {
  ensureMigrated()
    .prepare("UPDATE events SET card_id = ?, title = ?, start_at = ?, end_at = ?, updated_at = ? WHERE id = ?")
    .run(ev.card_id, ev.title, ev.start_at, ev.end_at ?? null, ev.updated_at, ev.id)
  const saved = getCalendarEvent(ev.id)!
  publishCalendarEvent("calendar_event.updated", saved)
  return saved
}

export function deleteCalendarEvent(id: string): StoredCalendarEvent | null {
  const existing = getCalendarEvent(id)
  if (!existing) return null
  ensureMigrated().prepare("DELETE FROM events WHERE id = ?").run(id)
  publishCalendarEvent("calendar_event.deleted", existing)
  return existing
}

/** Deprecated event_at/event_end push alias: one deterministic linked
 * event per card, the same id the migration backfill used. */
export const legacyEventId = (cardId: string) => `evt-legacy-${cardId}`

export function syncLegacyEvent(card: Card, startAt: string | null, endAt: string | null | undefined): void {
  const id = legacyEventId(card.id)
  if (!startAt) {
    deleteCalendarEvent(id)
    return
  }
  const existing = getCalendarEvent(id)
  const now = new Date().toISOString()
  const ev: CalendarEvent = {
    id,
    card_id: card.id,
    // Keep a title the owner/agent set via the events API; only the
    // first sync inherits the card title.
    title: existing?.title ?? card.title,
    start_at: startAt,
    end_at: endAt ?? undefined,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }
  if (existing) updateCalendarEvent(ev)
  else insertCalendarEvent(ev)
}
