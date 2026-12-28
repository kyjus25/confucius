import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody } from "../../../http"
import { validateWebhookCreate } from "../../../validate"
import { createWebhook } from "../../../webhooks"

defineRouteMeta({
  openAPI: {
    summary: "Create a signed outbound webhook (owner only, secret shown once)",
    description:
      "Creates an owner-managed outbound webhook endpoint. Generates a cfs_ signing secret server-side and returns it ONCE in the response; it is stored in SQLite for HMAC-SHA256 signing and never returned again. URL must use https (http allowed only for exact loopback: localhost, 127.0.0.1, ::1 by default, or private/LAN hosts when CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1); public http and embedded credentials are always rejected.",
    tags: ["Webhooks"],
    security: [{ bearerAuth: [] }],
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["url", "events"],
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
              events: {
                type: "array",
                minItems: 1,
                maxItems: 20,
                items: { type: "string", maxLength: 64 },
                description: "Subscribed event names (e.g. confucius.decide, confucius.dismissed, confucius.chat).",
              },
              enabled: { type: "boolean", default: true },
            },
          },
        },
      },
    },
    responses: {
      "201": {
        description: "Created webhook with signing secret (shown once)",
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
                secret: { type: "string", description: "HMAC-SHA256 signing secret (cfs_...), shown once." },
              },
            },
          },
        },
      },
      "400": { description: "Validation error" },
      "401": { description: "Unauthorized" },
      "403": { description: "Forbidden (owner only)" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    if (p.role !== "owner") throw forbidden("Owner only")
    const input = validateWebhookCreate(await jsonBody(event))
    return Response.json(createWebhook(input), { status: 201, headers: { "Cache-Control": "no-store" } })
  }),
)
