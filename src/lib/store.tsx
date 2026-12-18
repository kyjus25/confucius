import * as React from "react"
import { toast } from "sonner"
import type { AgentId, Attachment, Card, ChatMessage, DeliveryStatus, HistoryEntry, Urgency } from "./types"
import { MOCK_CARDS } from "./mock-data"
import { agentName } from "./agents"
import { isStale } from "./format"

// In-memory mock store. Every action here maps 1:1 to a future API call
// (see PRD §8). Timers simulate wake pings and agent replies.

type Updater = (c: Card) => Card

interface Store {
  cards: Card[]
  get: (id: string) => Card | undefined
  decide: (id: string, optionId: string, note?: string) => void
  dismiss: (id: string, reason: string) => void
  snooze: (id: string, until: string, label: string) => void
  unsnooze: (id: string) => void
  acknowledge: (id: string) => void
  statusCheck: (id: string) => void
  setUrgency: (id: string, u: Urgency) => void
  sendChat: (id: string, body: string, attachments?: Attachment[]) => void
  retryDelivery: (id: string) => void
  simulatePush: (card: Card) => void
  simulateUpdateInPlace: (dedupeKey: string, changeNote: string, patch?: Partial<Card>) => void
  reset: () => void
}

// Preserve the Context instance across Vite HMR updates so consumers never see
// "useStore outside StoreProvider" after a hot reload.
const CTX_KEY = "__confucius_store_ctx__"
const g = globalThis as Record<string, unknown>
const Ctx = (g[CTX_KEY] ??= React.createContext<Store | null>(null)) as React.Context<Store | null>

const nowIso = () => new Date().toISOString()
const uid = () => Math.random().toString(36).slice(2, 9)

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [cards, setCards] = React.useState<Card[]>(MOCK_CARDS)

  const update = React.useCallback((id: string, fn: Updater) => {
    setCards((cs) => cs.map((c) => (c.id === id ? fn(c) : c)))
  }, [])

  const log = (c: Card, e: Omit<HistoryEntry, "at">): Card => ({
    ...c,
    history: [...c.history, { at: nowIso(), ...e }],
  })

  const setDelivery = React.useCallback(
    (id: string, delivery: DeliveryStatus, extra?: Partial<HistoryEntry>) =>
      update(id, (c) => {
        if (!c.decision) return c
        const next = { ...c, decision: { ...c.decision, delivery, lastAttemptAt: nowIso() } }
        return extra ? log(next, { who: "system", kind: "delivered", note: extra.note ?? "" }) : next
      }),
    [update],
  )

  const runDelivery = React.useCallback(
    (id: string, agent: AgentId) => {
      setTimeout(() => setDelivery(id, "pinging"), 500)
      setTimeout(() => setDelivery(id, "delivered"), 1600)
      setTimeout(() => {
        setDelivery(id, "acked", { note: `Wake ping delivered — ${agentName(agent)} fetched the decision` })
      }, 3200)
    },
    [setDelivery],
  )

  const store: Store = React.useMemo(
    () => ({
      cards,
      get: (id) => cards.find((c) => c.id === id),

      decide: (id, optionId, note) => {
        const c = cards.find((x) => x.id === id)
        if (!c) return
        const opt = c.options.find((o) => o.id === optionId)
        const label = opt?.label ?? (optionId === "custom" ? "Custom" : optionId)
        const at = nowIso()
        update(id, (c) =>
          log(
            {
              ...c,
              status: "decided",
              updated_at: at,
              decision: { id: `dec-${uid()}`, at, optionId, optionLabel: label, note, delivery: "recorded", attempts: 1 },
              resolution: {
                kind: "Done",
                at,
                detail:
                  optionId === "custom" && note
                    ? `Justin answered: “${note}”`
                    : `Justin chose ${label}${note ? ` — “${note}”` : ""}.`,
              },
            },
            { who: "justin", kind: "decided", note: optionId === "custom" && note ? note : label },
          ),
        )
        toast.success(optionId === "custom" ? "Sent custom answer" : `Decided: ${label}`, {
          description: `${agentName(c.source_agent)} is being woken up with your answer.`,
        })
        runDelivery(id, c.source_agent)
      },

      dismiss: (id, reason) => {
        const c = cards.find((x) => x.id === id)
        if (!c) return
        const at = nowIso()
        update(id, (c) =>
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
        toast(`Dismissed`, { description: `${agentName(c.source_agent)} will be told you chose to ignore it, and why.` })
        runDelivery(id, c.source_agent)
      },

      snooze: (id, until, label) => {
        update(id, (c) => log({ ...c, status: "snoozed", snoozed_until: until }, { who: "justin", kind: "snoozed", note: `Snoozed ${label}` }))
        toast(`Snoozed ${label}`, { description: "It comes back on its own." })
      },

      unsnooze: (id) => {
        update(id, (c) => log({ ...c, status: "open", snoozed_until: undefined }, { who: "justin", kind: "snoozed", note: "Unsnoozed" }))
      },

      acknowledge: (id) => {
        const c = cards.find((x) => x.id === id)
        if (!c || c.kind !== "fyi" || c.status !== "open") return
        const at = nowIso()
        update(id, (c) =>
          log(
            { ...c, status: "acknowledged", resolution: { kind: "Acknowledged", at, detail: "Opened by Justin." } },
            { who: "justin", kind: "acknowledged", note: "Opened — FYI cleared" },
          ),
        )
      },

      statusCheck: (id) => {
        const c = cards.find((x) => x.id === id)
        if (!c) return
        const isDash = c.kind === "dashboard"
        update(id, (c) => log(c, { who: "justin", kind: "status_check", note: isDash ? "Asked agent to recalculate" : "Asked agent to check status" }))
        toast.loading(`Asked ${agentName(c.source_agent)} to ${isDash ? "recalculate" : "check status"}`, { id: `sc-${id}` })
        setTimeout(() => {
          const at = nowIso()
          const note = isDash ? "Recalculated — numbers are current" : "Re-verified — still needs you"
          update(id, (c) =>
            log(
              { ...c, updated_at: at, change_note: note, provenance: { ...c.provenance, infoAge: at } },
              { who: c.source_agent, kind: "updated", note },
            ),
          )
          toast.success(note, { id: `sc-${id}` })
        }, 2400)
      },

      setUrgency: (id, u) => {
        update(id, (c) => log({ ...c, urgency: u }, { who: "justin", kind: "updated", note: `Urgency set to ${u}` }))
      },

      sendChat: (id, body, attachments) => {
        const c = cards.find((x) => x.id === id)
        if (!c) return
        const msg: ChatMessage = { id: uid(), at: nowIso(), from: "justin", body, attachments }
        const typing: ChatMessage = { id: `typing-${uid()}`, at: nowIso(), from: c.source_agent, body: "", pending: true }
        update(id, (c) => ({ ...c, chat: [...c.chat, msg] }))
        setTimeout(() => update(id, (c) => ({ ...c, chat: [...c.chat, typing] })), 700)
        setTimeout(() => {
          const reply: ChatMessage = {
            id: uid(),
            at: nowIso(),
            from: c.source_agent,
            body: attachments?.length
              ? `Got ${attachments[0].name}. I'll fold it into the card and update the summary.`
              : "Good question — I checked the source again. Nothing has changed since the last update, but I've added the detail to the card so it's there next time.",
          }
          update(id, (c) =>
            log(
              {
                ...c,
                chat: [...c.chat.filter((m) => m.id !== typing.id), reply],
                updated_at: nowIso(),
                change_note: "Updated after your question",
              },
              { who: c.source_agent, kind: "updated", note: "Updated after card chat" },
            ),
          )
        }, 2600)
      },

      retryDelivery: (id) => {
        update(id, (c) => (c.decision ? { ...c, decision: { ...c.decision, attempts: c.decision.attempts + 1 } } : c))
        const c = cards.find((x) => x.id === id)
        if (c) runDelivery(id, c.source_agent)
        toast("Retrying wake ping")
      },

      simulatePush: (newCard) => {
        setCards((cs) => {
          const existing = cs.find((c) => c.dedupe_key === newCard.dedupe_key && c.status === "open")
          if (existing) {
            const at = nowIso()
            return cs.map((c) =>
              c.id === existing.id
                ? log(
                    {
                      ...c,
                      title: newCard.title,
                      summary: newCard.summary,
                      updated_at: at,
                      change_note: newCard.change_note ?? "Updated in place via dedupe_key",
                    },
                    { who: newCard.source_agent, kind: "updated", note: newCard.change_note ?? "Updated in place" },
                  )
                : c,
            )
          }
          return [newCard, ...cs]
        })
        toast.success(`Pushed by ${agentName(newCard.source_agent)}`, { description: newCard.title })
      },

      simulateUpdateInPlace: (dedupeKey, changeNote, patch) => {
        const target = cards.find((c) => c.dedupe_key === dedupeKey)
        if (!target) {
          toast.error("No open card matches that dedupe_key")
          return
        }
        const at = nowIso()
        update(target.id, (c) =>
          log(
            {
              ...c,
              ...patch,
              updated_at: at,
              change_note: changeNote,
              history_summary: [...c.history_summary, changeNote],
            },
            { who: c.source_agent, kind: "updated", note: changeNote },
          ),
        )
        toast.info(`Updated in place (${dedupeKey})`, { description: changeNote })
      },

      reset: () => setCards(MOCK_CARDS),
    }),
    [cards, update, runDelivery],
  )

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function useStore() {
  const s = React.useContext(Ctx)
  if (!s) throw new Error("useStore outside StoreProvider")
  return s
}

// ---- Selectors ----
export const isOpen = (c: Card) => c.status === "open"
export const isClosed = (c: Card) => ["decided", "dismissed", "resolved", "withdrawn", "acknowledged"].includes(c.status)

const urgencyRank: Record<Urgency, number> = { now: 0, today: 1, whenever: 2 }

export function groupInbox(cards: Card[]) {
  const open = cards.filter((c) => c.kind !== "dashboard" && c.status === "open")
  const byUrgencyThenTime = (a: Card, b: Card) => {
    const u = urgencyRank[a.urgency] - urgencyRank[b.urgency]
    if (u !== 0) return u
    return +new Date(b.updated_at) - +new Date(a.updated_at)
  }
  const fyi = open.filter((c) => c.kind === "fyi").sort(byUrgencyThenTime)
  const actionable = open.filter((c) => c.kind !== "fyi")
  const stale = actionable.filter((c) => isStale(c.created_at)).sort(byUrgencyThenTime)
  const fresh = actionable.filter((c) => !isStale(c.created_at))
  const today = fresh.filter((c) => c.urgency !== "whenever").sort(byUrgencyThenTime)
  const review = fresh.filter((c) => c.urgency === "whenever").sort(byUrgencyThenTime)
  const snoozed = cards.filter((c) => c.status === "snoozed").sort(byUrgencyThenTime)
  return { today, review, stale, fyi, snoozed, total: open.length }
}

export function needsAnswerCount(cards: Card[]) {
  return cards.filter((c) => c.kind !== "dashboard" && c.kind !== "fyi" && c.status === "open").length
}
