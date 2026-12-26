import { defineHandler, defineRouteMeta } from "nitro"
import { badRequest, forbidden, handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { query } from "../../../http"
import { backupFilename, exportJsonBackup, exportSqliteBackupStream } from "../../../backup"

defineRouteMeta({
  openAPI: {
    summary: "Export a Confucius backup as JSON or SQLite (owner only)",
    description:
      "Downloads a backup of this Confucius instance. Owner session or owner API token only. `format=json` (default) returns a versioned JSON envelope (`confucius-backup` v1) with cards, history, responses, block submissions, chat, calendar events, webhooks (metadata only), webhook deliveries, agents (without keys), and attachment bytes within size caps (5 MB per file, 25 MB total; skipped files are listed in `manifest.skipped`). JSON backups exclude all secrets (`api_keys`, `agents.wake_token`, `webhooks.secret`, `enrollment_tokens`, `wake_targets`, `push_subscriptions`, `vapid-keys.json`). `format=sqlite` returns a consistent SQLite snapshot created via `VACUUM INTO`; it DOES contain database secrets (API key hashes, wake secrets, webhook signing secrets, push subscriptions, enrollment token hashes) and must be stored safely. Attachment files, avatars, and `vapid-keys.json` live on disk outside SQLite.",
    tags: ["Backup"],
    security: [{ bearerAuth: [] }],
    parameters: [
      {
        name: "format",
        in: "query",
        required: false,
        description: "Backup format: `json` (default, secret-free) or `sqlite` (full DB snapshot, contains secrets).",
        schema: { type: "string", enum: ["json", "sqlite"], default: "json" },
      },
    ],
    responses: {
      "200": {
        description: "Backup file download (`confucius-backup-YYYY-MM-DD.json` or `.sqlite`)",
        content: {
          "application/json": { schema: { type: "object" } },
          "application/vnd.sqlite3": { schema: { type: "string", format: "binary" } },
        },
      },
      "400": { description: "Invalid format parameter" },
      "401": { description: "Unauthorized" },
      "403": { description: "Forbidden (owner only)" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    if (p.role !== "owner") throw forbidden("Owner only")
    const rawFormat = (query(event).get("format") ?? "json").trim().toLowerCase()
    if (rawFormat !== "json" && rawFormat !== "sqlite") {
      throw badRequest("format must be `json` or `sqlite`")
    }
    const filename = backupFilename(rawFormat)
    const commonHeaders = {
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    }
    if (rawFormat === "json") {
      const payload = exportJsonBackup()
      return new Response(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
          ...commonHeaders,
          "Content-Type": "application/json; charset=utf-8",
        },
      })
    }
    const { stream, byteLength } = exportSqliteBackupStream()
    return new Response(stream, {
      status: 200,
      headers: {
        ...commonHeaders,
        "Content-Type": "application/vnd.sqlite3",
        "Content-Length": String(byteLength),
      },
    })
  }),
)
