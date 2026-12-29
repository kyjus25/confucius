// TanStack Query hooks over the real API (src/lib/api.ts).

import * as React from "react"
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "@/lib/toast"
import { buildResponseRound } from "./response"
import { getSessionMe, type Me } from "./session"
import { setAgentRegistry, setOwnerName } from "./agents"
import { cleanupLocalPushSubscription, clearAppBadge } from "./pwa"
import { ApiError, isNetworkError } from "./api"
import {
  clearAllOfflineData,
  enqueueOfflineAction,
  fetchClientMe,
  isCurrentlyOffline,
  reportNetworkFailure,
  reportNetworkSuccess,
} from "./offline"
import { loadCardsSnapshot, saveCardsSnapshot, type EnqueueInput } from "./offline-queue"

// The API client is a lazy chunk: the shell paints from SSR +
// skeletons, then this loads alongside the first query. Auth stays
// light: session checks and login/logout are plain fetches against
// /api/session, so /login stays tiny.
const loadApi = () => import("./api").then((m) => m.api)
import type { Answer, Attachment, Card } from "./types"
import { buildSearchQueryString, type SearchFilterState } from "./search"

export const queryKeys = {
  me: ["me"] as const,
  cards: ["cards"] as const,
  card: (id: string) => ["cards", id] as const,
  searchAll: ["search"] as const,
  search: (qs: string) => ["search", qs] as const,
  agents: ["agents"] as const,
  calendarEvents: ["calendar-events"] as const,
  calendarEventsFor: (cardId: string) => ["calendar-events", cardId] as const,
  attachments: ["attachments"] as const,
  webhooks: ["webhooks"] as const,
  webhookDeliveries: (id: string) => ["webhooks", id, "deliveries"] as const,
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

const CARD_EVENTS = [
  "card.created", "card.updated", "card.responded", "card.done",
  "card.dismissed", "card.snoozed", "card.resolved",
  "card.withdrawn", "card.acknowledged", "dashboard.updated",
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
    // Coalesce bursts (a push can emit card + dashboard frames) into
    // one invalidation per query family.
    const invalidate = (family: string) => {
      pending.add(family)
      if (timer) return
      timer = setTimeout(() => {
        timer = undefined
        for (const f of pending) {
          if (f === "cards") {
            qc.invalidateQueries({ queryKey: queryKeys.cards })
            qc.invalidateQueries({ queryKey: queryKeys.searchAll })
          }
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
        reportNetworkSuccess()
        if (openedOnce) {
          invalidate("cards")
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
          void clearAllOfflineData()
          // Drop the cached me: the root beforeLoad gate trusts it, so
          // leaving it in place bounces /login straight back home and
          // the dead session never reaches the login page.
          qc.removeQueries({ queryKey: queryKeys.me })
          invalidate("me")
        } else {
          setLiveStatus(openedOnce ? "reconnecting" : "connecting")
        }
      })
      let bootId: string | undefined
      sse.addEventListener("instance.hello", (ev: { data?: string }) => {
        try {
          const next = (JSON.parse(ev.data ?? "{}") as { boot_id?: string }).boot_id
          if (!next) return
          if (bootId && bootId !== next) {
            // Server restarted (deploy): this tab's bundle is stale.
            // SSE can deliver data, not code, so reload for the new build.
            window.location.reload()
            return
          }
          bootId = next
        } catch {}
      })
      for (const type of CARD_EVENTS) sse.addEventListener(type, () => invalidate("cards"))
      // Embedded card.events ride along with cards, so refresh both.
      for (const type of CALENDAR_EVENTS)
        sse.addEventListener(type, () => {
          invalidate("calendar-events")
          invalidate("cards")
        })
      for (const type of AGENT_EVENTS)
        sse.addEventListener(type, () => {
          invalidate("agents")
          invalidate("cards")
        })
      sse.addEventListener("attachment.created", () => { invalidate("attachments"); invalidate("cards") })
      sse.addEventListener("profile.updated", () => invalidate("me"))
      sse.addEventListener("instance.restored", () => invalidate("all"))
      sse.addEventListener("instance.wiped", () => {
        // Everything is gone, including this session. A cache
        // invalidation alone leaves the shell up with a cached me
        // that bounces /login back home; clear and hard-reload into
        // onboarding, same as the Settings wipe button does.
        qc.clear()
        clearAppBadge()
        void clearAllOfflineData().finally(() => {
          window.location.href = "/login"
        })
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
      if (typeof window === "undefined") {
        const me = await getSessionMe()
        if (!me) throw new Error("Missing API key")
        setOwnerName(me.name)
        return me
      }
      const res = await fetchClientMe()
      if (res.unauthed) {
        void clearAllOfflineData()
        throw new ApiError(401, "Missing API key")
      }
      if (!res.me) throw new Error("Offline")
      setOwnerName(res.me.name)
      return res.me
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
      const meRes = await fetchClientMe()
      if (!meRes.me) throw new Error("Missing API key")
      return meRes.me
    },
    onSuccess: (me: Me) => {
      if (me.role === "owner") setOwnerName(me.name)
      qc.setQueryData(queryKeys.me, me)
      qc.invalidateQueries({ queryKey: queryKeys.cards })
      qc.invalidateQueries({ queryKey: queryKeys.agents })
    },
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return async () => {
    await cleanupLocalPushSubscription({ deleteServer: true }).catch(() => undefined)
    await fetch("/api/session", { method: "DELETE" }).catch(() => undefined)
    await clearAllOfflineData().catch(() => undefined)
    qc.clear()
    clearAppBadge()
  }
}

function mergeNewerCards(existing: Card[] | undefined, incoming: Card[]): Card[] {
  if (!existing || existing.length === 0) return incoming
  const byId = new Map(existing.map((c) => [c.id, c]))
  return incoming.map((c) => {
    const prev = byId.get(c.id)
    if (!prev) return c
    return prev.updated_at > c.updated_at ? prev : c
  })
}

export function useCards(enabled = true) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: queryKeys.cards,
    queryFn: async () => {
      try {
        const res = await fetch("/api/cards", { credentials: "same-origin" })
        if (!res.ok) {
          reportNetworkSuccess()
          const body = (await res.json().catch(() => null)) as { error?: string } | null
          throw new ApiError(res.status, body?.error ?? `Request failed (${res.status})`)
        }
        const fromSwCache = res.headers.get("X-Confucius-SW-Cache") === "hit"
        if (!fromSwCache) reportNetworkSuccess()
        const cards = (await res.json()) as Card[]
        const merged = fromSwCache ? mergeNewerCards(qc.getQueryData<Card[]>(queryKeys.cards), cards) : cards
        saveCardsSnapshot(merged)
        return merged
      } catch (err) {
        if (isNetworkError(err)) {
          reportNetworkFailure()
          const snap = loadCardsSnapshot()
          if (snap) return snap.cards
        }
        throw err
      }
    },
    enabled: enabled && typeof window !== "undefined",
  })
}

export function useSearchCards(
  params: Partial<SearchFilterState> & { limit?: number },
  enabled = true,
) {
  const qs = buildSearchQueryString(params)
  return useQuery({
    queryKey: queryKeys.search(qs),
    queryFn: async ({ signal }) => (await loadApi()).searchCards(params, signal),
    enabled: enabled && typeof window !== "undefined",
    placeholderData: (prev) => prev,
    staleTime: 10_000,
    retry: false,
  })
}

export function useCard(id: string) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: queryKeys.card(id),
    queryFn: async () => {
      try {
        const card = await (await loadApi()).getCard(id)
        reportNetworkSuccess()
        return card
      } catch (err) {
        if (isNetworkError(err)) {
          reportNetworkFailure()
          const cached =
            qc.getQueryData<Card[]>(queryKeys.cards)?.find((c) => c.id === id) ??
            loadCardsSnapshot()?.cards.find((c) => c.id === id)
          if (cached) return cached
        }
        throw err
      }
    },
    enabled: typeof window !== "undefined",
    initialData: () => qc.getQueryData<Card[]>(queryKeys.cards)?.find((c) => c.id === id),
    initialDataUpdatedAt: () => qc.getQueryState(queryKeys.cards)?.dataUpdatedAt,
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

export function useCalendarEvents(cardId?: string) {
  return useQuery({
    queryKey: cardId ? queryKeys.calendarEventsFor(cardId) : queryKeys.calendarEvents,
    queryFn: async () => (await loadApi()).listCalendarEvents(cardId),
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
      qc.invalidateQueries({ queryKey: queryKeys.cards })
    },
  })
}

export function useAttachments() {
  return useQuery({
    queryKey: queryKeys.attachments,
    queryFn: async () => (await loadApi()).listAttachments(),
  })
}

/** Upload files to a card one after another; files that fail are reported by name. */
export function useUploadAttachments() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, files }: { id: string; files: File[] }) => {
      const api = await loadApi()
      let added = 0
      for (const file of files) {
        try {
          await api.uploadAttachment(id, file)
          added++
        } catch (err) {
          toast.error(`${file.name}: ${err instanceof ApiError && err.message ? err.message : "Upload failed"}`)
        }
      }
      return added
    },
    onSuccess: (added) => {
      if (added > 0) toast.success(added === 1 ? "File attached" : `${added} files attached`)
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.cards }),
        qc.invalidateQueries({ queryKey: queryKeys.attachments }),
      ]),
  })
}

export function useCreateCalendarEvent() {
  return useCalendarEventMutation(
    async (input: { card_id: string; title: string; start_at: string; end_at?: string }) =>
      (await loadApi()).createCalendarEvent(input),
  )
}

export function useUpdateCalendarEvent() {
  return useCalendarEventMutation(
    async ({ id, patch }: { id: string; patch: Partial<{ card_id: string; title: string; start_at: string; end_at: string | null }> }) =>
      (await loadApi()).updateCalendarEvent(id, patch),
  )
}

export function useDeleteCalendarEvent() {
  return useCalendarEventMutation(async ({ id }: { id: string }) => (await loadApi()).deleteCalendarEvent(id))
}

// ---- Mutations ----
interface CardMutationOptions<V> {
  optimistic?: (card: Card, vars: V) => Card
  onSuccess?: (card: Card, vars: V) => void
  onMutate?: (vars: V) => void
  errorMessage?: (error: unknown) => string | undefined
  /** When set, offline or network-failed mutations queue locally instead of
   * failing, keeping the card's current state so actions remain visible. */
  queueable?: (vars: V, card?: Card) => EnqueueInput | null
  queuedToast?: string
}

type CardMutationOutcome = { kind: "synced"; card: Card } | { kind: "queued" }

/** Shared card mutation: optimistic patch of list + detail caches,
 * rollback on error, server card written back on success, or queued
 * locally when offline / network fails. */
function useCardMutation<V extends { id: string }>(fn: (vars: V) => Promise<Card>, opts: CardMutationOptions<V> = {}) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (vars: V): Promise<CardMutationOutcome> => {
      const lookupCard = () =>
        qc.getQueryData<Card>(queryKeys.card(vars.id)) ??
        qc.getQueryData<Card[]>(queryKeys.cards)?.find((c) => c.id === vars.id)

      if (opts.queueable && isCurrentlyOffline()) {
        const input = opts.queueable(vars, lookupCard())
        if (input) {
          enqueueOfflineAction(input)
          return { kind: "queued" }
        }
      }

      try {
        const card = await fn(vars)
        reportNetworkSuccess()
        return { kind: "synced", card }
      } catch (err) {
        if (opts.queueable && isNetworkError(err)) {
          reportNetworkFailure()
          const input = opts.queueable(vars, lookupCard())
          if (input) {
            enqueueOfflineAction(input)
            return { kind: "queued" }
          }
        } else if (err instanceof ApiError) {
          reportNetworkSuccess()
        }
        throw err
      }
    },
    onMutate: async (vars) => {
      opts.onMutate?.(vars)
      await qc.cancelQueries({ queryKey: queryKeys.cards })
      const prevList = qc.getQueryData<Card[]>(queryKeys.cards)
      const prevCard = qc.getQueryData<Card>(queryKeys.card(vars.id))
      // Skip optimistic status mutations while offline for queueable actions so
      // the card stays visible with its actions alongside the Queued state.
      if (opts.optimistic && !(opts.queueable && isCurrentlyOffline())) {
        const patch = opts.optimistic
        qc.setQueryData<Card[]>(queryKeys.cards, (cs) => cs?.map((c) => (c.id === vars.id ? patch(c, vars) : c)))
        qc.setQueryData<Card>(queryKeys.card(vars.id), (c) => (c ? patch(c, vars) : c))
      }
      return { prevList, prevCard }
    },
    onError: (err, vars, ctx) => {
      if (ctx?.prevList) qc.setQueryData(queryKeys.cards, ctx.prevList)
      if (ctx?.prevCard) qc.setQueryData(queryKeys.card(vars.id), ctx.prevCard)
      toast.error(
        opts.errorMessage?.(err) ?? (err instanceof ApiError && err.message ? err.message : "Something went wrong"),
      )
    },
    onSuccess: (outcome, vars, ctx) => {
      if (outcome.kind === "queued") {
        // Restore pre-optimistic card state if we started online and fell back
        // to queuing after a network failure, so actions stay visible.
        if (ctx?.prevList) qc.setQueryData(queryKeys.cards, ctx.prevList)
        if (ctx?.prevCard) qc.setQueryData(queryKeys.card(vars.id), ctx.prevCard)
        toast(opts.queuedToast ?? "Queued for sync")
        return
      }
      const { card } = outcome
      qc.setQueryData<Card[]>(queryKeys.cards, (cs) => {
        if (!cs) return cs
        const next = cs.some((c) => c.id === card.id) ? cs.map((c) => (c.id === card.id ? card : c)) : [card, ...cs]
        saveCardsSnapshot(next)
        return next
      })
      qc.setQueryData(queryKeys.card(card.id), card)
      opts.onSuccess?.(card, vars)
    },
    onSettled: (outcome) => {
      if (outcome?.kind === "queued" || isCurrentlyOffline()) return
      void qc.invalidateQueries({ queryKey: queryKeys.cards })
    },
  })
}

export function useRespond() {
  return useCardMutation(
    async ({ id, answers }: { id: string; answers: Answer[] }) => (await loadApi()).respond(id, answers),
    {
      optimistic: (c, { answers }) => {
        const round = buildResponseRound(answers, c.responses.length + 1)
        return { ...c, status: "responded", decision: round, responses: [...c.responses, round] }
      },
      queueable: ({ id, answers }, card) => ({
        card_id: id,
        card_title: card?.title,
        base_updated_at: card?.updated_at ?? "",
        action: "decide",
        payload: { answers },
      }),
      queuedToast: "Decision queued for sync",
      onSuccess: (_c, { answers }) => toast.success(answers.length > 1 ? `Sent ${answers.length} answers` : "Answer sent"),
    },
  )
}

export function useDismiss() {
  return useCardMutation(async ({ id, reason }: { id: string; reason: string }) => (await loadApi()).dismiss(id, reason), {
    optimistic: (c, { reason }) => ({
      ...c,
      status: "dismissed",
      resolution: { kind: "Dismissed", at: new Date().toISOString(), detail: `“${reason}”` },
    }),
    queueable: ({ id, reason }, card) => ({
      card_id: id,
      card_title: card?.title,
      base_updated_at: card?.updated_at ?? "",
      action: "dismiss",
      payload: { reason },
    }),
    queuedToast: "Dismissal queued for sync",
    onSuccess: () => toast("Dismissed"),
  })
}

export function useSnooze() {
  return useCardMutation(async ({ id, until, label }: { id: string; until: string; label: string }) => (await loadApi()).snooze(id, until, label), {
    optimistic: (c, { until }) => ({ ...c, status: "snoozed", snoozed_until: until }),
    queueable: ({ id, until, label }, card) => ({
      card_id: id,
      card_title: card?.title,
      base_updated_at: card?.updated_at ?? "",
      action: "snooze",
      payload: { until, label },
    }),
    queuedToast: "Snooze queued for sync",
    onSuccess: (_c, { label }) => toast(`Snoozed ${label}`),
  })
}

export function useUnsnooze() {
  return useCardMutation(async ({ id }: { id: string }) => (await loadApi()).unsnooze(id), {
    optimistic: (c) => ({ ...c, status: "open", snoozed_until: undefined }),
  })
}

export function useAcknowledge() {
  return useCardMutation(async ({ id }: { id: string }) => (await loadApi()).acknowledge(id), {
    optimistic: (c) => (c.intent === "know" && c.status === "open" ? { ...c, status: "acknowledged" } : c),
  })
}

export function useCheckStatus() {
  return useCardMutation(async ({ id }: { id: string; isDash?: boolean }) => (await loadApi()).checkStatus(id), {
    onMutate: ({ id, isDash }) => toast.loading(isDash ? "Recalculating…" : "Checking…", { id: `sc-${id}` }),
    onSuccess: (c) => toast.success(c.change_note ?? "Checked", { id: `sc-${c.id}` }),
  })
}

export function useSendChat() {
  return useCardMutation(
    async ({ id, body, attachments }: { id: string; body: string; attachments?: Attachment[] }) => (await loadApi()).sendChat(id, body, attachments),
    {
      optimistic: (c, { body, attachments }) => ({
        ...c,
        chat: [...c.chat, { id: `tmp-${Date.now()}`, at: new Date().toISOString(), from: "owner" as const, body, attachments }],
      }),
      queueable: ({ id, body, attachments }, card) => {
        if (attachments && attachments.length > 0) return null
        if (!body.trim()) return null
        return {
          card_id: id,
          card_title: card?.title,
          base_updated_at: card?.updated_at ?? "",
          action: "chat",
          payload: { body: body.trim() },
        }
      },
      queuedToast: "Message queued for sync",
    },
  )
}

export function useRetryDelivery() {
  return useCardMutation(async ({ id }: { id: string }) => (await loadApi()).retryDelivery(id), {
    onSuccess: () => toast("Retrying"),
  })
}

export function useSubmitBlock() {
  return useCardMutation(
    async ({
      id,
      blockId,
      body,
    }: {
      id: string
      blockId: string
      body: { optionId: string } | { answers: Record<string, string> }
    }) => (await loadApi()).submitBlock(id, blockId, body),
    {
      onSuccess: (_c, { body }) => toast.success("optionId" in body ? "Vote recorded" : "Form submitted"),
      errorMessage: (e) => (e instanceof Error && e.message ? e.message : undefined),
    },
  )
}

export function useWebhooks(enabled = true) {
  return useQuery({
    queryKey: queryKeys.webhooks,
    queryFn: async () => (await loadApi()).listWebhooks(),
    enabled: enabled && typeof window !== "undefined",
  })
}

export function useWebhookDeliveries(id: string, enabled = false) {
  return useQuery({
    queryKey: queryKeys.webhookDeliveries(id),
    queryFn: async () => (await loadApi()).listWebhookDeliveries(id),
    enabled: enabled && typeof window !== "undefined",
  })
}

export function useCreateWebhook() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: { label?: string; url: string; events: string[]; enabled?: boolean }) =>
      (await loadApi()).createWebhook(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.webhooks }),
  })
}

export function useUpdateWebhook() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({
      id,
      patch,
    }: {
      id: string
      patch: Partial<{ label: string; url: string; events: string[]; enabled: boolean }>
    }) => (await loadApi()).updateWebhook(id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.webhooks }),
  })
}

export function useRotateWebhookSecret() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => (await loadApi()).rotateWebhookSecret(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.webhooks }),
  })
}

export function useDeleteWebhook() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => (await loadApi()).deleteWebhook(id),
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: queryKeys.webhooks })
      qc.removeQueries({ queryKey: queryKeys.webhookDeliveries(id) })
    },
  })
}

export function useTestWebhook() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => (await loadApi()).testWebhook(id),
    onSettled: (_data, _err, id) => {
      qc.invalidateQueries({ queryKey: queryKeys.webhookDeliveries(id) })
    },
  })
}

export function useRotateAgentKey() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => (await loadApi()).rotateAgentKey(id),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not rotate key"),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.agents }),
  })
}

export function useRevokeAgentKey() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => (await loadApi()).revokeAgentKey(id),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not revoke key"),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.agents }),
  })
}

export function useTestPushAgent() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => (await loadApi()).testPushAgent(id),
    onSuccess: (r) => {
      toast.success("Test card pushed", {
        description:
          r.wake === "sent"
            ? "Wake ping sent."
            : r.wake === "failed"
              ? "Wake ping failed; agent can still poll."
              : "No wake URL; agent polls for decisions.",
      })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Test push failed"),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.cards })
      qc.invalidateQueries({ queryKey: queryKeys.agents })
    },
  })
}

