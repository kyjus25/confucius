import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody, param, query } from "../../../http"
import { updateOwnerProfile } from "../../../db"
import { forbidden } from "../../../errors"
defineRouteMeta({ openAPI: { summary: "Edit owner profile (first/last name)", tags: ["Auth"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/SetupRequest" } } } }, responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Me" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p=requireAuth(event); if(p.role!=="owner") throw forbidden("Owner only")
  const b=await jsonBody(event)
  return Response.json(updateOwnerProfile(String(b.firstName??""),String(b.lastName??"")))
}))
