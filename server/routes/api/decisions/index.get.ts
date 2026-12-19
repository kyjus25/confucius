import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody, param, query } from "../../../http"
import { pollDecisionsFor } from "../../../service"
defineRouteMeta({ openAPI: { summary: "Poll decisions on own tickets (durable delivery)", tags: ["Delivery"], security: [{ bearerAuth: [] }], parameters: [{ name: "since", in: "query", schema: { type: "string", format: "date-time" } }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/DecisionList" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  return Response.json(pollDecisionsFor(requireAuth(event), query(event).get("since") ?? undefined))
}))
