import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../errors"
import { requireAuth } from "../../auth"
import { listAgentsFor } from "../../service"
defineRouteMeta({
  openAPI: {
    summary: "List agents (owner gets directory stats, scopes, and key revocation state)",
    description:
      "Returns the registered agents. When authenticated as the owner, each entry includes directory data: per-agent card counts by status and intent (open, responded, snoozed, done, total, byStatus, byIntent), lastCardActivity, createdAt, boolean wake flags (hasWakeUrl, hasWakeSecret), key state (hasKey, keyRevoked, keyRevokedAt), and explicit scope/capabilities derived from authorization rules. Agent callers receive the basic agent list without directory stats or key state.",
    tags: ["Agents"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/AgentList" } } } },
      "400": { description: "Bad request" },
      "401": { description: "Unauthorized" },
      "403": { description: "Forbidden" },
      "404": { description: "Not found" },
      "409": { description: "Conflict" },
    },
  },
})
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  return Response.json(listAgentsFor(p))
}))
