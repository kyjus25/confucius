import { defineHandler, defineRouteMeta } from "nitro"
import { handle, forbidden } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { param } from "../../../../http"
import { deleteWebhook } from "../../../../webhooks"

defineRouteMeta({
  openAPI: {
    summary: "Delete a signed outbound webhook and its delivery log (owner only)",
    tags: ["Webhooks"],
    security: [{ bearerAuth: [] }],
    responses: {
      "204": { description: "Deleted" },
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
    deleteWebhook(param(event, "id"))
    return new Response(null, { status: 204 })
  }),
)
