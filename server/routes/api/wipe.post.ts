import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../errors"
import { requireAuth, clearSessionCookieHeader } from "../../auth"
import { wipeEverything } from "../../db"
defineRouteMeta({ openAPI: { summary: "Wipe everything back to onboarding (owner only, destructive)", description: "Deletes all users, agents, API keys, tickets, history, responses, chat, attachments and avatar files. The instance returns to first-run onboarding; every existing token stops working. Owner session or owner token only.", tags: ["System"], security: [{ bearerAuth: [] }], responses: { "200": { description: "Wiped; setupComplete is now false" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden (agents cannot wipe)" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); if (p.role !== "owner") throw forbidden("Owner only")
  wipeEverything()
  return Response.json({ ok: true, setupComplete: false }, { headers: { "Set-Cookie": clearSessionCookieHeader() } })
}))
