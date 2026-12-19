// Business operations behind the Nitro handlers. Authorization boundary
// (PRD 5.8/5.13): the human decides/snoozes/dismisses; the owning agent
// pushes updates, follow-up questions, Done/Resolved/Withdrawn; cross-agent
// input lands in chat as a suggestion and can never mutate the ticket.
// Done/Resolved (and other terminal states) are frozen.

import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { badRequest, conflict, forbidden, notFound } from "./errors"
import { listAgents, type Principal } from "./db"
import {
  findTicketsByDedupe,
  getResponse,
  getTicket,
  getTicketByDedupe,
  listTickets,
  persistTicket,
  pollResponses,
  setAttachmentStorage,
  type StoredResponse,
  type TicketFilters,
} from "./store"
import { scheduleWake } from "./wake"
import { validateAnswers, validateAttachments, validateQuestions, type PushPayload } from "./validate"
import { buildResponseRound, answerSummary } from "../src/lib/response"
import { SCHEMA_VERSION, type Attachment, type ChatMessage, type HistoryEntry, type Question, type Ticket } from "../src/lib/types"

const TERMINAL: Ticket["status"][] = ["done", "dismissed", "resolved", "withdrawn", "acknowledged"]
const nowIso = () => new Date().toISOString()
const uid = () => crypto.randomUUID()

const agentDisplayName = (id: string) => listAgents().find((a) => a.id === id)?.name ?? id

/** Date model: deadline = must act by; event_at/event_end = when it
 * happens; expires_at = decision lapses. An end without a start, or
 * before it, is a data error. */
function assertDateModel(t: { event_at?: string | null; event_end?: string | null }) {
  if (t.event_end && !t.event_at) throw badRequest("event_end requires event_at")
  if (t.event_at && t.event_end) {
    const start = new Date(t.event_at.length === 10 ? `${t.event_at}T00:00:00` : t.event_at).getTime()
    const end = new Date(t.event_end.length === 10 ? `${t.event_end}T23:59:59` : t.event_end).getTime()
    if (end < start) throw badRequest("event_end must not be before event_at")
  }
}

function load(id: string): Ticket {
  const t = getTicket(id)
  if (!t) throw notFound("Ticket not found")
  return t
}

function assertVisible(t: Ticket, p: Principal) {
  if (p.role === "agent" && t.source_agent !== p.agentId) throw notFound("Ticket not found")
}

function assertNotFrozen(t: Ticket) {
  if (TERMINAL.includes(t.status))
    throw conflict(`Ticket is ${t.status} and frozen. Push a new ticket with a new dedupe_key and link it via relates_to.`)
}

function assertOwner(p: Principal, action: string) {
  if (p.role !== "owner") throw forbidden(`Only the owner can ${action}`)
}

function assertOwningAgentOrOwner(t: Ticket, p: Principal, action: string) {
  if (p.role === "agent" && t.source_agent !== p.agentId)
    throw forbidden(`Only the owning agent (${agentDisplayName(t.source_agent)}) can ${action}; cross-agent changes are suggestions via chat`)
}

const log = (t: Ticket, who: HistoryEntry["who"], kind: HistoryEntry["kind"], note: string): Ticket => ({
  ...t,
  history: [...t.history, { at: nowIso(), who, kind, note }],
})

// --- Reads -------------------------------------------------------------------

export function listTicketsFor(p: Principal, filters: TicketFilters): Ticket[] {
  return listTickets(p.role === "agent" ? { ...filters, sourceAgent: p.agentId } : filters)
}

export function getTicketFor(p: Principal, id: string): Ticket {
  const t = load(id)
  assertVisible(t, p)
  return t
}

// --- Push (create-or-update by dedupe_key) -------------------------------------

const PATCHABLE = [
  "kind", "title", "short_title", "summary", "recommendation", "waiting_on", "urgency", "tags",
  "expires_at", "deadline", "event_at", "event_end", "links", "relates_to", "components", "questions", "provenance", "attachments",
] as const

export function pushTicket(p: Principal, payload: PushPayload): Ticket {
  let source: string | undefined = payload.source_agent
  if (p.role === "agent") {
    if (source && source !== p.agentId) throw forbidden("Agents can only push tickets as themselves")
    source = p.agentId
  }

  let existing: Ticket | null = null
  if (source) {
    existing = getTicketByDedupe(source, payload.dedupe_key)
  } else {
    const matches = findTicketsByDedupe(payload.dedupe_key)
    if (matches.length === 1) {
      existing = matches[0]
      source = existing.source_agent
    } else if (matches.length > 1) {
      throw badRequest(`dedupe_key "${payload.dedupe_key}" exists for multiple agents; pass source_agent`)
    }
  }
  if (!source) throw badRequest("source_agent is required to create a ticket")

  const at = nowIso()
  if (existing) {
    assertNotFrozen(existing)
    assertOwningAgentOrOwner(existing, p, "update this ticket")
    const provided = new Set(payload.provided)
    const next: Ticket = { ...existing, updated_at: at }
    for (const f of PATCHABLE) {
      if (!provided.has(f)) continue
      if (f === "attachments") next.attachments = payload.attachments
      else (next as unknown as Record<string, unknown>)[f] = (payload as unknown as Record<string, unknown>)[f]
    }
    const rank = { now: 0, today: 1, whenever: 2 } as const
    if (existing.status === "snoozed" && rank[next.urgency] < rank[existing.urgency]) {
      next.status = "open"
      next.snoozed_until = undefined
    }
    assertDateModel(next)
    const note = payload.change_note ?? "Updated in place"
    next.change_note = note
    next.history_summary = [...existing.history_summary, note]
    return persistTicket(log(next, source as Ticket["source_agent"], "updated", note))
  }

  assertDateModel(payload)
  const created: Ticket = {
    id: uid(),
    schema_version: payload.schema_version,
    created_at: at,
    updated_at: at,
    expires_at: payload.expires_at,
    deadline: payload.deadline ?? undefined,
    event_at: payload.event_at ?? undefined,
    event_end: payload.event_end ?? undefined,
    source_agent: source as Ticket["source_agent"],
    kind: payload.kind,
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
    components: payload.components,
    questions: payload.questions,
    responses: [],
    provenance: payload.provenance ?? { basis: "Pushed by agent", infoAge: at, confidence: "high" },
    history: [{ at, who: source as Ticket["source_agent"], kind: "created", note: payload.change_note ?? "Ticket created" }],
    history_summary: payload.change_note ? [payload.change_note] : [],
    chat: [],
    attachments: payload.attachments,
  }
  return persistTicket(created)
}

// --- Patch ---------------------------------------------------------------------

export function patchTicket(p: Principal, id: string, patch: Partial<PushPayload> & { change_note?: string }): Ticket {
  const t = load(id)
  assertVisible(t, p)
  assertNotFrozen(t)
  assertOwningAgentOrOwner(t, p, "patch this ticket")
  const next: Ticket = { ...t, updated_at: nowIso() }
  for (const f of PATCHABLE) {
    if (!(f in patch)) continue
    if (f === "attachments") continue // attachments change via push/upload only
    ;(next as unknown as Record<string, unknown>)[f] = (patch as unknown as Record<string, unknown>)[f]
  }
  assertDateModel(next)
  if (patch.schema_version) next.schema_version = SCHEMA_VERSION
  const note = patch.change_note ?? "Updated"
  next.change_note = note
  next.history_summary = [...t.history_summary, note]
  return persistTicket(log(next, t.source_agent, "updated", note))
}

// --- Human actions ---------------------------------------------------------------

export function respond(p: Principal, id: string, answersRaw: unknown): Ticket {
  assertOwner(p, "respond to tickets")
  const t = load(id)
  assertNotFrozen(t)
  if (t.questions.length === 0) throw conflict("Ticket has no questions to answer")
  const answers = validateAnswers(t, answersRaw)
  const at = nowIso()
  const round = t.responses.length + 1
  const submission = buildResponseRound(answers, round, at, `dec-${uid()}`)
  const next: Ticket = {
    ...t,
    status: "responded",
    updated_at: at,
    change_note: `Round ${round} answered`,
    responses: [...t.responses, submission],
  }
  const saved = persistTicket(log(next, "owner", "responded", `Round ${round}: ${answerSummary(answers)}`))
  scheduleWake(saved, "decision")
  return saved
}

export function dismiss(p: Principal, id: string, reason: string): Ticket {
  assertOwner(p, "dismiss tickets")
  const t = load(id)
  assertNotFrozen(t)
  if (!reason?.trim()) throw badRequest("Dismissal requires a reason")
  const at = nowIso()
  const round = t.responses.length + 1
  // A dismissal is a decision round with a note instead of answers (the
  // agents page renders it as "Dismissed"); buildResponseRound assumes >=1.
  const dismissal: Ticket["responses"][number] = {
    id: `dec-${uid()}`,
    round,
    at,
    answers: [],
    note: reason.trim(),
    delivery: "recorded",
    attempts: 1,
  }
  const next: Ticket = {
    ...t,
    status: "dismissed",
    updated_at: at,
    resolution: { kind: "Dismissed", at, detail: `“${reason.trim()}”` },
    responses: [...t.responses, dismissal],
  }
  const saved = persistTicket(log(next, "owner", "dismissed", reason.trim()))
  scheduleWake(saved, "dismissed")
  return saved
}

export function snooze(p: Principal, id: string, until: string, label?: string): Ticket {
  assertOwner(p, "snooze tickets")
  const t = load(id)
  assertNotFrozen(t)
  if (!until || Number.isNaN(new Date(until).getTime())) throw badRequest("snooze requires a valid `until` ISO timestamp")
  const next: Ticket = { ...t, status: "snoozed", snoozed_until: until, updated_at: nowIso() }
  return persistTicket(log(next, "owner", "snoozed", `Snoozed ${label ?? until}`))
}

export function unsnooze(p: Principal, id: string): Ticket {
  assertOwner(p, "unsnooze tickets")
  const t = load(id)
  assertNotFrozen(t)
  const next: Ticket = { ...t, status: "open", snoozed_until: undefined, updated_at: nowIso() }
  return persistTicket(log(next, "owner", "snoozed", "Unsnoozed"))
}

export function acknowledge(p: Principal, id: string): Ticket {
  assertOwner(p, "acknowledge tickets")
  const t = load(id)
  if (t.kind !== "fyi" || t.status !== "open") return t
  const at = nowIso()
  const next: Ticket = { ...t, status: "acknowledged", updated_at: at, resolution: { kind: "Acknowledged", at, detail: "Opened." } }
  return persistTicket(log(next, "owner", "acknowledged", "FYI opened"))
}

export function statusCheck(p: Principal, id: string): Ticket {
  assertOwner(p, "request a status check")
  const t = load(id)
  assertNotFrozen(t)
  // Recorded for the owning agent to poll; Confucius itself never simulates
  // the agent. The agent re-verifies and patches/withdraws the ticket.
  const note = t.kind === "dashboard" ? "Asked agent to recalculate" : "Asked agent to check status"
  const saved = persistTicket(log(t, "owner", "status_check", note))
  scheduleWake(saved, "status_check")
  return saved
}

// --- Agent actions ---------------------------------------------------------------

function closeOut(t: Ticket, status: Ticket["status"], kind: HistoryEntry["kind"], resolutionKind: NonNullable<Ticket["resolution"]>["kind"], detail: string, who: HistoryEntry["who"]): Ticket {
  const at = nowIso()
  const next: Ticket = { ...t, status, updated_at: at, change_note: undefined, resolution: { kind: resolutionKind, at, detail } }
  return persistTicket(log(next, who, kind, detail))
}

export function markDone(p: Principal, id: string, detail?: string): Ticket {
  const t = load(id)
  assertOwningAgentOrOwner(t, p, "mark this ticket Done")
  if (t.status !== "responded") throw conflict("Only a responded ticket can be marked Done")
  const text = detail?.trim() || `${agentDisplayName(t.source_agent)} marked it Done.`
  return closeOut(t, "done", "done", "Done", text, t.source_agent)
}

export function resolveTicket(p: Principal, id: string, detail?: string): Ticket {
  const t = load(id)
  assertOwningAgentOrOwner(t, p, "resolve this ticket")
  assertNotFrozen(t)
  const text = detail?.trim() || `${agentDisplayName(t.source_agent)} resolved it.`
  return closeOut(t, "resolved", "resolved", "Resolved", text, t.source_agent)
}

export function withdrawTicket(p: Principal, id: string, detail?: string): Ticket {
  const t = load(id)
  assertOwningAgentOrOwner(t, p, "withdraw this ticket")
  assertNotFrozen(t)
  const text = detail?.trim() || "Withdrawn by agent (resolved elsewhere)."
  return closeOut(t, "withdrawn", "withdrawn", "Withdrawn", text, t.source_agent)
}

export function addQuestions(p: Principal, id: string, questionsRaw: unknown, note?: string): Ticket {
  const t = load(id)
  assertOwningAgentOrOwner(t, p, "add follow-up questions")
  if (t.status !== "responded") throw conflict("Follow-up questions require a responded ticket")
  const questions: Question[] = validateQuestions(questionsRaw)
  if (questions.length === 0) throw badRequest("questions must be a non-empty array")
  const text = note?.trim() || `${agentDisplayName(t.source_agent)}: ${questions.length} follow-up question${questions.length === 1 ? "" : "s"}`
  const next: Ticket = { ...t, status: "open", questions, updated_at: nowIso(), change_note: text }
  return persistTicket(log(next, t.source_agent, "questions", text))
}

// --- Chat ------------------------------------------------------------------------

export function postChat(p: Principal, id: string, body: string, attachmentsRaw?: unknown): Ticket {
  const t = load(id)
  assertNotFrozen(t)
  if (!body?.trim() && !attachmentsRaw) throw badRequest("Chat message requires a body or attachments")
  const attachments = attachmentsRaw ? validateAttachments(attachmentsRaw, p.agentId) : undefined
  const isSuggestion = p.role === "agent" && t.source_agent !== p.agentId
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
  const next: Ticket = { ...t, chat: [...t.chat, msg] }
  // Suggestions don't bump the ticket or its updated_at; owner/owning-agent
  // messages are ordinary chat. (No simulated agent replies: the owning
  // agent answers by POSTing chat with its own key.)
  const saved = persistTicket(next)
  if (p.role === "owner") scheduleWake(saved, "chat")
  return saved
}

// --- Delivery (durable poll) -----------------------------------------------------

export function retryDelivery(p: Principal, id: string): Ticket {
  const t = load(id)
  assertOwningAgentOrOwner(t, p, "retry delivery for this ticket")
  if (t.responses.length === 0) throw conflict("Ticket has no recorded decision to retry")
  const latest = t.responses[t.responses.length - 1]
  const at = nowIso()
  const next: Ticket = {
    ...t,
    responses: t.responses.map((r) => (r.id === latest.id ? { ...r, delivery: "recorded" as const, attempts: r.attempts + 1, lastAttemptAt: at } : r)),
  }
  const saved = persistTicket(next)
  scheduleWake(saved, "decision")
  return saved
}

export function ackDecision(p: Principal, decisionId: string): StoredResponse {
  const stored = getResponse(decisionId)
  if (!stored) throw notFound("Decision not found")
  const t = load(stored.ticket_id)
  assertOwningAgentOrOwner(t, p, "ack this decision")
  const at = nowIso()
  const next: Ticket = {
    ...t,
    responses: t.responses.map((r) => (r.id === decisionId ? { ...r, delivery: "acked" as const, lastAttemptAt: at } : r)),
  }
  persistTicket(log(next, "system", "delivered", "Agent fetched the decision"))
  const updated = getResponse(decisionId)
  if (!updated) throw notFound("Decision not found")
  return updated
}

export function pollDecisionsFor(p: Principal, since?: string): StoredResponse[] {
  if (since && Number.isNaN(new Date(since).getTime())) throw badRequest("`since` must be an ISO timestamp")
  return pollResponses(since, p.role === "agent" ? p.agentId : undefined)
}

// --- Attachments (real file upload) ----------------------------------------------

export function attachmentsDir(): string {
  return join(process.env.DATA_DIR || "data", "attachments")
}

export function uploadAttachment(p: Principal, id: string, file: { name: string; mime: string; data: Uint8Array }): Attachment {
  const t = load(id)
  assertNotFrozen(t)
  assertOwningAgentOrOwner(t, p, "attach files to this ticket")
  const attId = `att-${uid()}`
  const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 120) || "file"
  const dir = join(attachmentsDir(), t.id)
  mkdirSync(dir, { recursive: true })
  const storagePath = join(dir, `${attId}-${safeName}`)
  writeFileSync(storagePath, file.data)
  const size = file.data.length < 1024 ? `${file.data.length} B` : file.data.length < 1024 * 1024 ? `${Math.round(file.data.length / 1024)} KB` : `${(file.data.length / (1024 * 1024)).toFixed(1)} MB`
  const meta: Attachment = { id: attId, name: file.name, size, mime: file.mime as Attachment["mime"], from: p.agentId as Attachment["from"] }
  persistTicket({ ...t, attachments: [...t.attachments, meta], updated_at: nowIso() })
  setAttachmentStorage(attId, storagePath, file.data.length)
  return meta
}

