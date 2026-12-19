import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param, query } from "../../../../http"
import { getTicketFor } from "../../../../service"
defineRouteMeta({ openAPI: { summary: "Get one ticket", tags: ["Tickets"], security: [{ bearerAuth: [] }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Ticket" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  return Response.json(getTicketFor(requireAuth(event), param(event, "id")))
}))
