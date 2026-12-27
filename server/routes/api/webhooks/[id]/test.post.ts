import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { param } from "../../../../http"
import { sendTestWebhook } from "../../../../webhooks"

defineRouteMeta({
  openAPI: {
    summary: "Send a signed confucius.test webhook delivery (owner only)",
    description:
      "Immediately sends a signed confucius.test event to this webhook endpoint (single attempt, recorded in the delivery log) and returns the resulting delivery record.",
    tags: ["Webhooks"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": {
        description: "Test delivery record",
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["id", "webhook_id", "event_type", "payload", "status", "attempts", "created_at", "updated_at"],
              properties: {
                id: { type: "string" },
                webhook_id: { type: "string" },
                event_type: { type: "string" },
                card_id: { type: ["string", "null"] },
                payload: { type: "object", additionalProperties: true },
                status: { type: "string", enum: ["pending", "delivered", "failed"] },
                attempts: { type: "integer" },
                last_status_code: { type: ["integer", "null"] },
                last_error: { type: ["string", "null"] },
                next_retry_at: { type: ["string", "null"], format: "date-time" },
                created_at: { type: "string", format: "date-time" },
                updated_at: { type: "string", format: "date-time" },
              },
            },
          },
        },
      },
      "401": { description: "Unauthorized" },
      "403": { description: "Forbidden (owner only)" },
      "404": { description: "Webhook not found" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    if (p.role !== "owner") throw forbidden("Owner only")
    return Response.json(await sendTestWebhook(param(event, "id")))
  }),
)
