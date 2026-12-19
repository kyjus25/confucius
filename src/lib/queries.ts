// TanStack Query hooks over the real API (src/lib/api.ts).

import * as React from "react"
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "@/lib/toast"
import { buildResponseRound } from "./response"
import { getSessionMe, type Me } from "./session"
import { setAgentRegistry, setOwnerName } from "./agents"

// The API client is a lazy chunk: the shell paints from SSR +
// skeletons, then this loads alongside the first query. Auth stays
// light: session checks and login/logout are plain fetches against
// /api/session, so /login stays tiny.
const loadApi = () => import("./api").then((m) => m.api)
import type { Answer, Attachment, Ticket } from "./types"

export const queryKeys = {
  me: ["me"] as const,
  tickets: ["tickets"] as const,
  ticket: (id: string) => ["tickets", id] as const,
  agents: ["agents"] as const,
  calendarEvents: ["calendar-events"] as const,
  calendarEventsFor: (referenceId: string) => ["calendar-events", referenceId] as const,
  attachments: ["attachments"] as const,
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        retry: 1,
        refetchOnWindowFocus: true,
      },
      mutations: { retry: 0 },
    },
  })
}


export type LiveStatus = "connecting" | "connected" | "reconnecting" | "disconnected"

// Module-level live-stream status, shared by useLiveSync (writer) and
// the account PFP dot (reader) without threading props through the shell.
let liveStatus: LiveStatus = "disconnected"
const liveStatusListeners = new Set<() => void>()
function setLiveStatus(next: LiveStatus) {
  if (liveStatus === next) return
  liveStatus = next
  for (const fn of liveStatusListeners) fn()
}
export function useLiveStatus(): LiveStatus {
  return React.useSyncExternalStore(
    (fn) => {
      liveStatusListeners.add(fn)
      return () => liveStatusListeners.delete(fn)
    },
    () => liveStatus,
    () => "disconnected" as LiveStatus,
  )
}

const TICKET_EVENTS = [
  "ticket.created", "ticket.updated", "ticket.responded", "ticket.done",
  "ticket.dismissed", "ticket.snoozed", "ticket.resolved",
  "ticket.withdrawn", "ticket.acknowledged", "dashboard.updated",
  "delivery.updated",
]
const AGENT_EVENTS = ["agent.created", "agent.updated", "agent.deleted"]
const CALENDAR_EVENTS = ["calendar_event.created", "calendar_event.updated", "calendar_event.deleted"]

/** Live sync over SSE (sse.js), mirroring no-carrier: one global stream
 * for the session, named events are cache-invalidation hints, and a
 * reconnect refetches everything (the stream has no replay, so events
 * published while disconnected are recovered by that refetch). sse.js
 * rides XHR, so the session cookie authenticates it; autoReconnect
 * retries forever on the server's `retry: 3000` schedule. */
export function useLiveSync(enabled = true) {
  const qc = useQueryClient()
  React.useEffect(() => {
    if (!enabled || typeof window === "undefined") {
      setLiveStatus("disconnected")
      return
    }
    setLiveStatus("connecting")
    let cancelled = false
    let client: { close: () => void } | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const pending = new Set<string>()
    // Coalesce bursts (a push can emit ticket + dashboard frames) into
    // one invalidation per query family.
    const invalidate = (family: string) => {
      pending.add(family)
      if (timer) return
      timer = setTimeout(() => {
        timer = undefined
        for (const f of pending) {
          if (f === "tickets") qc.invalidateQueries({ queryKey: queryKeys.tickets })
          else if (f === "calendar-events") qc.invalidateQueries({ queryKey: queryKeys.calendarEvents })
          else if (f === "agents") qc.invalidateQueries({ queryKey: queryKeys.agents })
          else if (f === "attachments") qc.invalidateQueries({ queryKey: queryKeys.attachments })
          else if (f === "me") qc.invalidateQueries({ queryKey: queryKeys.me })
          else qc.invalidateQueries()
        }
        pending.clear()
      }, 150)
    }
    void import("sse.js").then(({ SSE }) => {
      if (cancelled) return
      const sse = new SSE("/api/events", {
        headers: { Accept: "text/event-stream" },
        withCredentials: true,
        autoReconnect: true,
        reconnectDelay: 3000,
        maxRetries: null,
        useLastEventId: true,
      })
      client = sse
      let openedOnce = false
      sse.addEventListener("open", (ev: { responseCode?: number }) => {
        // sse.js fires open on header receipt, before status checks: a
        // 401 attempt must not count as a (re)connect.
        if (typeof ev.responseCode === "number" && (ev.responseCode < 200 || ev.responseCode >= 300)) return
        setLiveStatus("connected")
        if (openedOnce) {
          invalidate("tickets")
          invalidate("calendar-events")
          invalidate("agents")
          invalidate("me")
        }
        openedOnce = true
      })
      sse.addEventListener("error", (ev: { responseCode?: number }) => {
        // Dead session: stop retrying with it; the me query drives the
        // redirect to /login, and signing back in remounts this hook.
        if (ev.responseCode === 401) {
          sse.close()
          setLiveStatus("disconnected")
          // Drop the cached me: the root beforeLoad gate trusts it, so
          // leaving it in place bounces /login straight back home and
          // the dead session never reaches the login page.
          qc.removeQueries({ queryKey: queryKeys.me })
          invalidate("me")
        } else {
          setLiveStatus(openedOnce ? "reconnecting" : "connecting")
        }
      })
      for (const type of TICKET_EVENTS) sse.addEventListener(type, () => invalidate("tickets"))
      // Embedded ticket.events ride along with tickets, so refresh both.
      for (const type of CALENDAR_EVENTS)
        sse.addEventListener(type, () => {
          invalidate("calendar-events")
          invalidate("tickets")
        })
      for (const type of AGENT_EVENTS)
        sse.addEventListener(type, () => {
          invalidate("agents")
          invalidate("tickets")
        })
      sse.addEventListener("attachment.created", () => { invalidate("attachments"); invalidate("tickets") })
      sse.addEventListener("profile.updated", () => invalidate("me"))
      sse.addEventListener("instance.wiped", () => {
        // Everything is gone, including this session. A cache
        // invalidation alone leaves the shell up with a cached me
        // that bounces /login back home; clear and hard-reload into
        // onboarding, same as the Settings wipe button does.
        qc.clear()
        window.location.href = "/login"
      })
    })
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      client?.close()
      setLiveStatus("disconnected")
    }
  }, [qc, enabled])
}

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: async (): Promise<Me> => {
      const me = await getSessionMe()
      if (!me) throw new Error("Missing API key")
      setOwnerName(me.name)
      return me
    },
    retry: false,
    staleTime: 60_000,
  })
}

export function useLogin() {
  const qc = useQueryClient()
  return useMutation({
    // Stay on the login page until /me confirms the session cookie
    // round-trips. isPending covers the POST and the /me check, so
    // the button spinner spans the whole wait and navigation only
    // happens with a confirmed session.
    mutationFn: async (key: string): Promise<Me> => {
      const trimmed = key.trim()
      if (!trimmed) throw new Error("Enter a key")
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: trimmed }),
      })
      if (!res.ok) throw new Error("That key did not work.")
      await res.json().catch(() => undefined)
      const me = await getSessionMe()
      if (!me) throw new Error("Missing API key")
      return me
    },
    onSuccess: (me: Me) => {
      if (me.role === "owner") setOwnerName(me.name)
      qc.setQueryData(queryKeys.me, me)
      qc.invalidateQueries({ queryKey: queryKeys.tickets })
      qc.invalidateQueries({ queryKey: queryKeys.agents })
    },
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return async () => {
    await fetch("/api/session", { method: "DELETE" }).catch(() => undefined)
    qc.clear()
  }
}

export function useTickets() {
  return useQuery({
    queryKey: queryKeys.tickets,
    queryFn: async () => (await loadApi()).listTickets(),
    enabled: typeof window !== "undefined",
  })
}

export function useTicket(id: string) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: queryKeys.ticket(id),
    queryFn: async () => (await loadApi()).getTicket(id),
    enabled: typeof window !== "undefined",
    initialData: () => qc.getQueryData<Ticket[]>(queryKeys.tickets)?.find((c) => c.id === id),
    initialDataUpdatedAt: () => qc.getQueryState(queryKeys.tickets)?.dataUpdatedAt,
  })
}

export function useAgents() {
  return useQuery({
    queryKey: queryKeys.agents,
    queryFn: async () => {
      const agents = await (await loadApi()).listAgents()
      setAgentRegistry(agents)
      return agents
    },
    enabled: typeof window !== "undefined",
  })
}

export function useCalendarEvents(referenceId?: string) {
  return useQuery({
    queryKey: referenceId ? queryKeys.calendarEventsFor(referenceId) : queryKeys.calendarEvents,
    queryFn: async () => (await loadApi()).listCalendarEvents(referenceId),
    enabled: typeof window !== "undefined",
  })
}

function useCalendarEventMutation<V>(fn: (vars: V) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onError: () => toast.error("Something went wrong"),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.calendarEvents })
      qc.invalidateQueries({ queryKey: queryKeys.tickets })
    },
  })
}

export function useAttachments() {
  return useQuery({
    queryKey: queryKeys.attachments,
    queryFn: async () => (await loadApi()).listAttachments(),
  })
}

export function useCreateCalendarEvent() {
  return useCalendarEventMutation(
    async (input: { reference_id: string; title: string; start_at: string; end_at?: string }) =>
      (await loadApi()).createCalendarEvent(input),
  )
}

export function useUpdateCalendarEvent() {
  return useCalendarEventMutation(
    async ({ id, patch }: { id: string; patch: Partial<{ reference_id: string; title: string; start_at: string; end_at: string | null }> }) =>
      (await loadApi()).updateCalendarEvent(id, patch),
  )
}

export function useDeleteCalendarEvent() {
  return useCalendarEventMutation(async ({ id }: { id: string }) => (await loadApi()).deleteCalendarEvent(id))
}

// ---- Mutations ----
interface TicketMutationOptions<V> {
  optimistic?: (ticket: Ticket, vars: V) => Ticket
  onSuccess?: (ticket: Ticket, vars: V) => void
  onMutate?: (vars: V) => void
}

/** Shared ticket mutation: optimistic patch of list + detail caches,
 * rollback on error, server ticket written back on success. */
function useTicketMutation<V extends { id: string }>(fn: (vars: V) => Promise<Ticket>, opts: TicketMutationOptions<V> = {}) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onMutate: async (vars) => {
      opts.onMutate?.(vars)
      await qc.cancelQueries({ queryKey: queryKeys.tickets })
      const prevList = qc.getQueryData<Ticket[]>(queryKeys.tickets)
      const prevTicket = qc.getQueryData<Ticket>(queryKeys.ticket(vars.id))
      if (opts.optimistic) {
        const patch = opts.optimistic
        qc.setQueryData<Ticket[]>(queryKeys.tickets, (cs) => cs?.map((c) => (c.id === vars.id ? patch(c, vars) : c)))
        qc.setQueryData<Ticket>(queryKeys.ticket(vars.id), (c) => (c ? patch(c, vars) : c))
      }
      return { prevList, prevTicket }
    },
    onError: (_e, vars, ctx) => {
      if (ctx?.prevList) qc.setQueryData(queryKeys.tickets, ctx.prevList)
      if (ctx?.prevTicket) qc.setQueryData(queryKeys.ticket(vars.id), ctx.prevTicket)
      toast.error("Something went wrong")
    },
    onSuccess: (ticket, vars) => {
      qc.setQueryData<Ticket[]>(queryKeys.tickets, (cs) => {
        if (!cs) return cs
        return cs.some((c) => c.id === ticket.id) ? cs.map((c) => (c.id === ticket.id ? ticket : c)) : [ticket, ...cs]
      })
      qc.setQueryData(queryKeys.ticket(ticket.id), ticket)
      opts.onSuccess?.(ticket, vars)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.tickets }),
  })
}

export function useRespond() {
  return useTicketMutation(
    async ({ id, answers }: { id: string; answers: Answer[] }) => (await loadApi()).respond(id, answers),
    {
      optimistic: (c, { answers }) => {
        const round = buildResponseRound(answers, c.responses.length + 1)
        return { ...c, status: "responded", decision: round, responses: [...c.responses, round] }
      },
      onSuccess: (_c, { answers }) => toast.success(answers.length > 1 ? `Sent ${answers.length} answers` : "Answer sent"),
    },
  )
}

export function useDismiss() {
  return useTicketMutation(async ({ id, reason }: { id: string; reason: string }) => (await loadApi()).dismiss(id, reason), {
    optimistic: (c, { reason }) => ({
      ...c,
      status: "dismissed",
      resolution: { kind: "Dismissed", at: new Date().toISOString(), detail: `“${reason}”` },
    }),
    onSuccess: () => toast("Dismissed"),
  })
}

export function useSnooze() {
  return useTicketMutation(async ({ id, until, label }: { id: string; until: string; label: string }) => (await loadApi()).snooze(id, until, label), {
    optimistic: (c, { until }) => ({ ...c, status: "snoozed", snoozed_until: until }),
    onSuccess: (_c, { label }) => toast(`Snoozed ${label}`),
  })
}

export function useUnsnooze() {
  return useTicketMutation(async ({ id }: { id: string }) => (await loadApi()).unsnooze(id), {
    optimistic: (c) => ({ ...c, status: "open", snoozed_until: undefined }),
  })
}

export function useAcknowledge() {
  return useTicketMutation(async ({ id }: { id: string }) => (await loadApi()).acknowledge(id), {
    optimistic: (c) => (c.kind === "fyi" && c.status === "open" ? { ...c, status: "acknowledged" } : c),
  })
}

export function useCheckStatus() {
  return useTicketMutation(async ({ id }: { id: string; isDash?: boolean }) => (await loadApi()).checkStatus(id), {
    onMutate: ({ id, isDash }) => toast.loading(isDash ? "Recalculating…" : "Checking…", { id: `sc-${id}` }),
    onSuccess: (c) => toast.success(c.change_note ?? "Checked", { id: `sc-${c.id}` }),
  })
}

export function useSendChat() {
  return useTicketMutation(
    async ({ id, body, attachments }: { id: string; body: string; attachments?: Attachment[] }) => (await loadApi()).sendChat(id, body, attachments),
    {
      optimistic: (c, { body, attachments }) => ({
        ...c,
        chat: [...c.chat, { id: `tmp-${Date.now()}`, at: new Date().toISOString(), from: "owner" as const, body, attachments }],
      }),
    },
  )
}

export function useRetryDelivery() {
  return useTicketMutation(async ({ id }: { id: string }) => (await loadApi()).retryDelivery(id), {
    onSuccess: () => toast("Retrying"),
  })
}

