import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../errors"
import { requireAuth } from "../../../auth"
import { getPushConfig } from "../../../push"

defineRouteMeta({
  openAPI: {
    summary: "Get Web Push config (owner only)",
    tags: ["Push"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": { description: "VAPID public key and subscribed device count" },
      "401": { description: "Unauthorized" },
      "403": { description: "Forbidden" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    if (p.role !== "owner") throw forbidden("Owner only")
    return Response.json(getPushConfig())
  }),
)
