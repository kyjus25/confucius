import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param } from "../../../../http"
import { patchCalendarEvent } from "../../../../service"
import { validateCalendarEventPatch } from "../../../../validate"
defineRouteMeta({ openAPI: { summary: "Partial update of a calendar event (end_at: null clears)", description: "Any subset of {card_id, title, start_at, end_at}. Only the owning agent or owner can update an event; moving card_id requires the new card to exist and be owned by the caller (403 on another agent's card/event); card_id cannot be cleared. The merged range must satisfy end_at >= start_at.", tags: ["Calendar events"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CalendarEventPatch" } } } }, responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/CalendarEvent" } } } }, "400": { description: "Validation error" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  return Response.json(patchCalendarEvent(p, param(event, "id"), validateCalendarEventPatch(await jsonBody(event))))
}))
