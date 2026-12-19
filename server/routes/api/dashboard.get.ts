import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../errors"
import { requireAuth } from "../../auth"
import { jsonBody, param, query } from "../../http"
import { listTicketsFor } from "../../service"
defineRouteMeta({ openAPI: { summary: "Dashboard cards (tickets with kind=dashboard)", tags: ["Tickets"], security: [{ bearerAuth: [] }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/TicketList" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  return Response.json(listTicketsFor(p, { kind: "dashboard" }))
}))
