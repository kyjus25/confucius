import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody, param, query } from "../../../http"
import { deleteWakeTarget } from "../../../db"
import { forbidden, notFound } from "../../../errors"
defineRouteMeta({ openAPI: { summary: "Delete a wake target (owner)", tags: ["Wake"], security: [{ bearerAuth: [] }], responses: { "204": { description: "Deleted" }, "401": { description: "Unauthorized" }, "404": { description: "Not found" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); if (p.role !== "owner") throw forbidden("Owner only")
  if (!deleteWakeTarget(param(event, "id"))) throw notFound("Wake target not found")
  return new Response(null, { status: 204 })
}))
