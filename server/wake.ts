// Wake pings: POST to configured wake targets when the owner acts.
// Confucius records intent; agents keep authorization (PRD 5.8/5.13).
// Delivery state lives on the response round: recorded -> pinging ->
// delivered/failed, acked when the agent polls/acks. No targets configured
// means durable poll only, delivery stays "recorded".
import { agentWake, listWakeTargets } from "./db"
import { getCard, persistCard } from "./store"
import type { Card } from "../src/lib/types"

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

export function scheduleWake(card: Card, event: WakeEvent, extra?: { block_id?: string }): void {
  const own = agentWake(card.source_agent)
  const targets = [...(own ? [{ id: "agent", label: card.source_agent, url: own.url, secret: own.secret, created_at: "" }] : []), ...listWakeTargets()]
  if (targets.length === 0) return
  const decision = card.responses[card.responses.length - 1]
  void (async () => {
    let ok = false
    for (const target of targets) {
      try {
        const res = await fetch(target.url, {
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
            decision_id: decision?.id,
            ...(extra?.block_id ? { block_id: extra.block_id } : {}),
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
    if (!decision) return
    const fresh = getCard(card.id)
    if (!fresh || !fresh.responses.some((r) => r.id === decision.id)) return
    persistCard({
      ...fresh,
      responses: fresh.responses.map((r) =>
        r.id === decision.id && r.delivery !== "acked"
          ? { ...r, delivery: ok ? ("delivered" as const) : ("failed" as const), lastAttemptAt: new Date().toISOString() }
          : r,
      ),
    })
  })()
}
