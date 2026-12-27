import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { param } from "../../../../http"
import { buildDownloadResponse, loadAuthorizedAttachment } from "../../../../attachments"

defineRouteMeta({
  openAPI: {
    summary: "Download an attachment",
    description:
      "Serves the full attachment bytes with Content-Disposition: attachment and X-Content-Type-Options: nosniff. Agents can only download their own uploads or attachments on their own cards; the owner can download all.",
    tags: ["Attachments"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": { description: "File bytes" },
      "401": { description: "Unauthorized" },
      "404": { description: "Not found" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    const att = loadAuthorizedAttachment(p, param(event, "id"))
    return buildDownloadResponse(att)
  }),
)
