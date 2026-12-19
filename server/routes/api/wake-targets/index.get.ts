import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody, param, query } from "../../../http"
import { listWakeTargets } from "../../../db"
import { forbidden } from "../../../errors"
defineRouteMeta({ openAPI: { summary: "List wake targets (owner, secrets masked)", tags: ["Wake"], security: [{ bearerAuth: [] }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/WakeTargetList" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); if (p.role !== "owner") throw forbidden("Owner only")
  return Response.json(listWakeTargets().map((t) => ({ id: t.id, label: t.label, url: t.url, hasSecret: !!t.secret, created_at: t.created_at })))
}))
