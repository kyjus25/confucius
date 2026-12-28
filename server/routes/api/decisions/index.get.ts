import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody, param, query } from "../../../http"
import { pollDecisionsFor } from "../../../service"
defineRouteMeta({ openAPI: { summary: "List decisions across all cards (durable delivery; optional source_agent filter)", tags: ["Delivery"], security: [{ bearerAuth: [] }], parameters: [{ name: "since", in: "query", schema: { type: "string", format: "date-time" } }, { name: "source_agent", in: "query", schema: { type: "string" } }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/DecisionList" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const q = query(event)
  return Response.json(pollDecisionsFor(requireAuth(event), q.get("since") ?? undefined, q.get("source_agent") ?? undefined))
}))
