import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { param } from "../../../../http"
import { revokeAgentKey } from "../../../../db"

defineRouteMeta({
  openAPI: {
    summary: "Revoke an agent API key without deleting the agent or its cards (owner only)",
    description:
      "Immediately invalidates the agent's current API key so subsequent requests from that key receive 401. Unlike key rotation (POST /api/agents/{id}/key), no replacement key is issued; the agent enters a revoked state until the owner explicitly rotates/issues a new key. Existing cards, decisions, and history stay intact. Enrollment tokens are unaffected.",
    tags: ["Agents"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": { description: "Revoked", content: { "application/json": { schema: { $ref: "#/components/schemas/AgentRevokeResult" } } } },
      "401": { description: "Unauthorized" },
      "403": { description: "Forbidden" },
      "404": { description: "Unknown agent" },
      "409": { description: "Agent has no API key to revoke" },
    },
  },
})

export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  if (p.role !== "owner") throw forbidden("Only the owner can revoke agent keys")
  const id = param(event, "id")
  try {
    return Response.json(revokeAgentKey(id))
  } catch (e: any) {
    return Response.json({ error: e.message }, { status: e.status ?? 400 })
  }
}))
