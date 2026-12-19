// TanStack Query hooks over the mocked API (src/lib/api.ts).
// Components consume these; nothing reads the mock DB directly.

import * as React from "react"
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "@/lib/toast"
import { buildResponseRound } from "./response"
import { getSessionMe, type Me } from "./session"

// The mock API (and its seed data) is a lazy chunk: the shell paints
// from SSR + skeletons, then this loads alongside the first query.
// Auth stays light: session checks and login/logout are plain fetches
// against /api/session, no mock DB needed, so /login stays tiny.
const loadApi = () => import("./api").then((m) => m.api)
import type { Answer, Attachment, Ticket, Question } from "./types"

export const queryKeys = {
  me: ["me"] as const,
  tickets: ["tickets"] as const,
  ticket: (id: string) => ["tickets", id] as const,
  agents: ["agents"] as const,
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

/** Mock timers mutate the DB outside requests (delivery, chat replies).
 * Invalidate on change, the job SSE or polling does on the real backend.
 * Also a slow poll so agent pushes appear without a manual refresh. */
export function useMockChangeSync(enabled = true) {
  const qc = useQueryClient()
  React.useEffect(() => {
    if (!enabled) return
    let unsub: (() => void) | undefined
    let live = true
    void import("./api").then((m) => {
      if (!live) return
      unsub = m.onMockChange(() => {
        qc.invalidateQueries({ queryKey: queryKeys.tickets })
      })
    })
    return () => {
      live = false
      unsub?.()
    }
  }, [qc, enabled])
}

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: async (): Promise<Me> => {
      const me = await getSessionMe()
      if (!me) throw new Error("Missing API key")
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
    refetchInterval: 30_000,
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
  return useQuery({ queryKey: queryKeys.agents, queryFn: async () => (await loadApi()).listAgents(), enabled: typeof window !== "undefined" })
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

export function useMarkDone() {
  return useTicketMutation(async ({ id, detail }: { id: string; detail?: string }) => (await loadApi()).markDone(id, detail), {
    optimistic: (c) => ({ ...c, status: "done" }),
    onSuccess: () => toast.success("Marked Done"),
  })
}

export function useAddQuestionRound() {
  return useTicketMutation(
    async ({ id, questions, note }: { id: string; questions: Question[]; note?: string }) => (await loadApi()).addQuestionRound(id, questions, note),
    { onSuccess: (c) => toast.info(c.change_note ?? "Follow-up questions", { description: c.title }) },
  )
}

export function useSimulateFollowUp() {
  return useTicketMutation(async ({ id }: { id: string }) => (await loadApi()).simulateFollowUp(id), {
    onSuccess: (c) => toast.info(c.change_note ?? "Follow-up questions", { description: c.title }),
  })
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

export function useSimulatePush() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (ticket: Ticket) => (await loadApi()).simulatePush(ticket),
    onSuccess: (ticket) => {
      qc.invalidateQueries({ queryKey: queryKeys.tickets })
      toast.success("New ticket", { description: ticket.title })
    },
  })
}

export function useSimulateUpdateInPlace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ dedupeKey, changeNote, patch }: { dedupeKey: string; changeNote: string; patch?: Partial<Ticket> }) =>
      (await loadApi()).simulateUpdateInPlace(dedupeKey, changeNote, patch),
    onSuccess: (_c, { changeNote }) => {
      qc.invalidateQueries({ queryKey: queryKeys.tickets })
      toast.info("Updated", { description: changeNote })
    },
    onError: () => toast.error("No matching ticket"),
  })
}

export function useResetMock() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => (await loadApi()).reset(),
    onSuccess: (tickets) => {
      qc.setQueryData(queryKeys.tickets, tickets)
      qc.invalidateQueries({ queryKey: queryKeys.tickets })
    },
  })
}
