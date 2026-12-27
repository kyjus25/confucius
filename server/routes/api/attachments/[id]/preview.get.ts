import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { param } from "../../../../http"
import { buildPreviewResponse, loadAuthorizedAttachment } from "../../../../attachments"

defineRouteMeta({
  openAPI: {
    summary: "Preview an attachment inline",
    description:
      "Serves attachment bytes inline with safe headers (Content-Disposition: inline, X-Content-Type-Options: nosniff, Content-Security-Policy: default-src 'none'; sandbox). Content-Type is restricted to an allowlist (image/png, image/jpeg, image/gif, image/webp, application/pdf, text/plain, text/csv) with magic-byte verification for images and PDFs; unlisted or mismatched files are served as application/octet-stream. Refuses files over 10 MB with 413. Text and CSV responses are capped at 64 KB and include X-Preview-Truncated, X-Preview-Total-Bytes, and X-Preview-Limit-Bytes headers. Auth and scoping match GET /api/attachments/{id}.",
    tags: ["Attachments"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": { description: "Inline preview bytes" },
      "401": { description: "Unauthorized" },
      "404": { description: "Not found" },
      "413": { description: "Attachment exceeds the 10 MB inline preview limit" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    const att = loadAuthorizedAttachment(p, param(event, "id"))
    return buildPreviewResponse(att)
  }),
)
