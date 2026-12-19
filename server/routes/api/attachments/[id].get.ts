import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody, param, query } from "../../../http"
import { getAttachment, getTicket } from "../../../store"
import { notFound } from "../../../errors"
import { readFileSync, existsSync } from "node:fs"
defineRouteMeta({ openAPI: { summary: "Download an attachment", tags: ["Attachments"], security: [{ bearerAuth: [] }], responses: { "200": { description: "File bytes" }, "401": { description: "Unauthorized" }, "404": { description: "Not found" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  const att = getAttachment(param(event, "id"))
  if (!att || !att.storage_path || !existsSync(att.storage_path)) throw notFound("Attachment not found")
  const t = att.ticket_id ? getTicket(att.ticket_id) : null
  if (p.role === "agent" && t?.source_agent !== p.agentId && att.from !== p.agentId) throw notFound("Attachment not found")
  return new Response(readFileSync(att.storage_path), { headers: { "Content-Type": att.mime, "Content-Disposition": `attachment; filename="${att.name.replace(/"/g, "")}"` } })
}))
