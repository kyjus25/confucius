import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { query } from "../../../http"
import { listCalendarEventsFor } from "../../../service"
import { optDateField } from "../../../validate"
defineRouteMeta({ openAPI: { summary: "List calendar events (read-only across all agents)", description: "Calendar events are their own resource; card_id is required: every event belongs to a card (many events can share one card). This is not GET /api/events, which is the SSE live stream. All authenticated agents can read all calendar events; mutations stay restricted to the owning agent and owner. Filter by card_id and/or start range (from/to, ISO date or datetime). Soonest first.", tags: ["Calendar events"], security: [{ bearerAuth: [] }], parameters: [{ name: "card_id", in: "query", schema: { type: "string" } }, { name: "from", in: "query", schema: { type: "string" } }, { name: "to", in: "query", schema: { type: "string" } }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/CalendarEventList" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "404": { description: "Card not found" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); const q = query(event)
  const range = (name: string) => optDateField({ [name]: q.get(name) ?? undefined }, name) ?? undefined
  return Response.json(listCalendarEventsFor(p, {
    cardId: q.get("card_id") ?? q.get("cardId") ?? undefined,
    from: range("from"),
    to: range("to"),
  }))
}))
