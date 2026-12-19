import { defineHandler, defineRouteMeta } from "nitro"
import { handle, badRequest } from "../../../errors"
import { requireAuth } from "../../../auth"
import { uploadAttachment } from "../../../service"
defineRouteMeta({ openAPI: { summary: "Upload a standalone attachment (no ticket needed)", description: "Multipart field `file`. Ticket association is optional: use POST /api/tickets/{id}/attachments to attach to a ticket, or this endpoint for a standalone file. Either way it shows in the Attachments view and downloads via GET /api/attachments/{id}.", tags: ["Attachments"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", properties: { file: { type: "string", format: "binary" }, ticket_id: { type: "string", description: "Optional ticket id to attach to instead" } } } } } }, responses: { "200": { description: "Attachment", content: { "application/json": { schema: { $ref: "#/components/schemas/Attachment" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  const form = await event.req.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) throw badRequest("Multipart field `file` required")
  const ticketId = form?.get("ticket_id")
  const data = new Uint8Array(await file.arrayBuffer())
  return Response.json(uploadAttachment(p, typeof ticketId === "string" && ticketId ? ticketId : null, { name: file.name, mime: file.type || "text/plain", data }))
}))
