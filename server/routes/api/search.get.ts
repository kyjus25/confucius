import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../errors"
import { requireAuth } from "../../auth"
import { query } from "../../http"
import { searchCardsFor } from "../../service"
import { validateSearchParams } from "../../validate"

defineRouteMeta({
  openAPI: {
    summary: "Search and filter cards (full-text + filters; agents see only their own)",
    description:
      "Full-text search across title, short_title, summary, tags, component block text, chat bodies, and history notes, combined with agent, intent, status, age, and created_at date range filters. Ranked with title matches first, then recency. Returns matching cards with matched_in field hints and plain-text snippets (<=160 chars, no HTML).",
    tags: ["Cards"],
    security: [{ bearerAuth: [] }],
    parameters: [
      { name: "q", in: "query", description: "Full-text search query (tokenized AND prefix match across card text)", schema: { type: "string", maxLength: 500 } },
      { name: "agent", in: "query", description: "Filter by source_agent id", schema: { type: "string" } },
      { name: "intent", in: "query", description: "Filter by card intent", schema: { type: "string", enum: ["decide", "act", "know", "track", "note"] } },
      { name: "status", in: "query", description: "Filter by status or comma-separated list of statuses (open, responded, done, dismissed, snoozed, resolved, withdrawn, acknowledged)", schema: { type: "string" } },
      { name: "age", in: "query", description: "Age bucket based on created_at (stale = open cards older than 7 days)", schema: { type: "string", enum: ["today", "week", "month", "stale", "any"], default: "any" } },
      { name: "from", in: "query", description: "Lower bound ISO date (YYYY-MM-DD) or datetime on created_at (inclusive)", schema: { type: "string" } },
      { name: "to", in: "query", description: "Upper bound ISO date (YYYY-MM-DD) or datetime on created_at (inclusive)", schema: { type: "string" } },
      { name: "limit", in: "query", description: "Maximum results to return (default 30, capped at 100)", schema: { type: "integer", minimum: 1, maximum: 100, default: 30 } },
    ],
    responses: {
      "200": {
        description: "Search results",
        content: { "application/json": { schema: { $ref: "#/components/schemas/SearchResponse" } } },
      },
      "400": { description: "Invalid query parameter" },
      "401": { description: "Unauthorized" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const p = requireAuth(event)
    const params = validateSearchParams(query(event))
    return Response.json(searchCardsFor(p, params))
  }),
)
