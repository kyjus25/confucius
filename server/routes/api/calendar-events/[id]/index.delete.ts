import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { param } from "../../../../http"
import { deleteCalendarEventFor } from "../../../../service"
defineRouteMeta({ openAPI: { summary: "Delete a calendar event (owning agent or owner)", tags: ["Calendar events"], security: [{ bearerAuth: [] }], responses: { "204": { description: "Deleted" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" } } } })
export default defineHandler(async (event) => handle(async () => {
  deleteCalendarEventFor(requireAuth(event), param(event, "id"))
  return new Response(null, { status: 204 })
}))
