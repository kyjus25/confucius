import * as React from "react"
import { toast } from "sonner"
import type { AgentId, Answer, Attachment, Card, ChatMessage, DeliveryStatus, HistoryEntry, Question, ResponseRound, Urgency } from "./types"
import { MOCK_CARDS } from "./mock-data"
import { agentName } from "./agents"
import { isStale } from "./format"

// In-memory mock store. Every action here maps 1:1 to a future API call
// (see PRD §8). Timers simulate wake pings and agent replies.

type Updater = (c: Card) => Card

interface Store {
  cards: Card[]
  get: (id: string) => Card | undefined
  /** Submit all answers for the current question round together. Moves the
   * card to Responded: it does NOT close; the agent marks Done. */
  respond: (id: string, answers: Answer[]) => void
  /** Agent-side: mark a Responded card Done (agent has everything it needs). */
  markDone: (id: string, detail?: string) => void
  /** Agent-side: append a new round of questions to a Responded card,
   * returning it to open with prior rounds preserved in history. */
  addQuestionRound: (id: string, questions: Question[], note?: string) => void
  /** Mock helper: simulate the agent coming back with follow-up questions. */
  simulateFollowUp: (id: string) => void
  dismiss: (id: string, reason: string) => void
  snooze: (id: string, until: string, label: string) => void
  unsnooze: (id: string) => void
  acknowledge: (id: string) => void
  statusCheck: (id: string) => void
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
        const decision = { ...c.decision, delivery, lastAttemptAt: nowIso() }
        const next = {
          ...c,
          decision,
          responses: c.responses.map((r) => (r.id === decision.id ? { ...r, delivery, lastAttemptAt: decision.lastAttemptAt } : r)),
        }
        return extra ? log(next, { who: "system", kind: "delivered", note: extra.note ?? "" }) : next
      }),
    [update],
  )

  const runDelivery = React.useCallback(
    (id: string, agent: AgentId) => {
      setTimeout(() => setDelivery(id, "pinging"), 500)
      setTimeout(() => setDelivery(id, "delivered"), 1600)
      setTimeout(() => {
        setDelivery(id, "acked", { note: "Agent fetched answers" })
      }, 3200)
    },
    [setDelivery],
  )

  const store: Store = React.useMemo(
    () => ({
      cards,
      get: (id) => cards.find((c) => c.id === id),

      respond: (id, answers) => {
        const c = cards.find((x) => x.id === id)
        if (!c || answers.length === 0) return
        const at = nowIso()
        const round = c.responses.length + 1
        const summary = answers.map((a) => (a.optionId === "custom" && a.value ? a.value : a.value ? `${a.optionLabel}: ${a.value}` : a.optionLabel)).join(" · ")
        const submission: ResponseRound = {
          id: `dec-${uid()}`,
          round,
          at,
          answers,
          // First answer mirrored for delivery badges / agents list compat.
          optionId: answers[0].optionId,
          optionLabel: answers[0].optionLabel,
          note: answers.length === 1 ? answers[0].value : summary,
          delivery: "recorded",
          attempts: 1,
        }
        update(id, (c) =>
          log(
            {
              ...c,
              status: "responded",
              updated_at: at,
              change_note: `Round ${round} answered`,
              decision: submission,
              responses: [...c.responses, submission],
            },
            { who: "justin", kind: "responded", note: `Round ${round}: ${summary}` },
          ),
        )
        toast.success(answers.length > 1 ? `Sent ${answers.length} answers` : "Answer sent")
        runDelivery(id, c.source_agent)
      },

      markDone: (id, detail) => {
        const c = cards.find((x) => x.id === id)
        if (!c || c.status !== "responded") return
        const at = nowIso()
        const text = detail ?? `${agentName(c.source_agent)} marked it Done.`
        update(id, (c) =>
          log(
            { ...c, status: "done", updated_at: at, change_note: undefined, resolution: { kind: "Done", at, detail: text } },
            { who: c.source_agent, kind: "done", note: text },
          ),
        )
        toast.success("Marked Done")
      },

      addQuestionRound: (id, questions, note) => {
        const c = cards.find((x) => x.id === id)
        if (!c || c.status !== "responded" || questions.length === 0) return
        const at = nowIso()
        const round = c.responses.length + 1
        const text = note ?? `${agentName(c.source_agent)}: ${questions.length} follow-up question${questions.length === 1 ? "" : "s"}`
        update(id, (c) =>
          log(
            { ...c, status: "open", questions, decision: undefined, updated_at: at, change_note: text },
            { who: c.source_agent, kind: "questions", note: text },
          ),
        )
        toast.info(text, { description: c.title })
      },

      simulateFollowUp: (id) => {
        const c = cards.find((x) => x.id === id)
        if (!c) return
        // Goes through addQuestionRound's guard via a fresh read of status.
        if (c.status !== "responded") return
        const at = nowIso()
        const round = c.responses.length + 1
        const questions: Question[] = [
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
        ]
        const text = `${agentName(c.source_agent)}: 2 follow-up questions`
        update(id, (c) =>
          log(
            { ...c, status: "open", questions, decision: undefined, updated_at: at, change_note: text },
            { who: c.source_agent, kind: "questions", note: text },
          ),
        )
        toast.info(text, { description: c.title })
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
        toast("Dismissed")
        runDelivery(id, c.source_agent)
      },

      snooze: (id, until, label) => {
        update(id, (c) => log({ ...c, status: "snoozed", snoozed_until: until }, { who: "justin", kind: "snoozed", note: `Snoozed ${label}` }))
        toast(`Snoozed ${label}`)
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
            { ...c, status: "acknowledged", resolution: { kind: "Acknowledged", at, detail: "Opened." } },
            { who: "justin", kind: "acknowledged", note: "FYI opened" },
          ),
        )
      },

      statusCheck: (id) => {
        const c = cards.find((x) => x.id === id)
        if (!c) return
        const isDash = c.kind === "dashboard"
        update(id, (c) => log(c, { who: "justin", kind: "status_check", note: isDash ? "Asked agent to recalculate" : "Asked agent to check status" }))
        toast.loading(isDash ? "Recalculating…" : "Checking…", { id: `sc-${id}` })
        setTimeout(() => {
          const at = nowIso()
          const note = isDash ? "Recalculated" : "Still needs you"
          update(id, (c) =>
            log(
              { ...c, updated_at: at, change_note: note, provenance: { ...c.provenance, infoAge: at } },
              { who: c.source_agent, kind: "updated", note },
            ),
          )
          toast.success(note, { id: `sc-${id}` })
        }, 2400)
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
              ? `Got ${attachments[0].name}.`
              : "Checked again. Nothing changed.",
          }
          update(id, (c) =>
            log(
              {
                ...c,
                chat: [...c.chat.filter((m) => m.id !== typing.id), reply],
                updated_at: nowIso(),
                change_note: "Updated",
              },
              { who: c.source_agent, kind: "updated", note: "Updated" },
            ),
          )
        }, 2600)
      },

      retryDelivery: (id) => {
        update(id, (c) =>
          c.decision
            ? {
                ...c,
                decision: { ...c.decision, attempts: c.decision.attempts + 1 },
                responses: c.responses.map((r) => (r.id === c.decision!.id ? { ...r, attempts: r.attempts + 1 } : r)),
              }
            : c,
        )
        const c = cards.find((x) => x.id === id)
        if (c) runDelivery(id, c.source_agent)
        toast("Retrying")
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
        toast.success("New card", { description: newCard.title })
      },

      simulateUpdateInPlace: (dedupeKey, changeNote, patch) => {
        const target = cards.find((c) => c.dedupe_key === dedupeKey)
        if (!target) {
          toast.error("No matching card")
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
        toast.info("Updated", { description: changeNote })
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
export const isClosed = (c: Card) => ["done", "dismissed", "resolved", "withdrawn", "acknowledged"].includes(c.status)
export const isResponded = (c: Card) => c.status === "responded"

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
  // Responded: answered. Own grouping, not counted in to-review.
  const responded = cards.filter((c) => c.kind !== "dashboard" && c.status === "responded").sort(byUrgencyThenTime)
  return { today, review, stale, fyi, snoozed, responded, total: open.length }
}

export function needsAnswerCount(cards: Card[]) {
  return cards.filter((c) => c.kind !== "dashboard" && c.kind !== "fyi" && c.status === "open").length
}
