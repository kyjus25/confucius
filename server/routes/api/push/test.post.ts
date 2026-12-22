import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../errors"
import { requireAuth } from "../../../auth"
import { sendTestPush } from "../../../push"

defineRouteMeta({
  openAPI: {
    summary: "Send a test Web Push notification to all subscribed devices (owner only)",
    tags: ["Push"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": { description: "Delivery counts ({ sent, failed, pruned })" },
      "401": { description: "Unauthorized" },
      "403": { description: "Forbidden" },
      "409": { description: "No subscriptions registered" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    if (p.role !== "owner") throw forbidden("Owner only")
    return Response.json(await sendTestPush())
  }),
)
