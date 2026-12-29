// Wake pings: POST to configured wake targets when the owner acts.
// Confucius records intent; agents keep authorization (PRD 5.8/5.13).
// Delivery state lives on the response round and tracks DECISION pings only
// (decide/dismissed): recorded -> delivered, or recorded -> retrying ->
// delivered/failed, then acked when the agent acks. Chat, status-check, poll
// and form pings are one-shot hints that never touch it. No targets
// configured means durable poll only, delivery stays "recorded".
//
// Retries follow the webhook schedule. The next attempt time is derived from
// the round's stored attempts + lastAttemptAt, so retries survive a restart.
import { agentWake, ensureMigrated, listWakeTargets } from "./db"
import { getCard, persistCard } from "./store"
import { WEBHOOK_MAX_ATTEMPTS, WEBHOOK_RETRY_DELAYS_MS } from "./webhooks"
import type { Card, ResponseRound } from "../src/lib/types"

export type WakeEvent = "decide" | "dismissed" | "chat" | "status_check" | "poll" | "form"

/** One-off wake ping for the Settings test push. */
export async function sendTestWake(agentId: string, cardId: string): Promise<"sent" | "failed" | "none"> {
  const own = agentWake(agentId)
  if (!own) return "none"
  try {
    const res = await fetch(own.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(own.secret ? { Authorization: `Bearer ${own.secret}`, "X-Confucius-Secret": own.secret } : {}),
      },
      body: JSON.stringify({ type: "confucius.test", card_id: cardId, ticket_id: cardId, source_agent: agentId, at: new Date().toISOString() }),
      signal: AbortSignal.timeout(5000),
    })
    return res.ok ? "sent" : "failed"
  } catch {
    return "failed"
  }
}

/** Injectable clock/fetch, mirroring WebhookRuntimeDeps. */
export interface WakeRuntimeDeps {
  fetch?: typeof globalThis.fetch
  now?: () => number
}

const g = globalThis as typeof globalThis & {
  __confuciusWakeInFlight?: Set<string>
  __confuciusWakeTimer?: ReturnType<typeof setTimeout>
}
/** Decision ids whose retry is currently being sent. */
const inFlight = (g.__confuciusWakeInFlight ??= new Set<string>())

type WakeDestination = { url: string; secret?: string }

function wakeDestinations(sourceAgent: string): WakeDestination[] {
  const own = agentWake(sourceAgent)
  return [...(own ? [own] : []), ...listWakeTargets()]
}

/** A dismissal is recorded as a round with a note and no answers. */
function decisionEvent(round: ResponseRound): WakeEvent {
  return round.answers.length === 0 && !round.optionId ? "dismissed" : "decide"
}

/** Ping every target once. True when at least one accepted it. */
async function pingTargets(
  targets: WakeDestination[],
  card: Card,
  event: WakeEvent,
  decisionId: string | undefined,
  blockId?: string,
  deps?: WakeRuntimeDeps,
): Promise<boolean> {
  const fetchFn = deps?.fetch ?? globalThis.fetch
  let ok = false
  for (const target of targets) {
    try {
      const res = await fetchFn(target.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(target.secret ? { Authorization: `Bearer ${target.secret}`, "X-Confucius-Secret": target.secret } : {}),
        },
        body: JSON.stringify({
          type: `confucius.${event}`,
          card_id: card.id,
          ticket_id: card.id,
          intent: card.intent,
          urgency: card.urgency,
          decision_id: decisionId,
          ...(blockId ? { block_id: blockId } : {}),
          source_agent: card.source_agent,
          title: card.title,
          status: card.status,
          at: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(5000),
      })
      if (res.ok) ok = true
    } catch {
      // best effort; poll delivery is the durable path
    }
  }
  return ok
}

function updateRound(cardId: string, decisionId: string, update: (r: ResponseRound) => ResponseRound): Card | null {
  const fresh = getCard(cardId)
  const round = fresh?.responses.find((r) => r.id === decisionId)
  if (!fresh || !round) return null
  const next = update(round)
  if (next === round) return fresh
  return persistCard({ ...fresh, responses: fresh.responses.map((r) => (r.id === decisionId ? next : r)) })
}

/** Send one decision ping and record its outcome on that round. */
async function deliverDecision(
  card: Card,
  round: ResponseRound,
  targets: WakeDestination[],
  deps?: WakeRuntimeDeps,
): Promise<void> {
  const ok = await pingTargets(targets, card, decisionEvent(round), round.id, undefined, deps)
  const at = new Date(deps?.now ? deps.now() : Date.now()).toISOString()
  updateRound(card.id, round.id, (r) => {
    if (r.delivery === "acked") return r
    if (ok) return { ...r, delivery: "delivered", lastAttemptAt: at }
    // A newer attempt (e.g. manual retry) owns the state, or one already landed.
    if (r.attempts !== round.attempts || r.delivery === "delivered") return r
    return { ...r, delivery: r.attempts >= WEBHOOK_MAX_ATTEMPTS ? "failed" : "retrying", lastAttemptAt: at }
  })
}

/** Ping about the card's latest decision and track its delivery. */
export function scheduleDecisionWake(card: Card): void {
  const round = card.responses[card.responses.length - 1]
  const targets = wakeDestinations(card.source_agent)
  if (!round || targets.length === 0) return
  void deliverDecision(card, round, targets)
    .catch((err) => console.error("[confucius] decision wake failed", err))
    .finally(() => scheduleNextWakeRetry())
}

/** One-shot ping for everything that is not a decision; never touches delivery. */
export function scheduleWake(
  card: Card,
  event: Exclude<WakeEvent, "decide" | "dismissed">,
  extra?: { block_id?: string },
): void {
  const targets = wakeDestinations(card.source_agent)
  if (targets.length === 0) return
  const decision = card.responses[card.responses.length - 1]
  void pingTargets(targets, card, event, decision?.id, extra?.block_id)
}

// --- Automatic retry of failed decision pings --------------------------------

interface PendingRetry {
  id: string
  cardId: string
  dueMs: number
}

/** Rounds awaiting a retry. Ones with nowhere to ping are left out, so the
 * timer does not spin on them after the owner removes every wake target. */
function pendingRetries(nowMs: number): PendingRetry[] {
  const rows = ensureMigrated()
    .prepare(
      `SELECT r.id, r.card_id, r.attempts, r.last_attempt_at, t.source_agent
         FROM card_responses r JOIN cards t ON t.id = r.card_id
        WHERE r.delivery = 'retrying'`,
    )
    .all() as { id: string; card_id: string; attempts: number; last_attempt_at: string | null; source_agent: string }[]
  return rows
    .filter((r) => !inFlight.has(r.id) && wakeDestinations(r.source_agent).length > 0)
    .map((r) => {
      const delay = WEBHOOK_RETRY_DELAYS_MS[r.attempts] ?? WEBHOOK_RETRY_DELAYS_MS[WEBHOOK_MAX_ATTEMPTS - 1]!
      const last = Date.parse(r.last_attempt_at ?? "")
      // Missing or future timestamps (imports, clock changes) count from now at most.
      return { id: r.id, cardId: r.card_id, dueMs: Number.isNaN(last) ? nowMs : Math.min(last, nowMs) + delay }
    })
}

export function clearWakeRetryTimer(): void {
  if (g.__confuciusWakeTimer) clearTimeout(g.__confuciusWakeTimer)
  g.__confuciusWakeTimer = undefined
}

/** Arm one timer for the earliest pending retry. Also the startup hook:
 * overdue retries fire immediately. */
export function scheduleNextWakeRetry(deps?: WakeRuntimeDeps): boolean {
  clearWakeRetryTimer()
  try {
    const nowMs = deps?.now ? deps.now() : Date.now()
    const pending = pendingRetries(nowMs)
    if (pending.length === 0) return false
    const timer = setTimeout(
      () => {
        g.__confuciusWakeTimer = undefined
        void sweepDueWakeRetries(deps).finally(() => scheduleNextWakeRetry(deps))
      },
      Math.max(0, Math.min(...pending.map((p) => p.dueMs)) - nowMs),
    )
    timer.unref?.()
    g.__confuciusWakeTimer = timer
    return true
  } catch (err) {
    console.error("[confucius] wake retry scheduling failed", err)
    return false
  }
}

/** Retry every failed decision ping that is due. */
export async function sweepDueWakeRetries(deps?: WakeRuntimeDeps): Promise<void> {
  try {
    const nowMs = deps?.now ? deps.now() : Date.now()
    const due = pendingRetries(nowMs).filter((p) => p.dueMs <= nowMs)
    await Promise.all(due.map((p) => retryDecision(p, nowMs, deps)))
  } catch (err) {
    console.error("[confucius] wake retry sweep failed", err)
  }
}

async function retryDecision({ id, cardId }: PendingRetry, nowMs: number, deps?: WakeRuntimeDeps): Promise<void> {
  inFlight.add(id)
  try {
    // Count the attempt before sending, so a crash mid-ping cannot loop.
    const card = updateRound(cardId, id, (r) => ({
      ...r,
      attempts: r.attempts + 1,
      lastAttemptAt: new Date(nowMs).toISOString(),
    }))
    const round = card?.responses.find((r) => r.id === id)
    if (card && round) await deliverDecision(card, round, wakeDestinations(card.source_agent), deps)
  } finally {
    inFlight.delete(id)
  }
}
