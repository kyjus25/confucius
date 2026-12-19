import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody } from "../../../http"
import { createCalendarEvent } from "../../../service"
import { validateCalendarEventCreate } from "../../../validate"
defineRouteMeta({ openAPI: { summary: "Create a calendar event linked to a ticket/dashboard card", description: "Body: {reference_id, title, start_at, end_at?}. reference_id must be an existing ticket or dashboard card id (agents: only their own). start_at/end_at are ISO dates (that calendar day) or datetimes; end_at must not precede start_at. Aliases referenceId/start/end are accepted on input. Many events can share one reference. Not to be confused with GET /api/events (SSE live stream).", tags: ["Calendar events"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CalendarEventRequest" } } } }, responses: { "200": { description: "Calendar event", content: { "application/json": { schema: { $ref: "#/components/schemas/CalendarEvent" } } } }, "400": { description: "Validation error" }, "401": { description: "Unauthorized" }, "404": { description: "Reference not found" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  return Response.json(createCalendarEvent(p, validateCalendarEventCreate(await jsonBody(event))))
}))
