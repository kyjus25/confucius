import { defineHandler, defineRouteMeta } from "nitro"
import { handle, badRequest } from "../../../errors"
import { requireAuth } from "../../../auth"
import { uploadAttachment } from "../../../service"
defineRouteMeta({ openAPI: { summary: "Upload a standalone attachment (no card needed)", description: "Multipart field `file`. Card association is optional: use POST /api/cards/{id}/attachments to attach to a card, or this endpoint for a standalone file. Either way it shows in the Attachments view and downloads via GET /api/attachments/{id}.", tags: ["Attachments"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", properties: { file: { type: "string", format: "binary" }, card_id: { type: "string", description: "Optional card id to attach to instead" } } } } } }, responses: { "200": { description: "Attachment", content: { "application/json": { schema: { $ref: "#/components/schemas/Attachment" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  const form = await event.req.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) throw badRequest("Multipart field `file` required")
  const cardId = form?.get("card_id")
  const data = new Uint8Array(await file.arrayBuffer())
  return Response.json(uploadAttachment(p, typeof cardId === "string" && cardId ? cardId : null, { name: file.name, mime: file.type || "text/plain", data }))
}))
