import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../errors"
import { principalFromRequest } from "../../auth"
import { getOwnerProfile } from "../../db"
defineRouteMeta({ openAPI: { summary: "Current principal from cookie or bearer key", tags: ["Auth"], security: [{ bearerAuth: [] }], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Me" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const me = principalFromRequest(event.req)
  if (!me) return Response.json({ error: "Missing API key" }, { status: 401 })
  return Response.json(me.role === "owner" ? getOwnerProfile() : { id: me.id, name: me.name, role: me.role })
}))
