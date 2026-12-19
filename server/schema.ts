// GET /api/schema payload: versioned ticket/component contract agents
// self-serve (PRD section 6). Keep in sync with src/lib/types.ts.
import { SCHEMA_VERSION } from "../src/lib/types"
import { BLOCK_TYPES } from "./validate"

export const schemaDocument = {
  schema_version: SCHEMA_VERSION,
  accepts: [SCHEMA_VERSION, SCHEMA_VERSION - 1],
  ticket: {
    required: ["dedupe_key", "title", "summary"],
    fields: {
      source_agent: "agent id (inferred from bearer key for agents)",
      kind: ["decision", "attention", "fyi", "dashboard"],
      title: "string, one line",
      short_title: "string, about 40 chars, board view",
      summary: "string, 1-3 sentences",
      recommendation: "string",
      waiting_on: "string",
      urgency: ["now", "today", "whenever"],
      tags: "string[]",
      dedupe_key: "stable per-agent key; re-push updates in place",
      change_note: "one-line what-changed, shown on update",
      links: [{ label: "string", href: "string", kind: "board|pr|issue|email|ticket|slack|doc|confucius" }],
      relates_to: "same shape as links",
      components: "Block[] (see blocks)",
      questions: [{ id: "string", prompt: "string", options: [{ id: "string", label: "string", detail: "string?", recommended: "boolean?", destructive: "boolean?", input: "{type:number|date|time|text,unit?,min?,max?,step?,default?}?" }] }],
      provenance: { basis: "string", infoAge: "ISO timestamp", confidence: "high|medium|low" },
      expires_at: "ISO timestamp?",
    },
    notes: [
      "UI always offers a Custom free-form answer per question; do not add your own free-text option.",
      "Answering moves a ticket to responded; the owning agent marks Done or appends follow-up questions.",
      "Done/Resolved/Dismissed tickets are frozen; push a new ticket and link via relates_to.",
      "Cross-agent input is a suggestion via chat; only the owning agent mutates a ticket.",
      "Delivery is durable poll: GET /api/decisions, ack via POST /api/decisions/:id/ack. Idempotency key is (ticket_id, decision_id).",
    ],
  },
  blocks: BLOCK_TYPES,
  statuses: ["open", "responded", "done", "dismissed", "snoozed", "resolved", "withdrawn", "acknowledged"],
  auth: "Bearer API key per agent (owner key for the human). Browser uses httpOnly session cookie.",
}
