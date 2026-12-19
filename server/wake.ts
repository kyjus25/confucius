// Wake pings: POST to configured wake targets when the owner acts.
// Confucius records intent; agents keep authorization (PRD 5.8/5.13).
// Delivery state lives on the response round: recorded -> pinging ->
// delivered/failed, acked when the agent polls/acks. No targets configured
// means durable poll only, delivery stays "recorded".
import { agentWake, listWakeTargets } from "./db"
import { getTicket, persistTicket } from "./store"
import type { Ticket } from "../src/lib/types"

export type WakeEvent = "decision" | "dismissed" | "chat" | "status_check"

/** One-off wake ping for the Settings test push. */
export async function sendTestWake(agentId: string, ticketId: string): Promise<"sent" | "failed" | "none"> {
  const own = agentWake(agentId)
  if (!own) return "none"
  try {
    const res = await fetch(own.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(own.secret ? { Authorization: `Bearer ${own.secret}`, "X-Confucius-Secret": own.secret } : {}),
      },
      body: JSON.stringify({ type: "confucius.test", ticket_id: ticketId, source_agent: agentId, at: new Date().toISOString() }),
      signal: AbortSignal.timeout(5000),
    })
    return res.ok ? "sent" : "failed"
  } catch {
    return "failed"
  }
}

export function scheduleWake(ticket: Ticket, event: WakeEvent): void {
  const own = agentWake(ticket.source_agent)
  const targets = [...(own ? [{ id: "agent", label: ticket.source_agent, url: own.url, secret: own.secret, created_at: "" }] : []), ...listWakeTargets()]
  if (targets.length === 0) return
  const decision = ticket.responses[ticket.responses.length - 1]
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
            ticket_id: ticket.id,
            decision_id: decision?.id,
            source_agent: ticket.source_agent,
            title: ticket.title,
            status: ticket.status,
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
    const fresh = getTicket(ticket.id)
    if (!fresh || !fresh.responses.some((r) => r.id === decision.id)) return
    persistTicket({
      ...fresh,
      responses: fresh.responses.map((r) =>
        r.id === decision.id && r.delivery !== "acked"
          ? { ...r, delivery: ok ? ("delivered" as const) : ("failed" as const), lastAttemptAt: new Date().toISOString() }
          : r,
      ),
    })
  })()
}
