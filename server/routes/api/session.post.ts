import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../errors"
import { meForKey } from "../../db"
import { sessionCookieHeader } from "../../auth"
import { jsonBody } from "../../http"
defineRouteMeta({ openAPI: { summary: "Paste-a-key login, sets session cookie", tags: ["Auth"], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/SessionRequest" } } } }, responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Me" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const body = await jsonBody(event)
  const key = String(body.key ?? "").trim()
  const me = meForKey(key)
  if (!me) return Response.json({ error: "That key did not work." }, { status: 401 })
  return Response.json({ id: me.id, name: me.name, role: me.role }, { headers: { "Set-Cookie": sessionCookieHeader(key, event.req) } })
}))
