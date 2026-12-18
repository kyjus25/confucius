// Mocked API layer. Every function mirrors a PRD section 8 endpoint and
// returns the same shapes the real backend will, so swapping the mock DB
// for fetch() calls is mechanical: replace each body with a request to the
// noted route. Auth follows the no-carrier model: paste an API key once on
// the login page; POST /api/session stores it in an httpOnly cookie (see
// src/lib/session.ts), so SSR can gate on it and page JS never sees it.
// Agent calls keep bearer keys.

import type { Agent, Answer, Attachment, Ticket, ChatMessage, DeliveryStatus, HistoryEntry, Question, ResponseRound } from "./types"
import { MOCK_TICKETS } from "./mock-data"
import { AGENTS, agentName } from "./agents"
import { getSessionMe, type Me } from "./session"

export type { Me }

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// ---- Auth (httpOnly session cookie, set by POST /api/session) ----
// The mock endpoints run in the browser, where the cookie is unreadable,
// so they check the session through the getSessionMe server function and
// cache the result. The real backend checks the cookie (browser) or a
// bearer key (agents) on every request.
let sessionAuthed = false

async function requireAuth() {
  if (sessionAuthed) return
  const me = await getSessionMe()
  if (!me) throw new ApiError(401, "Missing API key")
  // Cache on the client only; server module state is shared across
  // requests and must never carry one visitor's session to another.
  if (typeof window !== "undefined") sessionAuthed = true
}

// ---- Mock DB ----
let db: Ticket[] = structuredClone(MOCK_TICKETS)

const latency = (ms = 140) => new Promise((r) => setTimeout(r, ms + Math.random() * 120))
const nowIso = () => new Date().toISOString()
const uid = () => Math.random().toString(36).slice(2, 9)
const clone = <T,>(v: T): T => structuredClone(v)

// Mock-only change feed: timers (delivery, chat replies, agent pushes)
// mutate the DB outside a request. Subscribers invalidate queries, the
// same job SSE or polling will do against the real backend.
const listeners = new Set<() => void>()
export function onMockChange(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
const emit = () => listeners.forEach((fn) => fn())

function find(id: string): Ticket {
  const c = db.find((x) => x.id === id)
  if (!c) throw new ApiError(404, "Ticket not found")
  return c
}

function update(id: string, fn: (c: Ticket) => Ticket): Ticket {
  let next: Ticket | undefined
  db = db.map((c) => (c.id === id ? (next = fn(c)) : c))
  if (!next) throw new ApiError(404, "Ticket not found")
  return next
}

const log = (c: Ticket, e: Omit<HistoryEntry, "at">): Ticket => ({
  ...c,
  history: [...c.history, { at: nowIso(), ...e }],
})

function setDelivery(id: string, delivery: DeliveryStatus, note?: string) {
  update(id, (c) => {
    if (!c.decision) return c
    const decision = { ...c.decision, delivery, lastAttemptAt: nowIso() }
    const next = {
      ...c,
      decision,
      responses: c.responses.map((r) => (r.id === decision.id ? { ...r, delivery, lastAttemptAt: decision.lastAttemptAt } : r)),
    }
    return note ? log(next, { who: "system", kind: "delivered", note }) : next
  })
  emit()
}

function runDelivery(id: string) {
  setTimeout(() => setDelivery(id, "pinging"), 500)
  setTimeout(() => setDelivery(id, "delivered"), 1600)
  setTimeout(() => setDelivery(id, "acked", "Agent fetched answers"), 3200)
}

export function buildResponseRound(answers: Answer[], round: number, at = nowIso(), id = `dec-${uid()}`): ResponseRound {
  const summary = answers
    .map((a) => (a.optionId === "custom" && a.value ? a.value : a.value ? `${a.optionLabel}: ${a.value}` : a.optionLabel))
    .join(" · ")
  return {
    id,
    round,
    at,
    answers,
    optionId: answers[0].optionId,
    optionLabel: answers[0].optionLabel,
    note: answers.length === 1 ? answers[0].value : summary,
    delivery: "recorded",
    attempts: 1,
  }
}

export const answerSummary = (answers: Answer[]) =>
  answers.map((a) => (a.optionId === "custom" && a.value ? a.value : a.value ? `${a.optionLabel}: ${a.value}` : a.optionLabel)).join(" · ")

// ---- Endpoints ----
export const api = {
  /** GET /api/me (session cookie, checked server-side) */
  async me(): Promise<Me> {
    const me = await getSessionMe()
    if (!me) throw new ApiError(401, "Missing API key")
    if (typeof window !== "undefined") sessionAuthed = true
    return me
  },

  /** Paste-a-key login: POST /api/session sets the httpOnly cookie. */
  async login(key: string): Promise<Me> {
    const trimmed = key.trim()
    if (!trimmed) throw new ApiError(401, "Enter a key")
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: trimmed }),
    })
    if (!res.ok) throw new ApiError(res.status, "That key did not work.")
    sessionAuthed = true
    return (await res.json()) as Me
  },

  /** DELETE /api/session clears the cookie. */
  async logout(): Promise<void> {
    sessionAuthed = false
    await fetch("/api/session", { method: "DELETE" }).catch(() => undefined)
  },

  /** GET /api/tickets */
  async listTickets(): Promise<Ticket[]> {
    await latency()
    await requireAuth()
    return clone(db)
  },

  /** GET /api/tickets/:id */
  async getTicket(id: string): Promise<Ticket> {
    await latency(80)
    await requireAuth()
    return clone(find(id))
  },

  /** GET /api/agents */
  async listAgents(): Promise<Agent[]> {
    await latency(80)
    await requireAuth()
    return clone(Object.values(AGENTS))
  },

  /** POST /api/tickets/:id/decide. Moves to Responded; agent marks Done. */
  async respond(id: string, answers: Answer[]): Promise<Ticket> {
    await latency()
    await requireAuth()
    const c = find(id)
    if (answers.length === 0) throw new ApiError(400, "No answers")
    const at = nowIso()
    const round = c.responses.length + 1
    const submission = buildResponseRound(answers, round, at)
    const next = update(id, (c) =>
      log(
        { ...c, status: "responded", updated_at: at, change_note: `Round ${round} answered`, decision: submission, responses: [...c.responses, submission] },
        { who: "justin", kind: "responded", note: `Round ${round}: ${answerSummary(answers)}` },
      ),
    )
    runDelivery(id)
    return clone(next)
  },

  /** POST /api/tickets/:id/done (agent-side) */
  async markDone(id: string, detail?: string): Promise<Ticket> {
    await latency()
    await requireAuth()
    const c = find(id)
    if (c.status !== "responded") throw new ApiError(409, "Not responded")
    const at = nowIso()
    const text = detail ?? `${agentName(c.source_agent)} marked it Done.`
    return clone(
      update(id, (c) =>
        log({ ...c, status: "done", updated_at: at, change_note: undefined, resolution: { kind: "Done", at, detail: text } }, { who: c.source_agent, kind: "done", note: text }),
      ),
    )
  },

  /** POST /api/tickets/:id/questions (agent-side follow-up round) */
  async addQuestionRound(id: string, questions: Question[], note?: string): Promise<Ticket> {
    await latency()
    await requireAuth()
    const c = find(id)
    if (c.status !== "responded" || questions.length === 0) throw new ApiError(409, "Not responded")
    const at = nowIso()
    const text = note ?? `${agentName(c.source_agent)}: ${questions.length} follow-up question${questions.length === 1 ? "" : "s"}`
    return clone(
      update(id, (c) => log({ ...c, status: "open", questions, decision: undefined, updated_at: at, change_note: text }, { who: c.source_agent, kind: "questions", note: text })),
    )
  },

  /** Mock helper: agent comes back with follow-up questions. */
  async simulateFollowUp(id: string): Promise<Ticket> {
    const c = find(id)
    const round = c.responses.length + 1
    return api.addQuestionRound(id, [
      {
        id: `r${round}-timing`,
        prompt: "Act now, or tomorrow morning?",
        options: [
          { id: "now", label: "Act now", recommended: true },
          { id: "tomorrow", label: "Tomorrow morning" },
        ],
      },
      {
        id: `r${round}-notify`,
        prompt: "Post the outcome to the source thread?",
        options: [
          { id: "post", label: "Post it", recommended: true },
          { id: "quiet", label: "Keep it here" },
        ],
      },
    ])
  },

  /** POST /api/tickets/:id/dismiss */
  async dismiss(id: string, reason: string): Promise<Ticket> {
    await latency()
    await requireAuth()
    find(id)
    const at = nowIso()
    const next = update(id, (c) =>
      log(
        {
          ...c,
          status: "dismissed",
          updated_at: at,
          decision: { id: `dec-${uid()}`, at, note: reason, delivery: "recorded", attempts: 1 },
          resolution: { kind: "Dismissed", at, detail: `“${reason}”` },
        },
        { who: "justin", kind: "dismissed", note: reason },
      ),
    )
    runDelivery(id)
    return clone(next)
  },

  /** POST /api/tickets/:id/snooze */
  async snooze(id: string, until: string, label: string): Promise<Ticket> {
    await latency()
    await requireAuth()
    find(id)
    return clone(update(id, (c) => log({ ...c, status: "snoozed", snoozed_until: until }, { who: "justin", kind: "snoozed", note: `Snoozed ${label}` })))
  },

  /** POST /api/tickets/:id/unsnooze */
  async unsnooze(id: string): Promise<Ticket> {
    await latency()
    await requireAuth()
    find(id)
    return clone(update(id, (c) => log({ ...c, status: "open", snoozed_until: undefined }, { who: "justin", kind: "snoozed", note: "Unsnoozed" })))
  },

  /** POST /api/tickets/:id/acknowledge (FYI opened) */
  async acknowledge(id: string): Promise<Ticket> {
    await latency(60)
    await requireAuth()
    const c = find(id)
    if (c.kind !== "fyi" || c.status !== "open") return clone(c)
    const at = nowIso()
    return clone(
      update(id, (c) =>
        log({ ...c, status: "acknowledged", resolution: { kind: "Acknowledged", at, detail: "Opened." } }, { who: "justin", kind: "acknowledged", note: "FYI opened" }),
      ),
    )
  },

  /** POST /api/tickets/:id/status-check. Slow: the agent rechecks. */
  async checkStatus(id: string): Promise<Ticket> {
    await requireAuth()
    const c = find(id)
    const isDash = c.kind === "dashboard"
    update(id, (c) => log(c, { who: "justin", kind: "status_check", note: isDash ? "Asked agent to recalculate" : "Asked agent to check status" }))
    emit()
    await latency(2200)
    const at = nowIso()
    const note = isDash ? "Recalculated" : "Still needs you"
    return clone(
      update(id, (c) => log({ ...c, updated_at: at, change_note: note, provenance: { ...c.provenance, infoAge: at } }, { who: c.source_agent, kind: "updated", note })),
    )
  },

  /** POST /api/tickets/:id/chat */
  async sendChat(id: string, body: string, attachments?: Attachment[]): Promise<Ticket> {
    await latency(80)
    await requireAuth()
    const c = find(id)
    const msg: ChatMessage = { id: uid(), at: nowIso(), from: "justin", body, attachments }
    const typing: ChatMessage = { id: `typing-${uid()}`, at: nowIso(), from: c.source_agent, body: "", pending: true }
    const next = update(id, (c) => ({ ...c, chat: [...c.chat, msg] }))
    setTimeout(() => {
      update(id, (c) => ({ ...c, chat: [...c.chat, typing] }))
      emit()
    }, 700)
    setTimeout(() => {
      const reply: ChatMessage = {
        id: uid(),
        at: nowIso(),
        from: c.source_agent,
        body: attachments?.length ? `Got ${attachments[0].name}.` : "Checked again. Nothing changed.",
      }
      update(id, (c) =>
        log(
          { ...c, chat: [...c.chat.filter((m) => m.id !== typing.id), reply], updated_at: nowIso(), change_note: "Updated" },
          { who: c.source_agent, kind: "updated", note: "Updated" },
        ),
      )
      emit()
    }, 2600)
    return clone(next)
  },

  /** POST /api/tickets/:id/delivery/retry */
  async retryDelivery(id: string): Promise<Ticket> {
    await latency(80)
    await requireAuth()
    find(id)
    const next = update(id, (c) =>
      c.decision
        ? {
            ...c,
            decision: { ...c.decision, attempts: c.decision.attempts + 1 },
            responses: c.responses.map((r) => (r.id === c.decision!.id ? { ...r, attempts: r.attempts + 1 } : r)),
          }
        : c,
    )
    runDelivery(id)
    return clone(next)
  },

  /** POST /api/tickets (agent push, create or update by dedupe_key) */
  async simulatePush(newTicket: Ticket): Promise<Ticket> {
    await latency()
    await requireAuth()
    const existing = db.find((c) => c.dedupe_key === newTicket.dedupe_key && c.status === "open")
    if (existing) {
      const at = nowIso()
      return clone(
        update(existing.id, (c) =>
          log(
            { ...c, title: newTicket.title, summary: newTicket.summary, updated_at: at, change_note: newTicket.change_note ?? "Updated in place via dedupe_key" },
            { who: newTicket.source_agent, kind: "updated", note: newTicket.change_note ?? "Updated in place" },
          ),
        ),
      )
    }
    db = [clone(newTicket), ...db]
    return clone(newTicket)
  },

  /** PATCH /api/tickets/:id by dedupe_key (agent update in place) */
  async simulateUpdateInPlace(dedupeKey: string, changeNote: string, patch?: Partial<Ticket>): Promise<Ticket> {
    await latency()
    await requireAuth()
    const target = db.find((c) => c.dedupe_key === dedupeKey)
    if (!target) throw new ApiError(404, "No matching ticket")
    const at = nowIso()
    return clone(
      update(target.id, (c) =>
        log({ ...c, ...patch, updated_at: at, change_note: changeNote, history_summary: [...c.history_summary, changeNote] }, { who: c.source_agent, kind: "updated", note: changeNote }),
      ),
    )
  },

  /** Mock only: reseed. */
  async reset(): Promise<Ticket[]> {
    await latency(60)
    await requireAuth()
    db = structuredClone(MOCK_TICKETS)
    return clone(db)
  },
}
