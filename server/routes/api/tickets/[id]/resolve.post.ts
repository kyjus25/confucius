import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param, query } from "../../../../http"
import { resolveTicket } from "../../../../service"
defineRouteMeta({ openAPI: { summary: "Resolve without owner (owning agent)", tags: ["Tickets"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/DetailRequest" } } } }, responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Ticket" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); const b = (await event.req.json().catch(() => ({}))) as { detail?: unknown }
  return Response.json(resolveTicket(p, param(event, "id"), typeof b?.detail === "string" ? b.detail : undefined))
}))
