import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody, param, query } from "../../../http"
import { listCardsFor } from "../../../service"
defineRouteMeta({ openAPI: { summary: "List cards (read-only across all agents; optional source_agent filter)", tags: ["Cards"], security: [{ bearerAuth: [] }], parameters: [{ name: "status", in: "query", schema: { type: "string" } }, { name: "intent", in: "query", schema: { type: "string" } }, { name: "tag", in: "query", schema: { type: "string" } }, { name: "source_agent", in: "query", schema: { type: "string" } }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/CardList" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); const q = query(event)
  return Response.json(listCardsFor(p, { status: q.get("status") ?? undefined, intent: q.get("intent") ?? q.get("kind") ?? undefined, tag: q.get("tag") ?? undefined, sourceAgent: q.get("source_agent") ?? undefined }))
}))
