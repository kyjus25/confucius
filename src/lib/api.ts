// Real API client. Every call is a fetch to
// the Nitro routes in server/routes/api (OpenAPI at /_openapi.json).
// Auth: httpOnly session cookie (browser) set by POST /api/session.
import type { Agent, Answer, Attachment, CalendarEvent, Ticket } from "./types"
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
  // Calendar events (own resource; /api/events is the SSE stream).
  listCalendarEvents: (referenceId?: string) =>
    req<CalendarEvent[]>(`/api/calendar-events${referenceId ? `?reference_id=${encodeURIComponent(referenceId)}` : ""}`),
  getCalendarEvent: (id: string) => req<CalendarEvent>(`/api/calendar-events/${encodeURIComponent(id)}`),
  createCalendarEvent: (input: { reference_id?: string | null; title: string; start_at: string; end_at?: string }) =>
    post<CalendarEvent>("/api/calendar-events", input),
  updateCalendarEvent: (
    id: string,
    patch: Partial<{ reference_id: string; title: string; start_at: string; end_at: string | null }>,
  ) => req<CalendarEvent>(`/api/calendar-events/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteCalendarEvent: (id: string) =>
    req<void>(`/api/calendar-events/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listAgents: () => req<Agent[]>("/api/agents"),
  respond: (id: string, answers: Answer[]) => post<Ticket>(`/api/tickets/${id}/decide`, { answers }),
  dismiss: (id: string, reason: string) => post<Ticket>(`/api/tickets/${id}/dismiss`, { reason }),
  snooze: (id: string, until: string, label: string) => post<Ticket>(`/api/tickets/${id}/snooze`, { until, label }),
  unsnooze: (id: string) => post<Ticket>(`/api/tickets/${id}/unsnooze`),
  acknowledge: (id: string) => post<Ticket>(`/api/tickets/${id}/acknowledge`),
  checkStatus: (id: string) => post<Ticket>(`/api/tickets/${id}/status-check`),
  sendChat: (id: string, body: string, attachments?: Attachment[]) =>
    post<Ticket>(`/api/tickets/${id}/chat`, { body, attachments }),
  listAttachments: () => req<Attachment[]>("/api/attachments"),
  async uploadAttachment(id: string | null, file: File): Promise<Attachment> {
    const form = new FormData()
    form.append("file", file)
    const res = await fetch(id ? `/api/tickets/${id}/attachments` : "/api/attachments", { method: "POST", body: form })
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null
      throw new ApiError(res.status, body?.error ?? "Upload failed")
    }
    return (await res.json()) as Attachment
  },
  retryDelivery: (id: string) => post<Ticket>(`/api/tickets/${id}/delivery/retry`),
}
