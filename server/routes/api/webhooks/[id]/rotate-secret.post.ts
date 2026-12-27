import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { param } from "../../../../http"
import { rotateWebhookSecret } from "../../../../webhooks"

defineRouteMeta({
  openAPI: {
    summary: "Rotate a webhook signing secret (owner only, shown once)",
    description:
      "Generates a new cfs_ signing secret and overwrites the previous secret immediately. Any subsequent delivery or retry is signed with the new secret; the old secret is invalid immediately.",
    tags: ["Webhooks"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": {
        description: "Webhook with new signing secret (shown once)",
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["id", "label", "url", "events", "enabled", "created_at", "secret"],
              properties: {
                id: { type: "string" },
                label: { type: "string" },
                url: { type: "string", format: "uri" },
                events: { type: "array", items: { type: "string" } },
                enabled: { type: "boolean" },
                created_at: { type: "string", format: "date-time" },
                secret: { type: "string", description: "New HMAC-SHA256 signing secret (cfs_...), shown once." },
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
    return Response.json(rotateWebhookSecret(param(event, "id")), { headers: { "Cache-Control": "no-store" } })
  }),
)
