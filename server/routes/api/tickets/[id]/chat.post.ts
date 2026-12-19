import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param, query } from "../../../../http"
import { postChat } from "../../../../service"
defineRouteMeta({ openAPI: { summary: "Post ticket chat (owner, owning agent, or cross-agent suggestion)", tags: ["Tickets"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ChatRequest" } } } }, responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Ticket" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); const b = await jsonBody(event)
  return Response.json(postChat(p, param(event, "id"), String(b.body ?? ""), b.attachments))
}))
