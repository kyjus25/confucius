import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../errors"
import { requireAuth } from "../../auth"
import { jsonBody, param, query } from "../../http"
import { listAgents } from "../../db"
defineRouteMeta({ openAPI: { summary: "List agents", tags: ["Agents"], security: [{ bearerAuth: [] }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/AgentList" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  requireAuth(event)
  return Response.json(listAgents())
}))
