import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody } from "../../../http"
import { createCalendarEvent } from "../../../service"
import { validateCalendarEventCreate } from "../../../validate"
defineRouteMeta({ openAPI: { summary: "Create a calendar event (card required, or inline card shorthand)", description: "Create calendar events ONLY for actual events: appointments, deadlines, installments, renewals, trips, and shows. Do NOT use calendar events for timestamps, milestones, or run progress (those belong in card updates, change_note, and card history). Body: {card_id, title, start_at, end_at?} or {title, start_at, card:{dedupe_key,title,summary,provenance}} to create a note card in the same call. card_id is REQUIRED (provenance); agents can only add events to their own cards (403 on another agent's card). start_at/end_at are ISO dates (that calendar day) or datetimes; end_at must not precede start_at. Aliases cardId/start/end are accepted on input. Many events can share one card. Not to be confused with GET /api/events (SSE live stream).", tags: ["Calendar events"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CalendarEventRequest" } } } }, responses: { "200": { description: "Calendar event", content: { "application/json": { schema: { $ref: "#/components/schemas/CalendarEvent" } } } }, "400": { description: "Validation error" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Card not found" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  return Response.json(createCalendarEvent(p, validateCalendarEventCreate(await jsonBody(event))))
}))
