import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden, notFound } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { param } from "../../../../http"
import { isKnownAgent, listAgents } from "../../../../db"
import { pushCard } from "../../../../service"
import { validatePush } from "../../../../validate"
import { sendTestWake } from "../../../../wake"
defineRouteMeta({ openAPI: { summary: "Push a test card as an agent and ping its wake URL (owner only)", tags: ["Agents"], security: [{ bearerAuth: [] }], responses: { "200": { description: "OK" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Unknown agent" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  if (p.role !== "owner") throw forbidden("Only the owner can send a test push")
  const id = param(event, "id")
  if (!isKnownAgent(id)) throw notFound("Unknown agent")
  const name = listAgents().find((a) => a.id === id)?.name ?? id
  const card = pushCard(p, validatePush({
    source_agent: id,
    intent: "decide",
    title: `Test push for ${name}`,
    short_title: "Test push",
    summary: "Sent from Settings to verify this agent can push cards and receive wake pings. Answer it, then poll GET /api/decisions to confirm delivery.",
    urgency: "normal",
    tags: ["test"],
    dedupe_key: "test-push",
    change_note: "Test push from Settings",
    questions: [{
      id: "q1",
      prompt: "Did the test push arrive?",
      options: [
        { id: "yes", label: "Yes, it works", recommended: true },
        { id: "no", label: "No" },
      ],
    }],
    provenance: { basis: "Settings test push", infoAge: new Date().toISOString(), confidence: "high" },
  }))
  const wake = await sendTestWake(id, card.id)
  return Response.json({ cardId: card.id, wake })
}))
