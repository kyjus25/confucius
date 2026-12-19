import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { param } from "../../../../http"
import { getCalendarEventFor } from "../../../../service"
defineRouteMeta({ openAPI: { summary: "Get one calendar event", tags: ["Calendar events"], security: [{ bearerAuth: [] }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/CalendarEvent" } } } }, "401": { description: "Unauthorized" }, "404": { description: "Not found" } } } })
export default defineHandler(async (event) => handle(async () => {
  return Response.json(getCalendarEventFor(requireAuth(event), param(event, "id")))
}))
