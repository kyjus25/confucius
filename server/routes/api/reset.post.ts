import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../errors"
import { requireAuth } from "../../auth"
import { jsonBody, param, query } from "../../http"
import { forbidden } from "../../errors"
import { deleteAllTickets, listTickets } from "../../store"
import { seedDemoTickets } from "../../seed"
defineRouteMeta({ openAPI: { summary: "Reset demo data (owner, demo installs only)", tags: ["System"], security: [{ bearerAuth: [] }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/TicketList" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); if (p.role !== "owner") throw forbidden("Owner only")
  if (process.env.CONFUCIUS_SEED_DEMO !== "1" && process.env.CONFUCIUS_ALLOW_RESET !== "1") throw forbidden("Reset is only enabled on demo installs (CONFUCIUS_ALLOW_RESET=1)")
  deleteAllTickets(); seedDemoTickets()
  return Response.json(listTickets())
}))
