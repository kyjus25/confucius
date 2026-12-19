import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param, query } from "../../../../http"
import { uploadAttachment } from "../../../../service"
import { badRequest } from "../../../../errors"
defineRouteMeta({ openAPI: { summary: "Upload an attachment file (multipart, field: file)", tags: ["Attachments"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", properties: { file: { type: "string", format: "binary" } } } } } }, responses: { "200": { description: "Attachment", content: { "application/json": { schema: { $ref: "#/components/schemas/Attachment" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  const form = await event.req.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) throw badRequest("Multipart field `file` required")
  const data = new Uint8Array(await file.arrayBuffer())
  return Response.json(uploadAttachment(p, param(event, "id"), { name: file.name, mime: file.type || "text/plain", data }))
}))
