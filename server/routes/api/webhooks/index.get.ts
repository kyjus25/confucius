import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../errors"
import { requireAuth } from "../../../auth"
import { listWebhooks, sweepDueWebhookDeliveries } from "../../../webhooks"

defineRouteMeta({
  openAPI: {
    summary: "List signed outbound webhooks (owner only, secrets omitted)",
    description:
      "Returns all configured owner-managed outbound webhooks. Signing secrets are never returned after creation or rotation. Also sweeps any due pending retries.",
    tags: ["Webhooks"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": {
        description: "Webhook list (secrets never included)",
        content: {
          "application/json": {
            schema: {
              type: "array",
              items: {
                type: "object",
                required: ["id", "label", "url", "events", "enabled", "created_at"],
                properties: {
                  id: { type: "string" },
                  label: { type: "string" },
                  url: { type: "string", format: "uri" },
                  events: { type: "array", items: { type: "string" } },
                  enabled: { type: "boolean" },
                  created_at: { type: "string", format: "date-time" },
                },
              },
            },
          },
        },
      },
      "401": { description: "Unauthorized" },
      "403": { description: "Forbidden (owner only)" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    if (p.role !== "owner") throw forbidden("Owner only")
    void sweepDueWebhookDeliveries()
    return Response.json(listWebhooks())
  }),
)
