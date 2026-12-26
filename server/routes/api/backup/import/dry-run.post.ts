import { defineHandler, defineRouteMeta } from "nitro"
import { forbidden, handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { parseBackupImportHttpRequest, runBackupImport } from "../../../../backup"

defineRouteMeta({
  openAPI: {
    summary: "Dry-run a Confucius backup import without modifying data (owner only)",
    description:
      "Alias for `POST /api/backup/import?dry_run=1`. Validates a JSON or SQLite backup (up to 50 MB) and returns the import plan with table counts, conflicts, skipped attachments, warnings, and a payload-bound `confirm_token` valid for 10 minutes. Writes nothing.",
    tags: ["Backup"],
    security: [{ bearerAuth: [] }],
    requestBody: {
      required: true,
      content: {
        "multipart/form-data": {
          schema: {
            type: "object",
            required: ["file"],
            properties: {
              file: { type: "string", format: "binary" },
              mode: { type: "string", enum: ["replace"] },
            },
          },
        },
        "application/json": {
          schema: { type: "object", description: "Versioned `confucius-backup` JSON envelope" },
        },
        "application/vnd.sqlite3": {
          schema: { type: "string", format: "binary" },
        },
      },
    },
    responses: {
      "200": { description: "Dry-run plan and payload-bound confirm token" },
      "400": { description: "Invalid backup or unsupported version/schema" },
      "401": { description: "Unauthorized" },
      "403": { description: "Forbidden (owner only)" },
      "413": { description: "Backup exceeds 50 MB size limit" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    if (p.role !== "owner") throw forbidden("Owner only")
    const parsed = await parseBackupImportHttpRequest(event.req, { forceDryRun: true })
    return Response.json(runBackupImport(parsed))
  }),
)
