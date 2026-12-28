// Live-update event bus behind GET /api/events (SSE, sse.js client),
// mirroring no-carrier's stream: one global stream per session, named
// events, `retry: 3000`, comment heartbeats, no server replay (the
// client refetches on reconnect). Events are hints, not payloads: they
// carry ids/status so the client invalidates its query caches and
// re-reads through the normal REST endpoints.
//
// Visibility matches card reads: the owner sees everything; authenticated
// agents see card, dashboard, calendar event, delivery, and attachment
// live events across all agents, plus agent events for themselves.

import type { Principal } from "./db"

export type LiveEventType =
  | "card.created"
  | "card.updated"
  | "card.responded"
  | "card.done"
  | "card.dismissed"
  | "card.snoozed"
  | "card.resolved"
  | "card.withdrawn"
  | "card.acknowledged"
  | "dashboard.updated"
  | "calendar_event.created"
  | "calendar_event.updated"
  | "calendar_event.deleted"
  | "agent.created"
  | "agent.updated"
  | "agent.deleted"
  | "profile.updated"
  | "delivery.updated"
  | "instance.wiped"
  | "instance.restored"
  | "attachment.created"

export interface LiveEvent {
  type: LiveEventType
  at: string
  card_id?: string
  source_agent?: string
  intent?: string
  status?: string
  title?: string
  agent_id?: string
  delivery?: string
  decision_id?: string
  /** Calendar-event frames: the event and its linked card. */
  event_id?: string
  /** Legacy alias of card_id for older receivers/clients. */
  ticket_id?: string
}

interface Subscriber {
  principal: Principal
  send: (frame: string) => void
}

// Module state must survive Nitro/Vite HMR module reloads in dev, the
// same reason db.ts parks its handle on globalThis: a reloaded module
// with a fresh subscriber set would silently drop every open stream.
const g = globalThis as typeof globalThis & {
  __confuciusSubscribers?: Set<Subscriber>
  __confuciusEventSeq?: number
  __confuciusBootId?: string
}
/** Per-process boot id sent in the SSE hello frame. A deploy restarts
 * the server, so a reconnecting client seeing a new boot id knows its
 * JS bundle is stale and reloads instead of silently running old code
 * with live data. */
export const BOOT_ID = (g.__confuciusBootId ??= crypto.randomUUID())
const subscribers = (g.__confuciusSubscribers ??= new Set<Subscriber>())

const CROSS_AGENT_READ_EVENTS = new Set<LiveEventType>([
  "card.created",
  "card.updated",
  "card.responded",
  "card.done",
  "card.dismissed",
  "card.snoozed",
  "card.resolved",
  "card.withdrawn",
  "card.acknowledged",
  "dashboard.updated",
  "calendar_event.created",
  "calendar_event.updated",
  "calendar_event.deleted",
  "delivery.updated",
  "attachment.created",
])

function visibleTo(event: LiveEvent, p: Principal): boolean {
  if (p.role === "owner") return true
  if (CROSS_AGENT_READ_EVENTS.has(event.type)) return true
  if (event.agent_id) return event.agent_id === p.agentId
  return false
}

export function publishLive(event: Omit<LiveEvent, "at">): void {
  if (subscribers.size === 0) return
  const full: LiveEvent = { ...event, ticket_id: event.ticket_id ?? event.card_id, at: new Date().toISOString() }
  const id = (g.__confuciusEventSeq = (g.__confuciusEventSeq ?? 0) + 1)
  const frame = `id: ${id}\nevent: ${full.type}\ndata: ${JSON.stringify(full)}\n\n`
  for (const sub of subscribers) {
    if (!visibleTo(full, sub.principal)) continue
    try {
      sub.send(frame)
    } catch {
      subscribers.delete(sub)
    }
  }
}

export function subscribeLive(principal: Principal, send: (frame: string) => void): () => void {
  const sub: Subscriber = { principal, send }
  subscribers.add(sub)
  return () => subscribers.delete(sub)
}
