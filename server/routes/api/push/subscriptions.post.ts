import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody } from "../../../http"
import {
  countPushSubscriptions,
  recordVapidSubjectFromRequest,
  upsertPushSubscription,
  validateOptionalReplacesEndpoint,
  validatePushSubscription,
} from "../../../push"

defineRouteMeta({
  openAPI: {
    summary: "Register or update a Web Push subscription (owner only)",
    description:
      "Saves a browser PushSubscription. Optional replacesEndpoint atomically removes a previous endpoint in the same transaction before enforcing the subscription cap (used during pushsubscriptionchange rotation).",
    tags: ["Push"],
    security: [{ bearerAuth: [] }],
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["subscription"],
            properties: {
              subscription: {
                type: "object",
                required: ["endpoint", "keys"],
                properties: {
                  endpoint: { type: "string" },
                  keys: {
                    type: "object",
                    required: ["p256dh", "auth"],
                    properties: {
                      p256dh: { type: "string" },
                      auth: { type: "string" },
                    },
                  },
                },
              },
              replacesEndpoint: {
                type: "string",
                description:
                  "Optional previous endpoint to delete atomically inside the same transaction before checking the subscription cap.",
              },
            },
          },
        },
      },
    },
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
    const replacesEndpoint = validateOptionalReplacesEndpoint(body.replacesEndpoint)
    recordVapidSubjectFromRequest(event.req)
    upsertPushSubscription(sub, event.req.headers.get("user-agent") ?? "", { replacesEndpoint })
    return Response.json({ ok: true, subscriptionCount: countPushSubscriptions() })
  }),
)
