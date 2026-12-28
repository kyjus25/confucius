import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param } from "../../../../http"
import { validateWebhookPatch } from "../../../../validate"
import { updateWebhook } from "../../../../webhooks"

defineRouteMeta({
  openAPI: {
    summary: "Update a signed outbound webhook (owner only)",
    description:
      "Updates label, url, events, or enabled on a webhook. Changing url keeps the existing signing secret (use POST /api/webhooks/{id}/rotate-secret to replace it). URL must use https (http allowed only for exact loopback by default, or private/LAN hosts when CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1; public http and embedded credentials are always rejected).",
    tags: ["Webhooks"],
    security: [{ bearerAuth: [] }],
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              label: { type: "string", maxLength: 80 },
              url: {
                type: "string",
                format: "uri",
                maxLength: 2048,
                description:
                  "Destination URL. Must use https (http allowed only for exact loopback by default, or private/LAN hosts when CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1; public http and embedded credentials are rejected).",
              },
              events: { type: "array", minItems: 1, maxItems: 20, items: { type: "string", maxLength: 64 } },
              enabled: { type: "boolean" },
            },
          },
        },
      },
    },
    responses: {
      "200": {
        description: "Updated webhook (secret omitted)",
        content: {
          "application/json": {
            schema: {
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
      "400": { description: "Validation error" },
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
    const patch = validateWebhookPatch(await jsonBody(event))
    return Response.json(updateWebhook(id, patch))
  }),
)
