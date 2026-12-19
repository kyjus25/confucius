import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody, param, query } from "../../../http"
import { rotateOwnerKey } from "../../../db"
import { forbidden } from "../../../errors"
import { sessionCookieHeader } from "../../../auth"
defineRouteMeta({ openAPI: { summary: "Regenerate owner API token (shown once, session updated)", tags: ["Auth"], security: [{ bearerAuth: [] }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/AgentKey" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p=requireAuth(event); if(p.role!=="owner") throw forbidden("Owner only")
  const token=rotateOwnerKey()
  return Response.json({agentId:"owner",token},{headers:{"Set-Cookie":sessionCookieHeader(token,event.req)}})
}))
