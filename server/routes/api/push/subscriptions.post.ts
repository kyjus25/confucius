import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody } from "../../../http"
import {
  countPushSubscriptions,
  recordVapidSubjectFromRequest,
  upsertPushSubscription,
  validatePushSubscription,
} from "../../../push"

defineRouteMeta({
  openAPI: {
    summary: "Register or update a Web Push subscription (owner only)",
    tags: ["Push"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": { description: "Subscription saved" },
      "400": { description: "Invalid subscription payload" },
      "401": { description: "Unauthorized" },
      "403": { description: "Forbidden" },
      "409": { description: "Too many subscribed devices" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    if (p.role !== "owner") throw forbidden("Owner only")
    const body = await jsonBody(event)
    const sub = validatePushSubscription(body.subscription)
    recordVapidSubjectFromRequest(event.req)
    upsertPushSubscription(sub, event.req.headers.get("user-agent") ?? "")
    return Response.json({ ok: true, subscriptionCount: countPushSubscriptions() })
  }),
)
