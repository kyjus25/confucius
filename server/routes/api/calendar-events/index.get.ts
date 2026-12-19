import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { query } from "../../../http"
import { listCalendarEventsFor } from "../../../service"
import { optDateField } from "../../../validate"
defineRouteMeta({ openAPI: { summary: "List calendar events (agents see only their own linked and standalone events)", description: "Calendar events are their own resource; reference_id optionally links a ticket or dashboard card (many events can share one reference), standalone events have reference_id null. This is not GET /api/events, which is the SSE live stream. Filter by reference_id and/or start range (from/to, ISO date or datetime). Soonest first.", tags: ["Calendar events"], security: [{ bearerAuth: [] }], parameters: [{ name: "reference_id", in: "query", schema: { type: "string" } }, { name: "from", in: "query", schema: { type: "string" } }, { name: "to", in: "query", schema: { type: "string" } }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/CalendarEventList" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "404": { description: "Reference not found" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); const q = query(event)
  const range = (name: string) => optDateField({ [name]: q.get(name) ?? undefined }, name) ?? undefined
  return Response.json(listCalendarEventsFor(p, {
    referenceId: q.get("reference_id") ?? q.get("referenceId") ?? undefined,
    from: range("from"),
    to: range("to"),
  }))
}))
