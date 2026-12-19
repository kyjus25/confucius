import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { query } from "../../../http"
import { listCalendarEventsFor } from "../../../service"
import { optDateField } from "../../../validate"
defineRouteMeta({ openAPI: { summary: "List calendar events (agents see only events on their own tickets/cards)", description: "Calendar events are their own resource, linked to a ticket or dashboard card by reference_id; many events can share one reference. This is not GET /api/events, which is the SSE live stream. Filter by reference_id and/or start range (from/to, ISO date or datetime). Soonest first.", tags: ["Calendar events"], security: [{ bearerAuth: [] }], parameters: [{ name: "reference_id", in: "query", schema: { type: "string" } }, { name: "from", in: "query", schema: { type: "string" } }, { name: "to", in: "query", schema: { type: "string" } }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/CalendarEventList" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "404": { description: "Reference not found" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); const q = query(event)
  const range = (name: string) => optDateField({ [name]: q.get(name) ?? undefined }, name) ?? undefined
  return Response.json(listCalendarEventsFor(p, {
    referenceId: q.get("reference_id") ?? q.get("referenceId") ?? undefined,
    from: range("from"),
    to: range("to"),
  }))
}))
