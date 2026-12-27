import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { param } from "../../../../http"
import { listWebhookDeliveries, sweepDueWebhookDeliveries } from "../../../../webhooks"

defineRouteMeta({
  openAPI: {
    summary: "List recent webhook deliveries (owner only, latest 50)",
    description:
      "Returns up to 50 most recent delivery attempts for this webhook (newest first) and triggers a background sweep of any due retries for it.",
    tags: ["Webhooks"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": {
        description: "Latest 50 deliveries for this webhook",
        content: {
          "application/json": {
            schema: {
              type: "array",
              items: {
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
    const id = param(event, "id")
    const deliveries = listWebhookDeliveries(id)
    void sweepDueWebhookDeliveries({ webhookId: id })
    return Response.json(deliveries)
  }),
)
