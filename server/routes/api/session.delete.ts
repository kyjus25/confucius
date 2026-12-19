import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../errors"
import { clearSessionCookieHeader } from "../../auth"
defineRouteMeta({ openAPI: { summary: "Logout, clears session cookie", tags: ["Auth"], responses: { "204": { description: "Logged out" } } } })
export default defineHandler(async (event) => handle(async () => {
  return new Response(null, { status: 204, headers: { "Set-Cookie": clearSessionCookieHeader() } })
}))
