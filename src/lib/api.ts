// Real API client. Every call is a fetch to
// the Nitro routes in server/routes/api (OpenAPI at /_openapi.json).
// Auth: httpOnly session cookie (browser) set by POST /api/session.
import type {
  Agent,
  Answer,
  Attachment,
  BackupDryRunResult,
  BackupFormat,
  BackupImportResult,
  CalendarEvent,
  Card,
  SearchResponse,
  Webhook,
  WebhookDelivery,
  WebhookWithSecret,
} from "./types"
import { buildSearchQueryString, type SearchFilterState } from "./search"
import { getSessionMe, type Me } from "./session"

export type { Me }

export class ApiError extends Error {
  status: number
  data?: Record<string, unknown>
  constructor(status: number, message: string, data?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.data = data
  }
}

export function isNetworkError(err: unknown): boolean {
  if (err instanceof ApiError) return false
  if (err instanceof TypeError) return true
  if (err instanceof Error && /network|failed to fetch|load failed/i.test(err.message)) return true
  return false
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ({ error?: string } & Record<string, unknown>) | null
    throw new ApiError(res.status, body?.error ?? `Request failed (${res.status})`, body ?? undefined)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}
const post = <T,>(path: string, body?: unknown, headers?: Record<string, string>) =>
  req<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body), headers })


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
    const { clearAllOfflineData } = await import("./offline")
    await clearAllOfflineData().catch(() => undefined)
  },
  listCards: () => req<Card[]>("/api/cards"),
  searchCards: (params: Partial<SearchFilterState> & { limit?: number }, signal?: AbortSignal) => {
    const qs = buildSearchQueryString(params)
    return req<SearchResponse>(`/api/search${qs ? `?${qs}` : ""}`, { signal })
  },
  getCard: (id: string) => req<Card>(`/api/cards/${encodeURIComponent(id)}`),
  // Calendar events (own resource; /api/events is the SSE stream).
  listCalendarEvents: (cardId?: string) =>
    req<CalendarEvent[]>(`/api/calendar-events${cardId ? `?card_id=${encodeURIComponent(cardId)}` : ""}`),
  getCalendarEvent: (id: string) => req<CalendarEvent>(`/api/calendar-events/${encodeURIComponent(id)}`),
  createCalendarEvent: (input: { card_id?: string | null; title: string; start_at: string; end_at?: string }) =>
    post<CalendarEvent>("/api/calendar-events", input),
  updateCalendarEvent: (
    id: string,
    patch: Partial<{ card_id: string; title: string; start_at: string; end_at: string | null }>,
  ) => req<CalendarEvent>(`/api/calendar-events/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteCalendarEvent: (id: string) =>
    req<void>(`/api/calendar-events/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listAgents: () => req<Agent[]>("/api/agents"),
  rotateAgentKey: (id: string) =>
    post<{ agentId: string; token: string }>(`/api/agents/${encodeURIComponent(id)}/key`),
  revokeAgentKey: (id: string) =>
    post<{ agentId: string; revoked: boolean; revokedAt: string; keyPrefix: string }>(
      `/api/agents/${encodeURIComponent(id)}/revoke-key`,
    ),
  testPushAgent: (id: string) =>
    post<{ cardId: string; wake: "sent" | "failed" | "none" }>(`/api/agents/${encodeURIComponent(id)}/test-push`),
  respond: (id: string, answers: Answer[], opts?: { baseUpdatedAt?: string; idempotencyKey?: string }) =>
    post<Card>(
      `/api/cards/${encodeURIComponent(id)}/decide`,
      opts?.baseUpdatedAt ? { answers, base_updated_at: opts.baseUpdatedAt } : { answers },
      opts?.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : undefined,
    ),
  submitBlock: (
    id: string,
    blockId: string,
    body: { optionId: string } | { answers: Record<string, string> },
  ) => post<Card>(`/api/cards/${encodeURIComponent(id)}/blocks/${encodeURIComponent(blockId)}/submit`, body),
  dismiss: (id: string, reason: string, opts?: { baseUpdatedAt?: string; idempotencyKey?: string }) =>
    post<Card>(
      `/api/cards/${encodeURIComponent(id)}/dismiss`,
      opts?.baseUpdatedAt ? { reason, base_updated_at: opts.baseUpdatedAt } : { reason },
      opts?.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : undefined,
    ),
  snooze: (id: string, until: string, label: string, opts?: { baseUpdatedAt?: string; idempotencyKey?: string }) =>
    post<Card>(
      `/api/cards/${encodeURIComponent(id)}/snooze`,
      opts?.baseUpdatedAt ? { until, label, base_updated_at: opts.baseUpdatedAt } : { until, label },
      opts?.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : undefined,
    ),
  unsnooze: (id: string) => post<Card>(`/api/cards/${encodeURIComponent(id)}/unsnooze`),
  acknowledge: (id: string) => post<Card>(`/api/cards/${encodeURIComponent(id)}/acknowledge`),
  checkStatus: (id: string) => post<Card>(`/api/cards/${encodeURIComponent(id)}/status-check`),
  sendChat: (id: string, body: string, attachments?: Attachment[], opts?: { idempotencyKey?: string }) =>
    post<Card>(
      `/api/cards/${encodeURIComponent(id)}/chat`,
      { body, attachments },
      opts?.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : undefined,
    ),
  listAttachments: () => req<Attachment[]>("/api/attachments"),
  async uploadAttachment(id: string | null, file: File): Promise<Attachment> {
    const form = new FormData()
    form.append("file", file)
    const res = await fetch(id ? `/api/cards/${id}/attachments` : "/api/attachments", { method: "POST", body: form })
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null
      throw new ApiError(res.status, body?.error ?? "Upload failed")
    }
    return (await res.json()) as Attachment
  },
  retryDelivery: (id: string) => post<Card>(`/api/cards/${id}/delivery/retry`),
  listWebhooks: () => req<Webhook[]>("/api/webhooks"),
  createWebhook: (input: { label?: string; url: string; events: string[]; enabled?: boolean }) =>
    post<WebhookWithSecret>("/api/webhooks", input),
  updateWebhook: (
    id: string,
    patch: Partial<{ label: string; url: string; events: string[]; enabled: boolean }>,
  ) => req<Webhook>(`/api/webhooks/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  rotateWebhookSecret: (id: string) =>
    post<WebhookWithSecret>(`/api/webhooks/${encodeURIComponent(id)}/rotate-secret`),
  deleteWebhook: (id: string) =>
    req<void>(`/api/webhooks/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listWebhookDeliveries: (id: string) =>
    req<WebhookDelivery[]>(`/api/webhooks/${encodeURIComponent(id)}/deliveries`),
  testWebhook: (id: string) =>
    post<WebhookDelivery>(`/api/webhooks/${encodeURIComponent(id)}/test`),
  backupExportUrl: (format: BackupFormat) => `/api/backup/export?format=${encodeURIComponent(format)}`,
  async dryRunBackupImport(file: File): Promise<BackupDryRunResult> {
    const form = new FormData()
    form.append("file", file)
    form.append("dry_run", "1")
    form.append("mode", "replace")
    const res = await fetch("/api/backup/import?dry_run=1", { method: "POST", body: form })
    const body = (await res.json().catch(() => null)) as (BackupDryRunResult & { error?: string }) | null
    if (!res.ok) throw new ApiError(res.status, body?.error ?? `Dry-run failed (${res.status})`)
    return body as BackupDryRunResult
  },
  async importBackup(file: File, confirmToken: string): Promise<BackupImportResult> {
    const form = new FormData()
    form.append("file", file)
    form.append("mode", "replace")
    form.append("confirm_token", confirmToken)
    const res = await fetch("/api/backup/import", { method: "POST", body: form })
    const body = (await res.json().catch(() => null)) as (BackupImportResult & { error?: string }) | null
    if (!res.ok) throw new ApiError(res.status, body?.error ?? `Restore failed (${res.status})`)
    return body as BackupImportResult
  },
}
