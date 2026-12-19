import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../errors"
import { requireAuth } from "../../../auth"
import { createEnrollmentToken } from "../../../db"
defineRouteMeta({ openAPI: { summary: "Create single-use agent enrollment token (owner only)", description: "Returns a token shown once, valid 24 hours, redeemable exactly once at POST /api/agents/enroll. Hand it to the agent you want to sign up. It is not an API key and not a wake secret; it only authorizes that one enrollment, which returns the agent its own API key (and a generated wake secret when it enrolls with a wakeUrl).", tags: ["Agents"], security: [{ bearerAuth: [] }], responses: { "200": { description: "{token, expiresAt}" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); if (p.role !== "owner") throw forbidden("Owner only")
  return Response.json(createEnrollmentToken())
}))
