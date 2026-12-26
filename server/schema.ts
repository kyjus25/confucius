// GET /api/schema payload: versioned card/component contract agents
// self-serve (PRD section 6). Keep in sync with src/lib/types.ts.
import { SCHEMA_VERSION } from "../src/lib/types"
import { BLOCK_TYPES } from "./validate"

export const schemaDocument = {
  schema_version: SCHEMA_VERSION,
  accepts: [SCHEMA_VERSION, SCHEMA_VERSION - 1],
  card: {
    required: ["dedupe_key", "title", "summary"],
    fields: {
      source_agent: "agent id (inferred from the agent API key for agents)",
      intent: ["decide", "act", "know", "track", "note"],
      placement: "decide/act -> inbox; know -> FYI auto-dismiss on open; track -> dashboard life card; note -> provenance only (calendar/search/history, never dashboard or inbox)",
      title: "string, short one line (aim <=60 chars, guidance <=80); omit commit hashes, run IDs, and ISO dates unless the date is the point",
      short_title: "string, ~40 chars, board view",
      summary: "string, 1-2 short sentences of current state only (aim <=200 chars, hard cap 280 on create/patch; rewrite on update, never append history); put detail in brief accordion items",
      recommendation: "string, brief choice + reason (aim <=200 chars)",
      waiting_on: "string, short blocker phrase (aim <=80 chars)",
      urgency: ["urgent", "today", "normal"],
      tags: "string[]",
      dedupe_key: "stable per-agent key; re-push updates in place (one card = one decision/topic)",
      change_note: "one-line what-changed on update (aim <=120 chars)",
      links: [{ label: "string", href: "string", kind: "board|pr|issue|email|ticket|slack|doc|confucius" }],
      relates_to: "same shape as links",
      components: "Block[] (see blocks; prefer structured blocks over prose paragraphs, keep callout one line and accordion sections concise)",
      block_submissions: "BlockSubmission[] (read-only on card reads; owner submissions for poll/form blocks, keyed by block_id; survives component re-pushes)",
      questions: [{ id: "string", prompt: "string (aim <=140 chars)", options: [{ id: "string", label: "string (aim <=60 chars)", detail: "string? (aim <=140 chars)", recommended: "boolean?", destructive: "boolean?", input: "{type:number|date|time|text,unit?,min?,max?,step?,default?}?" }] }],
      provenance: { basis: "string", infoAge: "ISO timestamp", confidence: "high|medium|low" },
      expires_at: "ISO timestamp? (decision lapses)",
      deadline: "ISO date or datetime, nullable (must act by; calendar + chip; null clears)",
      event_at: "DEPRECATED alias, nullable: syncs one linked calendar event. Prefer POST /api/calendar-events (many events per card). Null deletes the aliased event",
      event_end: "DEPRECATED alias end for event_at, nullable (requires event_at, must not precede it)",
      events: "CalendarEvent[] linked to this card, soonest first, read-only in card payloads (see calendar_event below)",
      warnings: "string[] returned on POST/PATCH card responses (empty array when clean; advisory brevity warnings, never persisted and never blocks writes)",
    },
    notes: [
      "Best practices (see GET /api/guide): face of the card = decision/status + stats/badges only; one card = one decision/topic; update in place via dedupe_key/PATCH and rewrite summary to current state (never append history); prefer components (stat_row, metric, badge_row, key_points, comparison, steps, results, table, diff_summary) over prose; callout is one line (title <=60, body <=140); text aim <=280 chars; keep accordion sections concise (bullets/key_points, link out via link_list instead of pasting logs; advisory warning >2000 chars). POST/PATCH responses always include advisory warnings[] (never rejects beyond hard caps).",
      "Keep summary <= 280 chars (aim <=200, 1-2 sentences). Put root cause, fixes, verification, and evidence in brief accordion items: {type:'accordion', items:[{title (<=80 chars), body? (markdown subset, <=8000 ceiling, warns >2000), blocks? (Block[], no nested accordion)}]} (1-12 items).",
      "Expanded blocks (all composable inside accordion items): divider {label?}, badge_row {badges:[{label, tone?: ok|warn|bad|neutral|info}]}, before_after {before:{label?, body?, image?}, after:{...}}, metric {label, value, delta?, tone?, note?}, steps {items:[{title, detail?, status?: done|current|todo}]}, key_points {title?, items:[string]}, diff {title?, language?, lines:[{kind: add|remove|context, text}]}, gallery {title?, images:[{src, alt, caption?}]}, calendar {month?: YYYY-MM, title?, unit?, days:[{date: YYYY-MM-DD, value?, label?, tone?: ok|warn|bad|neutral|info, detail?, blocks?: ContentBlock[]}]} (<=62 unique days, no nested calendar/accordion; out-of-month days ignored in grid), map {label, address?, query?, lat?, lng?, href? (https; requires query, address, or lat+lng)}, countdown {label, target (ISO date/datetime), start? (< target), note?}. Quote blocks require body (<=1000), author (<=80), and source {label (<=80), href (https or /...), kind?}.",
      "Interactive blocks (also composable inside accordion items, require unique slug id ^[a-z0-9][a-z0-9_-]{0,63}$ across the card): poll {id, question (<=200), options:[{id, label (<=80), detail? (<=200)}] (2-8), allow_change? (default true)}; form {id, title? (<=120), fields:[{id, label (<=80), type: text|select|date, required?, options? (select only: 2-12 <=80), placeholder? (<=120), maxLength? (text only: 1..2000)}] (1-12)}.",
      "UI always offers a Custom free-form answer per question; do not add your own free-text option.",
      "Answering moves a card to responded; the owning agent marks Done or appends follow-up questions.",
      "Done/Resolved/Dismissed cards are frozen; push a new card and link via relates_to.",
      "Cross-agent input is a suggestion via chat; only the owning agent mutates a card.",
      "Delivery is durable poll: GET /api/decisions, ack via POST /api/decisions/:id/ack. Idempotency key is (card_id, decision_id).",
    ],
  },
  calendar_event: {
    description:
      "Own resource at /api/calendar-events (GET /api/events is the SSE live stream, not this). One row per happening, REQUIRES card_id (provenance on the card) or inline card shorthand; many events per card. Agents only see/mutate events on their own cards; the owner sees all.",
    endpoints: [
      "GET /api/calendar-events?card_id=&from=&to= (soonest first)",
      "POST /api/calendar-events {card_id, title, start_at, end_at?} or {title, start_at, card:{...}}",
      "GET /api/calendar-events/{id}",
      "PATCH /api/calendar-events/{id} {card_id?, title?, start_at?, end_at? (null clears)}",
      "DELETE /api/calendar-events/{id}",
    ],
    fields: {
      id: "string",
      card_id: "REQUIRED existing card id (aliases: cardId, reference_id, ticket_id); or inline card {dedupe_key,title,summary,provenance} to create a note card in the same call",
      title: "string, one line (the happening, e.g. the show, the installment)",
      start_at: "ISO date (that calendar day) or datetime (alias: start)",
      end_at: "ISO date or datetime, optional, must not precede start_at (alias: end)",
      created_at: "ISO timestamp",
      updated_at: "ISO timestamp",
    },
  },
  block_submissions: {
    description:
      "Server-stored owner submissions for interactive poll and form blocks, keyed by (card_id, block_id). Attached read-only as Card.block_submissions; agent re-pushes of components[] never wipe stored answers.",
    endpoints: [
      "POST /api/cards/{id}/blocks/{blockId}/submit {optionId} (poll) or {answers:{fieldId:value}} (form); owner-only, 409 on frozen card or allow_change=false poll re-vote; returns updated Card",
    ],
    wake_events: ["confucius.poll", "confucius.form"],
    shape: {
      block_id: "string (matches poll/form block id)",
      kind: ["poll", "form"],
      payload: "{optionId, optionLabel?} for poll; {answers: Record<string, string>} for form",
      updated_at: "ISO timestamp",
    },
  },
  agents: {
    scope: "own-cards",
    endpoints: [
      "GET /api/agents (owner gets directory stats, lastCardActivity, boolean wake flags, keyRevoked state, and explicit scope/capabilities; agents receive basic roster fields)",
      "POST /api/agents/{id}/key (owner only; rotate/issue replacement API key, shown once)",
      "POST /api/agents/{id}/revoke-key (owner only; immediately invalidate API key without deleting agent or cards; no new key issued until rotated)",
    ],
  },
  blocks: BLOCK_TYPES,
  statuses: ["open", "responded", "done", "dismissed", "snoozed", "resolved", "withdrawn", "acknowledged"],
  webhooks: {
    description:
      "Owner-managed signed outbound webhooks (agents receive 403). Distinct from per-agent wake pings. Signing secrets (cfs_...) are generated server-side, shown once at create/rotate, stored in SQLite for HMAC-SHA256 signing, and never returned in list/get/patch responses.",
    endpoints: [
      "GET /api/webhooks",
      "POST /api/webhooks {label?, url, events, enabled?} (returns secret once)",
      "PATCH /api/webhooks/{id} {label?, url?, events?, enabled?} (url change keeps secret)",
      "POST /api/webhooks/{id}/rotate-secret (returns new secret once; old invalid immediately)",
      "DELETE /api/webhooks/{id}",
      "GET /api/webhooks/{id}/deliveries (latest 50)",
      "POST /api/webhooks/{id}/test (sends confucius.test)",
    ],
    events: ["confucius.decide", "confucius.dismissed", "confucius.chat", "confucius.test"],
    headers: ["X-Confucius-Signature", "X-Confucius-Timestamp", "X-Confucius-Event", "X-Confucius-Delivery"],
    payload: ["id", "type", "created_at", "card_id", "source_agent", "intent", "urgency", "status", "title"],
    retry_schedule: "Up to 5 attempts at ~0s, +30s, +2m, +10m, +1h (5s timeout, 2xx = delivered, redirects not followed)",
  },
  search: {
    endpoint: "GET /api/search?q=&agent=&intent=&status=&age=&from=&to=&limit=",
    indexed_fields: ["title", "short_title", "summary", "tags", "components", "chat", "history"],
    filters: {
      q: "full-text tokenized AND prefix query (max 500 chars)",
      agent: "source_agent id",
      intent: ["decide", "act", "know", "track", "note"],
      status: "single status or comma-separated list from statuses",
      age: ["today", "week", "month", "stale", "any"],
      from: "ISO date (YYYY-MM-DD) or datetime lower bound on created_at (inclusive)",
      to: "ISO date (YYYY-MM-DD) or datetime upper bound on created_at (inclusive)",
      limit: "positive integer, default 30, capped at 100",
    },
    ranking: "title matches first, then recency (updated_at desc, created_at desc)",
    response: {
      results: [{ card: "Card", matched_in: ["title", "summary", "tags", "components", "chat", "history"], snippet: "plain text, <=160 chars, no HTML" }],
      total: "integer",
      limit: "integer",
    },
    visibility: "owner sees all cards (including frozen terminal cards); agents see only their own cards",
  },
  auth: "Authorization: Bearer <agent API key> (cfx_..., one scoped key per agent; owner key for the human). Browser uses httpOnly session cookie. Two other secrets also travel as Bearer tokens and are not API keys: the single-use enrollment token (only POST /api/agents/enroll) and the wake secret (cfw_..., Confucius to your wake URL on pings). Either one here, like a placeholder or invalid key, gets 401 Missing API key. See GET /api/guide.",
}
