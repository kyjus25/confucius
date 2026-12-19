// Real API client. Same signatures the mock had; every call is a fetch to
// the Nitro routes in server/routes/api (OpenAPI at /_openapi.json).
// Auth: httpOnly session cookie (browser) set by POST /api/session.
import type { Agent, Answer, Attachment, Ticket, Question } from "./types"
import { getSessionMe, type Me } from "./session"

export type { Me }

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(res.status, body?.error ?? `Request failed (${res.status})`)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}
const post = <T,>(path: string, body?: unknown) =>
  req<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) })

// Kept for compatibility; change sync is polling now (queries.ts).
export function onMockChange(_fn: () => void) {
  return () => {}
}

export const api = {
  async me(): Promise<Me> {
    const me = await getSessionMe()
    if (!me) throw new ApiError(401, "Missing API key")
    return me
  },
  async login(key: string): Promise<Me> {
    const trimmed = key.trim()
    if (!trimmed) throw new ApiError(401, "Enter a key")
    return post<Me>("/api/session", { key: trimmed })
  },
  async logout(): Promise<void> {
    await fetch("/api/session", { method: "DELETE" }).catch(() => undefined)
  },
  listTickets: () => req<Ticket[]>("/api/tickets"),
  getTicket: (id: string) => req<Ticket>(`/api/tickets/${encodeURIComponent(id)}`),
  listAgents: () => req<Agent[]>("/api/agents"),
  respond: (id: string, answers: Answer[]) => post<Ticket>(`/api/tickets/${id}/decide`, { answers }),
  markDone: (id: string, detail?: string) => post<Ticket>(`/api/tickets/${id}/done`, { detail }),
  addQuestionRound: (id: string, questions: Question[], note?: string) =>
    post<Ticket>(`/api/tickets/${id}/questions`, { questions, note }),
  async simulateFollowUp(id: string): Promise<Ticket> {
    const c = await api.getTicket(id)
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
  dismiss: (id: string, reason: string) => post<Ticket>(`/api/tickets/${id}/dismiss`, { reason }),
  snooze: (id: string, until: string, label: string) => post<Ticket>(`/api/tickets/${id}/snooze`, { until, label }),
  unsnooze: (id: string) => post<Ticket>(`/api/tickets/${id}/unsnooze`),
  acknowledge: (id: string) => post<Ticket>(`/api/tickets/${id}/acknowledge`),
  checkStatus: (id: string) => post<Ticket>(`/api/tickets/${id}/status-check`),
  sendChat: (id: string, body: string, attachments?: Attachment[]) =>
    post<Ticket>(`/api/tickets/${id}/chat`, { body, attachments }),
  async uploadAttachment(id: string, file: File): Promise<Attachment> {
    const form = new FormData()
    form.append("file", file)
    const res = await fetch(`/api/tickets/${id}/attachments`, { method: "POST", body: form })
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null
      throw new ApiError(res.status, body?.error ?? "Upload failed")
    }
    return (await res.json()) as Attachment
  },
  retryDelivery: (id: string) => post<Ticket>(`/api/tickets/${id}/delivery/retry`),
  simulatePush: (ticket: Ticket) =>
    post<Ticket>("/api/tickets", {
      schema_version: ticket.schema_version,
      source_agent: ticket.source_agent,
      kind: ticket.kind,
      title: ticket.title,
      short_title: ticket.short_title,
      summary: ticket.summary,
      recommendation: ticket.recommendation,
      waiting_on: ticket.waiting_on,
      urgency: ticket.urgency,
      tags: ticket.tags,
      dedupe_key: ticket.dedupe_key,
      change_note: "Pushed via simulated agent call",
      links: ticket.links,
      relates_to: ticket.relates_to,
      components: ticket.components,
      questions: ticket.questions,
      provenance: ticket.provenance,
    }),
  async simulateUpdateInPlace(dedupeKey: string, changeNote: string, patch?: Partial<Ticket>): Promise<Ticket> {
    const tickets = await api.listTickets()
    const target = tickets.find((t) => t.dedupe_key === dedupeKey)
    if (!target) throw new ApiError(404, "No matching ticket")
    return req<Ticket>(`/api/tickets/${target.id}`, {
      method: "PATCH",
      body: JSON.stringify({ ...patch, change_note: changeNote }),
    })
  },
  reset: () => post<Ticket[]>("/api/reset"),
}
