import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param, query } from "../../../../http"
import { rotateAgentKey } from "../../../../db"
import { forbidden } from "../../../../errors"
defineRouteMeta({ openAPI: { summary: "Create or rotate an agent API key (owner only, shown once)", tags: ["Agents"], security: [{ bearerAuth: [] }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/AgentKey" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  if (p.role !== "owner") throw forbidden("Only the owner can rotate agent keys")
  const id = param(event, "id")
  try { return Response.json({ agentId: id, token: rotateAgentKey(id) }) } catch (e: any) { return Response.json({ error: e.message }, { status: e.status ?? 400 }) }
}))
