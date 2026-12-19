import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody, param, query } from "../../../http"
import { addWakeTarget } from "../../../db"
import { forbidden, badRequest } from "../../../errors"
defineRouteMeta({ openAPI: { summary: "Add a wake target (owner)", tags: ["Wake"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/WakeTargetRequest" } } } }, responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/WakeTarget" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); if (p.role !== "owner") throw forbidden("Owner only")
  const b = await jsonBody(event); const url = String(b.url ?? "")
  try { new URL(url) } catch { throw badRequest("url must be a valid URL") }
  const t = addWakeTarget(String(b.label ?? ""), url, typeof b.secret === "string" ? b.secret : undefined)
  return Response.json({ id: t.id, label: t.label, url: t.url, hasSecret: !!t.secret, created_at: t.created_at })
}))
