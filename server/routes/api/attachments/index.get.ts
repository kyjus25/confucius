import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { listAttachmentsFor } from "../../../service"
defineRouteMeta({ openAPI: { summary: "List attachments (standalone and ticket-linked)", description: "Newest first. ticket_id is null for standalone uploads. Agents see only their own uploads; the owner sees all.", tags: ["Attachments"], security: [{ bearerAuth: [] }], responses: { "200": { description: "Attachments" }, "401": { description: "Unauthorized" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  return Response.json(listAttachmentsFor(p))
}))
