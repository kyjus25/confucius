import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody } from "../../../http"
import { countPushSubscriptions, deletePushSubscription, validateEndpointForDelete } from "../../../push"

defineRouteMeta({
  openAPI: {
    summary: "Remove a Web Push subscription (owner only, idempotent)",
    tags: ["Push"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": { description: "Subscription removed" },
      "400": { description: "Missing endpoint" },
      "401": { description: "Unauthorized" },
      "403": { description: "Forbidden" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    if (p.role !== "owner") throw forbidden("Owner only")
    const body = await jsonBody(event)
    const endpoint = validateEndpointForDelete(body.endpoint)
    const deleted = deletePushSubscription(endpoint)
    return Response.json({ ok: true, deleted, subscriptionCount: countPushSubscriptions() })
  }),
)
