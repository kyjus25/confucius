import { defineHandler, defineRouteMeta } from "nitro"
import { handle, badRequest, payloadTooLarge } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { param } from "../../../../http"
import { uploadAttachment } from "../../../../service"
import { ATTACHMENT_MAX_UPLOAD_BYTES } from "../../../../../src/lib/types"
defineRouteMeta({ openAPI: { summary: "Upload an attachment file (multipart, field: file, max 25 MB)", tags: ["Attachments"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", properties: { file: { type: "string", format: "binary" } } } } } }, responses: { "200": { description: "Attachment", content: { "application/json": { schema: { $ref: "#/components/schemas/Attachment" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "413": { description: "Attachment exceeds the 25 MB upload limit" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  const form = await event.req.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) throw badRequest("Multipart field `file` required")
  if (file.size > ATTACHMENT_MAX_UPLOAD_BYTES) throw payloadTooLarge("Attachment exceeds the 25 MB upload limit")
  const data = new Uint8Array(await file.arrayBuffer())
  return Response.json(uploadAttachment(p, param(event, "id"), { name: file.name, mime: file.type || "application/octet-stream", data }))
}))
