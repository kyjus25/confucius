import { defineHandler, defineRouteMeta } from "nitro"
import { forbidden, handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { parseBackupImportHttpRequest, runBackupImport } from "../../../../backup"

defineRouteMeta({
  openAPI: {
    summary: "Dry-run or restore a Confucius JSON or SQLite backup (owner only, destructive)",
    description:
      "Two-step safe restore (50 MB max, multipart `file` or raw JSON/SQLite body). Step 1: call with `?dry_run=1` (or `POST /api/backup/import/dry-run`) to validate envelope/version/schema compatibility and receive counts, conflicts, skipped attachments, warnings, and a payload-bound `confirm_token` (valid 10 minutes); writes nothing. Step 2: submit the exact same payload with `mode=replace` and `confirm_token` (query param, multipart field, or `X-Backup-Confirm-Token` header). Only `mode=replace` is supported in v1 (merge is out of scope). Before replacing data, Confucius writes an automatic rollback snapshot to `$DATA_DIR/backups/pre-import-<timestamp>.sqlite` (keeping the latest 3). JSON restores preserve IDs and the current owner API key so you are not locked out, rebuild the FTS5 search index, restore agents without keys (must re-enroll or rotate), and restore webhooks disabled with fresh secrets (must rotate and re-enable). SQLite restores validate the file, close and reopen the handle safely without restart, and run pending migrations.",
    tags: ["Backup"],
    security: [{ bearerAuth: [] }],
    parameters: [
      {
        name: "dry_run",
        in: "query",
        required: false,
        description: "Set to `1` or `true` to validate and preview without modifying data.",
        schema: { type: "string", enum: ["1", "true"] },
      },
      {
        name: "mode",
        in: "query",
        required: false,
        description: "Restore mode. Required on real import; only `replace` is supported in v1.",
        schema: { type: "string", enum: ["replace"] },
      },
      {
        name: "confirm_token",
        in: "query",
        required: false,
        description: "Payload-bound confirm token returned by dry-run (required on real import).",
        schema: { type: "string" },
      },
    ],
    requestBody: {
      required: true,
      content: {
        "multipart/form-data": {
          schema: {
            type: "object",
            required: ["file"],
            properties: {
              file: { type: "string", format: "binary" },
              dry_run: { type: "string" },
              mode: { type: "string", enum: ["replace"] },
              confirm_token: { type: "string" },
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
      "200": { description: "Dry-run plan (with confirm_token) or completed restore summary" },
      "400": { description: "Invalid backup, schema mismatch, missing/mismatched confirm token, or unsupported mode" },
      "401": { description: "Unauthorized" },
      "403": { description: "Forbidden (owner only)" },
      "409": { description: "Another backup import is already in progress" },
      "413": { description: "Backup exceeds 50 MB size limit" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    if (p.role !== "owner") throw forbidden("Owner only")
    const parsed = await parseBackupImportHttpRequest(event.req)
    return Response.json(runBackupImport(parsed))
  }),
)
