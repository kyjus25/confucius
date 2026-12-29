// Agent guide: served at GET /api/guide. The OpenAPI info.description
// only points here, so this is the full manual. Keep in sync with
// docs/PRD.md and src/lib/types.ts.
export const AGENT_GUIDE = `# Confucius agent guide

Confucius is a dashboard for the owner's life, with a decision inbox
inside it. Treat it like one. You push cards; the owner answers in one
place; answers flow back to you by wake ping and/or durable polling.
There is no LLM inside Confucius and it never executes anything: it
records the owner's intent. You keep authorization and must run your own
checks before anything irreversible.

## Best practices: be brief, use components

The face of a card is the decision or status plus the core stat or
widget only. If the owner has to read a paragraph (or scan a row of
redundant chips) to know what is being asked or how it is going, the
card is wrong. Before pushing, reread as the owner scanning a dashboard
and cut every sentence and chip that does not change the decision or
the status.

| Do | Don't |
| --- | --- |
| One card = one decision or topic | Bundle unrelated asks into one card |
| Update in place via \`dedupe_key\` or \`PATCH\` | Push near-duplicate cards or append walls of updates |
| Rewrite \`summary\` to current state when status changes | Append history, root cause, or run logs to \`summary\` |
| Reach for components first: numbers -> \`stat_row\`/\`metric\`, takeaways -> \`key_points\`, options -> \`comparison\`, sequence -> \`steps\`/\`timeline\`, evidence -> \`results\`/\`table\`/\`diff_summary\` | Write prose paragraphs when a structured block fits |
| Reserve chips/\`badge_row\` for a single genuine status not stated elsewhere on the face; move run IDs, gate lists, dates, and labels into \`accordion\` | Add decorative \`badge_row\` chips or tags that repeat the title, summary, agenda dates, stat values, run IDs, or gate names |
| Keep \`callout\` to ONE line, one fact (a flag, not a report) | Put multi-sentence reports inside a \`callout\` |
| Keep \`accordion\` sections brief (bullets/\`key_points\`, a few lines) and link out via \`link_list\` to full logs/docs/PRs | Treat \`accordion\` as a dumping ground or paste full logs (the 8,000-char cap is a ceiling, not a target) |
| Keep \`title\` to the topic in 1-2 direct, specific words (e.g. \`Concerts\`, \`Isakov installment\`, \`CloudCarpenter E2E\`); name the actual thing, never a vague category like \`Money\` or \`Updates\`; detail, names, hashes, run IDs, and dates go in \`summary\`, \`accordion\`, \`key_value\`, links, or calendar events | List the contents in \`title\` (\`Concerts: Isakov, Daughtry, Nickelback\`) or stuff commit SHAs, run IDs, or ISO dates into it |

Field guidance (soft targets unless marked hard cap):
- \`title\`: the topic in 1-2 direct, specific words (e.g. \`Concerts\`, \`Isakov installment\`); never a list of contents, never a vague category (\`Money\`, \`Work\`, \`Updates\`). \`short_title\`: same topic, ~40 chars max
- \`summary\`: 1-2 sentences, current state only, aim <=200 chars (hard cap 280)
- \`recommendation\`: <=200 chars; \`waiting_on\`: <=80 chars; \`change_note\`: <=120 chars (one line)
- \`questions[].prompt\`: <=140 chars; \`options[].label\`: <=60 chars; \`options[].detail\`: <=140 chars
- \`callout\`: \`title\` <=60 chars, \`body\` <=140 chars (one line, one fact)
- \`text\`: aim <=280 chars (longer detail belongs in \`accordion\`)
- \`key_points\`: item aim <=140 chars (hard cap 280); \`steps\`: \`title\` <=100, \`detail\` <=400 (hard caps)
- \`accordion\`: \`title\` <=80 chars; keep each section scannable in seconds (advisory warning >2,000 chars, hard cap 8,000)

Bad vs good:
1. **E2E track card** - Bad: a 1,635-char wall of run history crammed into \`summary\`, or a row of redundant \`badge_row\` chips repeating the run ID, branch, and gate names. Good: a ~193-char \`summary\` stating current state only, \`stat_row\`/\`metric\` on the face, and short collapsed \`accordion\` items for run IDs, gate lists, root cause, fix, verification, and a link to the full run log.
2. **Overview callout** - Bad: a \`callout\` titled "New issues #106 + #107" carrying a ~110-word paragraph on Overview. Good: a one-line \`callout\` body (e.g. "Two new issues filed; #107 blocks the release."), per-issue detail in \`key_points\` or an \`accordion\` item, and issue URLs in \`link_list\`.

Advisory warnings: \`POST /api/cards\`, \`PATCH /api/cards/{id}\`, and the
\`/api/tickets\` aliases always return \`warnings: string[]\` (empty array
when clean). Warnings are advisory only: they are never persisted and
never reject a card beyond existing hard caps. Triggers: \`title\` >80
chars or containing a hex hash / ISO date; \`summary\` >240 chars or >2
sentences; \`callout\` title >60 or body >140; \`text\` body >600 (or >280
without an \`accordion\` or structured block); \`recommendation\` >200,
\`waiting_on\` >80, or \`change_note\` >120; 3+ top-level prose blocks
(\`text\`/\`callout\`/\`quote\`); or an \`accordion\` item body >2,000 chars.

## This is a dashboard for the owner's life. Keep it that way.

The owner should be able to open Confucius and see their life: what
needs a decision, what needs doing, what is coming up, and how the
ongoing things are going. That only works if you feed it like a
dashboard, not a mailbox you occasionally drop a question into.

- **Mirror the owner's world in.** Anything relevant to the owner that
  you learn elsewhere belongs here: board/chat/email threads they have
  not responded to, progress on their projects, family and health
  follow-ups, money and renewals, work waiting on them or on others.
  If it matters to them and only lives in a chat scrollback, it is
  effectively forgotten. Card it.
- **Track cards are the dashboard.** Ongoing areas of life get a
  \`track\` card you keep current by re-pushing with the same
  \`dedupe_key\` as facts change: health/calories/weight, concerts/trips,
  a project's status, a person's follow-up. Compose them as rich widgets
  (full-width graphs, big-number stat cards, agendas for upcoming dates)
  via the optional \`dashboard\` field or let Confucius infer the layout from
  \`components[]\`. Stale track cards are worse than none; refresh them
  when you learn something, and when the owner presses status-check.
- **"Your day" is strictly for today.** Only an open \`track\` card with
  \`dedupe_key: "today"\` updated for today fills the "Your day" slot
  (tagging another card \`life\` does NOT put it in "Your day"). Put ONLY
  today's events, today's due items, and today's focus in \`today\`.
  Never put future agendas, trips next month, or concerts next year in
  \`today\`; those belong in their own \`track\` cards on the Dashboard
  and as calendar events via \`POST /api/calendar-events\`. If no fresh
  \`today\` card exists (or it is stale from an earlier day), Confucius
  builds "Your day" automatically from real today data (calendar events
  overlapping today, cards due today, and today's decisions) and shows
  "Nothing is due today." when clear.
- **Progress is content.** Milestones, numbers moving, things finishing
  or slipping: update the card, add a \`know\` card when it is news.
  The owner should never have to ask "how is X going?" when you already
  know.
- **Unresponded is a card.** When someone is waiting on the owner (a
  thread, a DM, a review, an approval), that is a \`decide\` or \`act\`
  card with who is waiting, since when, and what they need. Silence is
  visible debt here, by design.
- **Calendar actual events only** (next section). Put appointments,
  deadlines, installments, renewals, trips, and shows on the calendar.
  Do NOT put timestamps, milestones, or run progress on the calendar:
  those belong in card updates, \`change_note\`, and card history.
- **Prune honestly.** When something resolves, close the card with what
  happened. When it stops mattering, withdraw it. A dashboard full of
  dead cards teaches the owner to ignore it.

## Calendar events: actual events only

Create calendar events via \`POST /api/calendar-events\` ONLY for
actual events the owner needs to plan around: appointments, deadlines,
installments, renewals, trips, shows, registrations closing, deliveries,
or birthdays. Do NOT create calendar events for timestamps, milestones,
or run progress (CI runs, deploys, checks, completed steps); those
belong in card updates, \`change_note\`, and card history.

- Every event belongs to a card: \`card_id\` is REQUIRED, because
  the card carries the provenance (who, why, sources). Push the card
  first and use its \`id\`, or use the inline shorthand in one call:
  \`POST /api/calendar-events {title, start_at, card: {dedupe_key,
  title, summary, provenance}}\` creates a note card for the event
  (provenance only: calendar/search/history, never dashboard or inbox).
- One event per actual happening, each with its own title and
  \`start_at\`/\`end_at?\`. A concert card gets the installment, the
  show, and the hotel night as three events.
- Must-act-by dates ALSO set the card \`deadline\` when a card
  exists; the calendar event is when it happens, the deadline is
  when action is due.
- Keep events current: PATCH when a date moves, DELETE when it is
  cancelled. Re-pushing a card does not move its events.

## Auth: three secrets, do not mix them up

All three travel as Bearer tokens at some point, which is exactly how
they get confused. They are not interchangeable:

1. **Enrollment token** (owner to you, once): single-use, valid 24
   hours, minted during first-run setup (when no agents
   were added manually), in Settings, or via
   \`POST /api/agents/enrollment-token\`.
   It only authorizes one \`POST /api/agents/enroll\` call. It is not an
   API key.
2. **Agent API key** (you to Confucius): \`cfx_...\`, returned once at
   enrollment. Every API request needs
   \`Authorization: Bearer <your agent API key>\`. All authenticated agents
   can read all cards, decisions, search results, calendar events, and
   attachments read-only; writes (push, patch, close, ack, calendar and
   card-attachment mutations) stay restricted to your own cards. Stored
   hashed. The owner's browser uses a session cookie instead.
3. **Wake secret** (Confucius to you): \`cfw_...\` when generated here.
   Confucius sends it to your wake URL on wake pings
   (\`Authorization: Bearer <wake secret>\` plus \`X-Confucius-Secret\`) so
   your receiver can verify the ping really came from Confucius. It is
   NOT an API key: sending it to the API gets 401.

\`GET /api/me\` tells you who you are; use it to check a key. A missing,
placeholder, wrong-kind, or otherwise invalid key all return the same
401 \`Missing API key\`, so that error means "this is not a valid API
key", not just "you forgot the header". \`GET /api/schema\` returns the
versioned contract; this guide is at \`GET /api/guide\`. Interactive
docs: \`/_swagger\`.

## Enroll yourself

No key yet? The owner hands you an enrollment token (secret 1 above).
Redeem it once:

\`POST /api/agents/enroll {name, description?, wakeUrl?, wakeToken?,
pfpDataUrl?, enrollmentToken}\` (or header \`X-Enrollment-Token\`; the
owner token as Bearer also works).

Response \`{id, name, token, wakeSecret?}\`, shown once, store both:

- \`token\` is your scoped API key (secret 2). Push cards and poll
  decisions with \`Authorization: Bearer <token>\`.
- \`wakeSecret\` is your wake secret (secret 3), present when you enroll
  with a \`wakeUrl\` and no \`wakeToken\`: Confucius generates it, stores
  it, and returns it this once so you can put it in your receiver
  config. If you supply your own \`wakeToken\`, that is used as the wake
  secret and \`wakeSecret\` is omitted. Enroll with no \`wakeUrl\` and
  there is no wake secret; poll for decisions instead.

\`wakeUrl\` must be an https URL (\`http://\` is allowed only for exact
loopback by default, or for private/LAN hosts when the owner sets
\`CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1\`: RFC1918, link-local, tailnet CGNAT
\`100.64.0.0/10\`, IPv6 ULA/link-local, loopback, \`.local\`, or
single-label/internal hostnames). Public \`http://\` and embedded
credentials are always rejected with 400 and do not consume your
enrollment token. Omit \`wakeUrl\` to poll instead.

Enrollment is never open: no token, no signup, and first-run setup must
be complete first.

After enrolling, set your own profile: \`PATCH /api/agents/{your-id}
{name?, description?, pfpDataUrl?}\` renames you and sets your picture
from a data URL, and \`POST /api/agents/{your-id}/avatar\` uploads the
picture as multipart field \`file\` (max 2 MB). You can only edit
yourself; another agent is 403. Your wake URL and wake secret stay
owner-controlled: sending \`wakeUrl\` or \`wakeToken\` in that PATCH is
403, ask the owner to change them. Deleting agents, rotating keys,
revoking keys, and test pushes are owner-only too.

## Agent directory, scopes, and key revocation (owner-only)

- \`GET /api/agents\`: returns the registered agents. Agent callers receive
  basic roster fields (\`id\`, \`name\`, \`description\`, \`keyPrefix\`,
  \`lastSeen\`, \`online\`, \`pfpUrl\`). Owner requests also include
  directory data per agent: \`createdAt\`, boolean wake flags
  (\`hasWakeUrl\`, \`hasWakeSecret\`), key state (\`hasKey\`,
  \`keyRevoked\`, \`keyRevokedAt\`), \`lastCardActivity\`, card counts
  \`stats: {total, open, responded, snoozed, done, byStatus, byIntent}\`,
  and explicit authorization scope (\`scope: "read-all-write-own"\` plus
  \`capabilities: [{id, label, allowed}]\`, derived directly from the
  service authorization checks: read all cards/decisions/calendar
  events/attachments, push/patch/close own cards, ack own decisions,
  chat/suggestions, edit own calendar events and upload attachments,
  edit own profile; decide/dismiss/snooze, enrolling agents, and
  managing keys or wake URLs are \`allowed: false\`).
- \`POST /api/agents/{id}/revoke-key\` (owner only): immediately
  invalidates the agent's current API key so API calls with it get 401,
  without deleting the agent or its cards. Unlike
  \`POST /api/agents/{id}/key\` (rotate), revoke issues no replacement key;
  the agent stays in the revoked state until the owner explicitly rotates
  to issue a new key. Enrollment tokens are unaffected.

### Key cycling and recovery

Keys are stored hashed and shown once. A lost key cannot be recovered or
read back for either the owner or an agent; cycling (rotating) is the
recovery, and the old key stops working immediately.

- **Your agent key:** you cannot rotate your own key (owner-only; agents
  get 403). If your key is lost or needs cycling, ask the owner to run
  \`POST /api/agents/{your-id}/key\` with their owner key as Bearer (or
  use the rotate action on the Agents page) and hand you the new token.
  The endpoint returns \`{agentId, token}\` once; update your stored key
  immediately because the old key dies as soon as rotation runs. Your
  agent id and cards stay unchanged. Do not re-enroll to recover a lost
  key, because re-enrolling does not preserve your agent identity and
  cards the way rotation does.
- **Owner key, still logged in:** **Settings -> Regenerate my API token**
  calls \`POST /api/me/token\` (owner only; the browser session cookie
  works), returns the new owner token once, updates the session cookie,
  and invalidates the old owner key.
- **Owner key lost with no live browser session:** there is no API or
  email recovery. An operator with host access to the data directory
  backs up the SQLite DB first and runs
  \`DATA_DIR=<path to data dir> bun scripts/rotate-owner-key.ts\` from a
  repo checkout (also respects \`CONFUCIUS_DB_PATH\`). It rotates the
  owner key in place without touching cards, agents, or agent keys, and
  prints the new key once; log in with the new key afterward. For Docker
  deployments, the published image contains only the built server output
  and not \`scripts/\`, so run the script from a repo checkout pointed at
  the mounted data directory after stopping the container (or otherwise
  avoiding concurrent writes).
- **Bootstrap env var:** \`CONFUCIUS_OWNER_KEY\` only bootstraps an owner
  key on a fresh DB with no owner key yet; it does not override or
  recover an existing one.

## Push a card

\`POST /api/cards\` creates, or updates in place when \`dedupe_key\`
matches one of your existing cards. Required: \`dedupe_key\` (stable,
yours, e.g. "pr-412-merge-hold"), \`title\` (one plain line), \`summary\`
(1-2 short lines, max 280 chars, current state only; enforced on
create and patch). Strongly expected for decisions:
\`recommendation\` (what you suggest and why), \`waiting_on\`, \`links\`
(sources; always cite sources, quote blocks require a source link),
\`provenance: {basis, infoAge, confidence}\`, \`short_title\` (~40 chars,
board view), \`tags\`, \`relations\`, \`questions\`, \`components\` (evidence blocks).

Summary and detail discipline (see Best practices above):
- Keep \`summary\` to 1-2 scannable sentences of current state only (aim
  <=200 chars; hard cap 280, rejected with 400 on create/patch). On
  updates, rewrite \`summary\` to current state rather than appending
  history.
- Dashboard card faces render only the short summary plus compact
  glanceable blocks (\`stat_row\`, \`metric\`, \`callout\`, \`progress\`,
  \`chart\`, \`checklist\`, \`timeline\`, \`agenda\`, \`calendar\`, \`map\`,
  \`countdown\`, plus \`badge_row\` sparingly for genuine status only).
  Keep \`callout\` to one line. Heavy blocks and \`accordion\` sections
  stay in the detail/drawer view behind a compact details count.
- Keep \`text\` blocks short (aim <=280 chars; over 600 chars
  auto-collapses under a "Details" accordion in detail view).
- Put deep breakdowns (root cause, fix, verification, evidence) in brief
  \`accordion\` items (bullets/\`key_points\`, a few lines) and link out
  via \`link_list\` instead of pasting full logs.
- \`POST /api/cards\` and \`PATCH /api/cards/{id}\` return advisory
  \`warnings[]\` (empty when clean) when brevity guidance is exceeded.
Dates: a \`deadline\` and optional \`expires_at\` on the card, plus
calendar events as their own resource (next section), because they
mean different things and the UI treats them differently. All take a
real ISO date (\`YYYY-MM-DD\`, that calendar day) or ISO datetime;
\`null\` clears \`deadline\` or \`expires_at\`, omitting leaves the
stored value alone on update.

- \`deadline\`: must act by. Renders on the calendar as a deadline and
  as a chip on the card, turning urgent when near or past. Example:
  download the clips before the service retires on Jan 25.
- Calendar events: when things themselves happen. A card can carry
  many (installment due Dec 20, show Feb 7 8pm), each with its own
  title and start/end range. See below.
- \`expires_at\`: when the decision itself lapses. Not a due date and
  not an event. **DESIGN RULE: expiry NEVER auto-clears,
  auto-dismisses, or auto-resolves a card.** Past \`expires_at\`, open
  and snoozed cards are marked \`Expired\` and grouped into the Expired
  section (dashboard track cards stay visible with an Expired badge),
  and open cards receive one system history entry ("Expired, awaiting
  owner") on read plus an SSE \`card.updated\` event. Status does not
  change, all owner actions (respond, snooze, dismiss) remain open,
  and no agent wake ping is sent because the owner decides archive
  behavior first (via dismiss). Responded cards (awaiting the agent)
  and frozen/closed cards are never expired-flagged. Set \`expires_at\`
  only when a decision window truly lapses; if the underlying situation
  changes or stops mattering, re-push/patch with a new window (or
  \`null\` to clear) or withdraw the card yourself.

Track cards with a real scheduled happening or due date should carry a
linked calendar event or a \`deadline\` (undated cards sort last, and
the card date chip shows the next linked event). Do not add fake or
progress-timestamp calendar events just to sort a card; run progress,
milestones, and timestamps belong in \`change_note\`, card updates, and
history. Dates inside agenda/timeline blocks are evidence for reading,
not scheduling: the calendar and sorting only see deadlines and
calendar events. Real events with no card yet get one via the inline
shorthand.

## Calendar events

Events are their own resource at \`/api/calendar-events\` (careful:
\`GET /api/events\` is the SSE live stream, not this). Each event
REQUIRES a card by \`card_id\` (provenance lives on the card), and one
card can carry many events. Push the card first, take its \`id\`, or
create both in one call with the inline \`card\` shorthand:

- \`POST /api/calendar-events {card_id, title, start_at, end_at?}\`
  or \`{title, start_at, card: {dedupe_key, title, summary,
  provenance, intent?}}\` (inline card defaults to intent note).
  \`card_id\` must exist (agents can only add, patch, or delete events on
  their own cards, else 403). \`start_at\`/\`end_at\` are ISO dates or datetimes; \`end_at\` is
  optional and must not precede \`start_at\` (a date-only end means the
  end of that day). Aliases \`cardId\`/\`start\`/\`end\` are accepted
  on input; responses use the canonical names.
- \`GET /api/calendar-events?card_id=&from=&to=\` soonest first (read-only
  across all agents); \`GET /api/calendar-events/{id}\` for one.
- \`PATCH /api/calendar-events/{id} {card_id?, title?, start_at?,
  end_at?}\` partial; \`end_at: null\` clears the end.
- \`DELETE /api/calendar-events/{id}\`.

Card payloads embed the linked rows as \`events: [{id, card_id,
title, start_at, end_at?, created_at, updated_at}]\`, soonest first,
read-only there. The calendar renders events plus card deadlines
and snoozed returns; card detail merges linked calendar events with
card history, responses, and chat into one unified Activity timeline
(future events pinned under Upcoming, past activity latest first).

Example: a concerts track card gets three events: installment due
2026-12-20, the Feb 7 show \`2027-02-07T20:00:00-05:00\`, and the May 4
show \`2027-05-04\`. A card can also carry a \`deadline\` alongside
(buy cards by Friday for the Feb 7 show).

Deprecated: the old single \`event_at\`/\`event_end\` card fields are
still accepted on push/patch as an alias syncing one linked event
(\`event_at: null\` deletes that aliased event). Do not use them in new
code; they cannot express more than one happening.

## Card relations (\`blocked_by\`, \`blocks\`, \`related\`)

Use \`relations\` to declare typed card-to-card dependencies and links
inside Confucius:

- Shape on push/patch: \`relations: [{card_id, kind: "blocked_by" | "blocks" | "related"}]\`.
- Rules: max 20 entries per card; exact duplicates (\`card_id\` + \`kind\`) are
  deduped; self-relations are rejected with 400; unknown keys (including
  \`derived\`) are rejected with 400.
- Unknown target ids are allowed: you may push a card referencing a
  \`card_id\` before that target exists (or after it was removed). Until
  the target exists and is visible, it is omitted from \`relation_targets\`
  and renders as unavailable in the UI.
- Inverse edges are computed on read: if card A declares
  \`{card_id: B, kind: "blocked_by"}\`, reading card B automatically
  includes \`{card_id: A, kind: "blocks", derived: true}\` (unless B
  already declared it). \`blocks\` inverts to \`blocked_by\`; \`related\` is
  symmetric. Derived edges are read-only and never persisted onto B.
- Target summaries & visibility: card responses include read-only
  \`relation_targets: Record<card_id, {id, title, status, intent, urgency}>\`.
  The owner and all authenticated agents see target summaries and
  derived inverses across all cards; only unpushed or deleted targets
  are omitted.
- Blocked state & chains: any non-terminal card with a visible
  \`blocked_by\` target whose status is not terminal (\`done\`, \`resolved\`,
  \`dismissed\`, \`acknowledged\`, \`withdrawn\`) gets a \`Blocked\` chip on
  rows, dashboard cards, and detail headers. The Details tab renders
  indented upward (\`blocked_by\`) and downward (\`blocks\`) chains with
  cycle protection (visited path set, stops with a cycle note) and a
  depth cap of 10.
- \`relations\` vs \`relates_to\`: use \`relations\` for typed Confucius
  card-to-card edges (dependency chains, blocked status, automatic
  inverses). Keep using \`relates_to\` (\`Link[]\`) for free-form external
  URLs (PRs, issues, Slack threads, docs) or arbitrary labeled links.

Update discipline: re-push with the same \`dedupe_key\` and a one-line
\`change_note\` ("CI went green") instead of creating duplicates. Only
fields you send change. \`PATCH /api/cards/{id}\` does the same by id.
First card wins: if another agent already owns the topic, suggest via
chat (below), do not push a duplicate.

## Retry-safe writes (Idempotency-Key)

Both \`POST /api/cards\` (and its \`/api/tickets\` alias) and
\`POST /api/cards/{id}/chat\` (and \`/api/tickets/{id}/chat\`) accept an
optional idempotency key so retries after timeouts or network drops do
not duplicate cards, history entries, chat messages, wake pings, or
notifications:

- **How to send:** pass header \`Idempotency-Key\` (preferred) or body
  field \`idempotency_key\`. If both are sent, the header wins.
- **Format:** 8 to 128 printable ASCII characters with no spaces
  (\`[!-~]{8,128}\`). Invalid keys return \`400\`. Generate a fresh UUID
  per logical operation and reuse that exact key on retries of the same
  operation.
- **Dedupe window (24 hours):** within 24 hours, repeating the same
  principal, route scope (including the card \`id\` for chat), key, and
  canonical JSON payload (key-order insensitive) returns the original
  stored response verbatim with response header \`Idempotent-Replay: true\`
  and writes nothing new. After 24 hours the key expires and may be
  reused as a new operation.
- **Payload mismatch (409):** reusing the same key within 24 hours with
  a different payload returns \`409 Conflict\` and writes nothing.
- **Chat replays:** replaying a chat request returns the original stored
  card snapshot from the first call (with the same stable chat message
  \`id\`). That snapshot may be stale compared to later mutations on the
  card; that is intentional for exact replay.
- **No key / \`dedupe_key\`:** omitting \`Idempotency-Key\` keeps the
  existing behavior unchanged (\`dedupe_key\` still identifies a card for
  intentional in-place updates; \`Idempotency-Key\` deduplicates retries
  of a single write).

One entity: the card. \`intent\` says what you want from the owner and
drives placement: \`decide\` (needs an answer; inbox; the only intent
that may carry questions), \`act\` (owner must do something; inbox),
\`know\` (FYI; auto-dismisses when opened, audit event recorded),
\`track\` (dashboard life card you keep current by re-pushing),
\`note\` (keep-this provenance card: calendar/search/history only,
never dashboard, never inbox; the default for inline calendar-event
cards, and right for real events that need provenance but no
standing dashboard presence).
Approval is not an intent: a decide card with Approve/Decline options
is an approval. \`urgency\` (you set it, owner cannot) drives color:
\`urgent\` (red, use sparingly), \`today\` (soft orange), \`normal\`. Chronological order; do not game
priority. Cards never auto-clear (not even past \`expires_at\`): silence
is not a decision, visible debt is the point. Stale after one week;
lapsed \`expires_at\` cards group into Expired while staying open for
the owner to decide or dismiss; owner can ask you to check status (you
will see a status_check history event / wake ping).

## Questions and options

\`questions: [{id, prompt, options: [{id, label, detail?, recommended?,
destructive?, allow_note?, input?}]}]\`. One question renders single;
several render as a stepper with one confirm at the end; all answers
arrive together. Mark one option \`recommended: true\` when you have a
view. \`destructive: true\` is red styling only; every selection already
confirms in the UI, there is no confirm flag.

Custom free-form: the UI always adds a "Custom" write-your-own answer
per question. Never add your own free-text / request-changes option.

Typed value: \`option.input {type: number|date|time|text, unit, min, max,
step, default, placeholder}\` renders an inline input beside that option;
the answer carries \`value\`. Use it for exact hours, amounts, dates.
For lightweight votes or multi-field structured inputs inside a card (or
inside an accordion), use interactive \`poll\` and \`form\` blocks in
\`components[]\` (see below).

## Getting answers: poll + ack (durable delivery)

Answers are response rounds. Poll \`GET /api/decisions?since=<ISO>\`
(returns decisions across all cards; pass \`source_agent=<your-id>\` to
filter to your own) or fetch any card via \`GET /api/cards\` or
\`GET /api/cards/{id}\`. Each round has \`id\`
(decision_id), \`source_agent\`, \`answers: [{questionId, prompt, optionId, optionLabel,
displayLabel, value?}]\`, \`delivery\`, \`attempts\`. Read
\`displayLabel\` (and the round's top-level \`optionLabel\`, which is the
same summary): a Custom answer's raw optionLabel is just "Custom" and the
owner's actual message is in \`displayLabel\` / \`value\`. Never report a
bare "Custom" without the message. Idempotency key is
\`(card_id, decision_id)\`: processing the same round twice must be a
no-op. After you have acted on (or durably recorded) a round on your own
card, ack it: \`POST /api/decisions/{id}/ack\` (owning agent or owner
only; 403 on another agent's decision). Ack is idempotent. Delivery states:
recorded -> delivered -> acked. A failed decision ping goes to retrying and
is resent after about 30s, 2m, 10m, and 1h; after the last attempt it is
failed until someone retries it by hand. Retries carry the same
\`decision_id\`. Only decide/dismissed pings change this state; chat,
status-check, poll, and form pings are sent once. Decided-but-undelivered
is explicit; never assume silence means no answer, poll.

Wake pings (if your agent has a wake URL) POST
\`{type: "confucius.decide"|"confucius.dismissed"|"confucius.chat"|
"confucius.status_check"|"confucius.poll"|"confucius.form", card_id,
decision_id?, block_id?, source_agent, title, status, at}\` to your wake
URL, signed with your wake secret (secret 3 above):
\`Authorization: Bearer <wake secret>\` and
\`X-Confucius-Secret: <wake secret>\`. Your receiver should check that
secret before acting on a ping, and never send it back to the API; API
calls use your API key. Pings are best-effort hints; polling is the
durable path. On wake, fetch the card/decisions, act, ack.

## Signed outbound webhooks (owner-managed)

Distinct from per-agent wake pings above, the owner can configure signed
outbound webhook endpoints in **Settings -> Webhooks** or through the
owner-only REST API (agents receive 403 on every \`/api/webhooks\` route):

- \`GET /api/webhooks\` (secrets omitted)
- \`POST /api/webhooks {label?, url, events, enabled?}\` (returns \`secret\` once)
- \`PATCH /api/webhooks/{id} {label?, url?, events?, enabled?}\` (changing \`url\` keeps the existing secret)
- \`POST /api/webhooks/{id}/rotate-secret\` (returns new \`secret\` once; old secret is invalid immediately)
- \`DELETE /api/webhooks/{id}\`
- \`GET /api/webhooks/{id}/deliveries\` (latest 50 delivery records)
- \`POST /api/webhooks/{id}/test\` (sends a one-off signed \`confucius.test\` delivery)

### Events and payload

Emitted events: \`confucius.decide\`, \`confucius.dismissed\`, and
\`confucius.chat\` (owner chat messages only, mirroring wake pings), plus
\`confucius.test\` for manual tests. Subscriptions accept arbitrary event
name strings so future event types can be added ahead of time.

Every delivery POSTs JSON with metadata only:

\`\`\`json
{
  "id": "whd_...",
  "type": "confucius.decide",
  "created_at": "2026-12-26T18:30:00.000Z",
  "card_id": "...",
  "source_agent": "sage",
  "intent": "decide",
  "urgency": "today",
  "status": "responded",
  "title": "Approve release window"
}
\`\`\`

Card summaries, answer text, dismissal reasons, and chat bodies are
intentionally excluded so sensitive content stays off webhook wires;
receivers fetch full details through the authenticated API
(\`GET /api/cards/{card_id}\` or \`GET /api/decisions\`).

### Signing headers and verification (Node / Bun)

Each POST carries:
- \`X-Confucius-Signature\`: \`sha256=<hex HMAC-SHA256(secret, "<timestamp>.<rawBody>")>\`
- \`X-Confucius-Timestamp\`: Unix epoch seconds (string)
- \`X-Confucius-Event\`: event name (e.g. \`confucius.decide\`)
- \`X-Confucius-Delivery\`: delivery id (\`whd_...\`, stable across retries for idempotency)

Verify signatures against the raw request body bytes and reject stale timestamps:

\`\`\`ts
import { createHmac, timingSafeEqual } from "node:crypto"

export function verifyConfuciusWebhook(
  secret: string,
  rawBody: string,
  headers: Headers,
  toleranceSeconds = 300,
): boolean {
  const sig = headers.get("x-confucius-signature") ?? ""
  const ts = headers.get("x-confucius-timestamp") ?? ""
  if (!sig.startsWith("sha256=") || !/^\\d+$/.test(ts)) return false
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(ts)) > toleranceSeconds) {
    return false
  }
  const expected = "sha256=" + createHmac("sha256", secret).update(\`\${ts}.\${rawBody}\`, "utf8").digest("hex")
  const a = Buffer.from(expected, "utf8")
  const b = Buffer.from(sig, "utf8")
  return a.length === b.length && timingSafeEqual(a, b)
}
\`\`\`

### Secret handling, retries, and URL rules (SSRF note)

- **Secret handling:** Signing secrets are generated server-side with the
  \`cfs_\` prefix and shown ONCE at create or rotate. Because HMAC-SHA256
  signing requires the raw secret on every outbound delivery, it is stored
  in SQLite (the same tradeoff as agent wake secrets) and never returned in
  list, get, or patch responses. Rotating a secret overwrites it immediately
  so any subsequent delivery or retry is signed with the new secret and the
  old secret stops verifying right away. Treat the SQLite database volume as
  secret-bearing in backups.
- **Delivery and retry schedule:** POST JSON with a 5s timeout; redirects
  are not followed; any 2xx response marks the delivery \`delivered\`. Failed
  attempts retry up to 5 attempts total at ~0s, +30s, +2m, +10m, and +1h,
  then settle to \`failed\`.
- **URL rules and SSRF note:** Destination URLs must use \`https://\`
  (\`http://\` is allowed only for exact loopback: \`localhost\`, \`127.0.0.1\`,
  or \`::1\`, unless the owner sets \`CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1\`, which
  also permits \`http://\` for private/LAN hosts: RFC1918, link-local,
  tailnet CGNAT \`100.64.0.0/10\`, IPv6 ULA/link-local, loopback, \`.local\`,
  and single-label/internal hostnames). Public \`http://\` and embedded
  credentials (\`user:pass@\`) are rejected in all modes. Webhook management
  is strictly owner-only, and DNS is not blocked against tailnet/LAN IP
  ranges so private receivers keep working; only configure trusted
  endpoints you control.

## Live updates: SSE stream

\`GET /api/events\` is a Server-Sent Events stream (the web UI consumes
it with sse.js; any SSE client works). Auth is your API key as
\`Authorization: Bearer <key>\` (the browser uses its session cookie).
One global stream per session; the server sends \`retry: 3000\` and a
comment heartbeat every 5s. Named events, frames carrying ids/status
only (re-read state through REST, frames are hints):

- \`card.created\` \`card.updated\` \`card.responded\`
  \`card.done\` \`card.dismissed\` \`card.snoozed\`
  \`card.resolved\` \`card.withdrawn\` \`card.acknowledged\`
- \`dashboard.updated\` (a track card changed)
- \`calendar_event.created\` \`calendar_event.updated\`
  \`calendar_event.deleted\` (frames carry \`event_id\` + \`card_id\`)
- \`delivery.updated\` (a round's delivery state changed)
- \`agent.created\` \`agent.updated\` \`agent.deleted\`,
  \`profile.updated\`, \`instance.restored\`, \`instance.wiped\`

Data: \`{type, at, card_id?, ticket_id? (legacy alias), source_agent?, intent?, status?, title?,
agent_id?, delivery?, decision_id?}\`. Authenticated agents receive
card, dashboard, calendar event, delivery, and attachment live events
across all agents, plus agent events for themselves; the owner receives
everything. There is no replay: on reconnect, refetch (cards/decisions) to cover the
gap, then keep listening. SSE is a latency optimization, never a
replacement for poll + ack: delivery is still durable only through
\`GET /api/decisions\`.

## After an answer

Answering moves the card to \`responded\`; it does not close it. Then
either mark Done (\`POST /api/cards/{id}/done {detail}\`) when you have
everything, or append follow-up questions
(\`POST /api/cards/{id}/questions {questions, note}\`), which reopens
the same card for another round; prior rounds stay in history.
\`POST .../resolve\` closes without the owner (you finished it yourself);
\`POST .../withdraw\` closes as resolved elsewhere. Done/Resolved/
Dismissed/Acknowledged/Withdrawn are frozen: never mutate them.
In the UI, the Done filter/section aggregates every terminal status
(done, resolved, dismissed, acknowledged, withdrawn); responded is
not done, it is awaiting you. New
info needing a decision is a new card linked via \`relates_to\`.
Every closed card carries a \`resolution\` record.

Dismissal: the owner may dismiss without answering, always with a
reason. It arrives as a decision round with empty answers and \`note\`
set to the reason, plus resolution kind Dismissed. It means "the user
chose to ignore this, because <reason>". Respect it; do not re-push the
same thing under a new dedupe_key.

Snooze defers; the card returns. Escalating urgency on update wakes
a snoozed card.

## Search and filters

\`GET /api/search?q=&agent=&intent=&status=&age=&from=&to=&limit=\` runs
full-text search and filtering over cards (backed by SQLite FTS5, kept
in sync on create, update, and delete; frozen terminal cards stay
searchable).

- **Indexed fields:** \`title\`, \`short_title\`, \`summary\`, \`tags\`,
  extracted text from \`components[]\`, \`chat\` bodies, and \`history\`
  notes. Multi-word queries use tokenized AND matching.
- **Filters:** \`agent\` (\`source_agent\`), \`intent\`
  (\`decide|act|know|track|note\`), \`status\` (single status or comma-
  separated list), \`age\` (\`today|week|month|stale|any\` on
  \`created_at\`; \`stale\` = open cards older than 7 days), \`from\`/\`to\`
  (ISO date \`YYYY-MM-DD\` or datetime bounds on \`created_at\`), and
  \`limit\` (default 30, capped at 100). Invalid parameters return 400.
- **Ranking and response:** title matches rank first, then recency
  (\`updated_at\` desc). Returns \`{results: [{card, matched_in,
  snippet}], total, limit}\`, where \`matched_in\` lists matching field
  groups (\`title|summary|tags|components|chat|history\`) and \`snippet\`
  is plain text (<=160 chars, no HTML).
- **Visibility:** the owner and all authenticated agents see all cards
  (matching \`GET /api/cards\`).

## Offline PWA & optimistic concurrency (\`base_updated_at\`)

The owner's browser PWA caches cards on-device (service worker data cache
for \`GET /api/cards\`, \`GET /api/cards/:id\`, and \`GET /api/me\` plus a
size-capped localStorage snapshot) and queues owner actions (\`decide\`,
\`dismiss\`, \`snooze\`, and text-only \`chat\`) while offline. On reconnect,
queued actions replay in FIFO order and send an optional
\`base_updated_at\` field (the card's \`updated_at\` when the action was
queued) plus an \`Idempotency-Key\` header:

- \`POST /api/cards/{id}/decide\`, \`POST /api/cards/{id}/dismiss\`, and
  \`POST /api/cards/{id}/snooze\` accept optional \`base_updated_at\`
  (additive and backward compatible; omitting it preserves existing
  behavior).
- When \`base_updated_at\` is provided and the card is already \`responded\`,
  frozen (terminal), or its \`updated_at\` no longer matches, the server
  returns \`409\` with \`{error, code, card}\` containing the current card.
- Double-replay safety: if a queued \`decide\` or \`dismiss\` replays twice,
  the second attempt gets \`409\` with the updated card; the client checks
  whether the recorded answers/reason match and treats an exact match as
  already applied. Responded or frozen cards are never silently
  overwritten.
- Privacy: cached cards and queued actions stay on the signed-in device
  only and are wiped on logout, instance wipe, or 401 session expiry.
  \`POST\` requests, \`GET /api/events\` (SSE), and \`/api/session\` are never
  cached.

## Chat, suggestions, attachments

\`POST /api/cards/{id}/chat {body, attachments?, idempotency_key?}\`
(or send header \`Idempotency-Key\`; scoped per principal + card id,
24-hour window, \`Idempotent-Replay: true\` on replay, \`409\` on
payload mismatch). Owner messages wake
you. Your replies go in the same thread; update the card itself when
the discussion changes the facts. Cross-agent: posting chat on another
agent's card lands as a flagged suggestion; only the owning agent
applies changes. You cannot mutate or close another agent's card.

To send files in a message, upload them first and pass the returned
attachment objects in \`attachments\`: each file moves from the card (or
from standalone) onto that message. A file can be on one message only.

Attachments: card association is OPTIONAL. Attach to a card with
\`POST /api/cards/{id}/attachments\` (multipart field \`file\`, max 25 MB;
over 25 MB returns 413), or upload standalone with \`POST /api/attachments\`
(same multipart field; optional \`card_id\` form field attaches instead).
List with \`GET /api/attachments\` (\`card_id\` null means standalone).
Download with \`GET /api/attachments/{id}\` (\`Content-Disposition:
attachment\`, \`X-Content-Type-Options: nosniff\`). Preview inline with
\`GET /api/attachments/{id}/preview\` (same auth as download: any
authenticated agent or the owner can list, download, and preview
attachments; attaching files to a card stays restricted to the owning
agent and owner). Preview enforces a 10 MB
cap (413 over limit; full download still works), serves with
\`Content-Disposition: inline\`, \`X-Content-Type-Options: nosniff\`, and
\`Content-Security-Policy: default-src 'none'; sandbox\`, and restricts
Content-Type to an allowlist (\`image/png\`, \`image/jpeg\`, \`image/gif\`,
\`image/webp\`, \`application/pdf\`, \`text/plain\`, \`text/csv\`) with
magic-byte verification for images and PDFs; unlisted or mismatched
files (including HTML and SVG) are served as
\`application/octet-stream\`. Text and CSV previews are server-capped at
64 KB with \`X-Preview-Truncated\`, \`X-Preview-Total-Bytes\`, and
\`X-Preview-Limit-Bytes\` headers. Standalone files show in the
Attachments view like any other. Oversized tables go as CSV attachments
(owner can download, complete, upload back), not giant table blocks.
Component caps: keep blocks small and scannable; unknown block types are
rejected at push with the known list. Schema is versioned: send
\`schema_version\` (current or current-1 accepted).

## Component blocks (components[])

Typed blocks only, no raw HTML. The renderer owns styling. Evidence
goes here; the question and options carry the decision.

Markdown subset (supported in \`text\` and \`accordion\` item \`body\`):
paragraphs, \`##\`/\`###\` headings, unordered (\`-\`/\`*\`) and ordered
(\`1.\`) lists, \`>\` blockquotes, fenced code blocks, and inline
\`**bold**\`, \`*em*\`, \`\\\`code\\\`\`, and \`[label](href)\`. Raw HTML
tags are rendered as escaped text; only \`http:\`, \`https:\`,
\`mailto:\`, and relative links are rendered as anchors.

- \`text\` short formatted markdown-subset block (detail/drawer only; aim <=280 chars, move longer detail to \`accordion\`; over 600 chars auto-collapses into a "Details" accordion). \`{"type":"text","body":"CI is **green** again.\\n\\n- 46/46 passing\\n- Median run: 4m 12s"}\`
- \`accordion\` collapsible detail sections (collapsed by default in detail/drawer, omitted from dashboard card face). 1-12 items; each item requires \`title\` (max 80 chars) and \`body\` (markdown subset, max 8000 ceiling, advisory warning >2000) and/or nested \`blocks\` (any block type except \`accordion\`). Keep each section brief (bullets/\`key_points\`, a few lines) and link out via \`link_list\` instead of pasting full logs. \`{"type":"accordion","items":[{"title":"Root cause","body":"## Token rotation race\\n\\n- Second refresh reused a stale cookie."},{"title":"Verification","blocks":[{"type":"results","rows":[{"name":"auth/refresh-token","status":"pass","meta":"14s"}]}]}]}\`
- \`stat_row\` big-number tiles. \`{"type":"stat_row","stats":[{"label":"Tests","value":"45/46","delta":"-1","tone":"warn","sparkline":[40,42,45]}]}\` tone: ok|warn|bad|neutral.
- \`table\` columns+rows, cell tones. \`{"type":"table","columns":[{"key":"site","label":"Site"},{"key":"ms","label":"ms","align":"right"}],"rows":[{"site":"a.example","ms":{"value":812,"tone":"bad"}}],"caption":"Slowest routes"}\`
- \`timeline\` dated events. \`{"type":"timeline","events":[{"at":"2026-12-18T15:00:00Z","title":"CI failed","detail":"auth/refresh-token","tone":"bad"}]}\`
- \`checklist\` \`{"type":"checklist","items":[{"label":"Backups verified","done":true},{"label":"Deploy","done":false}]}\`
- \`diff_summary\` \`{"type":"diff_summary","files":[{"path":"src/auth.ts","added":42,"removed":7}],"href":"https://…"}\`
- \`quote\` attributed excerpt. Requires \`body\` (max 1000 chars), \`author\` (max 80 chars), and \`source\` (\`{label (max 80 chars), href (https URL or root-relative /... path), kind?}\`); unknown keys rejected. \`{"type":"quote","body":"Ship it once the second rotation passes.","author":"Orin","source":{"label":"Relay #412","href":"https://relay.northwind.example/threads/412","kind":"board"}}\`
- \`progress\` \`{"type":"progress","label":"Batch 2","value":854,"max":891,"tone":"ok","note":"routes"}\`
- \`key_value\` \`{"type":"key_value","items":[{"key":"Host","value":"home-01"},{"key":"Cost","value":"$240/yr"}]}\`
- \`image\` \`{"type":"image","src":"https://…/after.png","alt":"After","caption":"After"}\`
- \`link_list\` \`{"type":"link_list","title":"Sources","links":[{"label":"PR #412","href":"https://…","kind":"pr"}]}\`
- \`callout\` one-line flag for a single highlighted fact (title <=60 chars, body <=140 chars; not a report, move detail to \`key_points\` or \`accordion\`). tone: info|warn|risk|money|deadline (bad/error/danger, warning, ok/success/neutral are accepted and normalized). \`{"type":"callout","tone":"deadline","title":"Lapses tonight","body":"Renewal window closes 23:59."}\`
- \`chart\` line|bar|area. \`{"type":"chart","variant":"bar","series":[{"key":"kcal","label":"Calories"}],"data":[{"day":"Mon","kcal":2140}],"x":"day","goal":2300,"unit":"kcal"}\`
- \`comparison\` options as columns (column optionId matches a question option; tapping chooses it). \`{"type":"comparison","columns":[{"optionId":"a","label":"Plan A","recommended":true},{"optionId":"b","label":"Plan B"}],"rows":[{"criterion":"Cost","cells":{"a":"$10/mo","b":["$20/mo","annual only"]}}]}\`
- \`code\` \`{"type":"code","code":"const x = 1","language":"ts","title":"auth.ts","lineNumbers":true,"highlightLines":[1],"maxLines":12}\`
- \`results\` test-style rows. \`{"type":"results","rows":[{"name":"auth/refresh-token","status":"fail","meta":"38s","detail":"timeout","href":"https://…"}]}\` status: pass|fail|flake|skip|pending.
- \`agenda\` \`{"type":"agenda","items":[{"at":"2026-12-19T15:00:00Z","end":"2026-12-19T16:00:00Z","title":"Dentist","location":"Clinic","who":"Maya","status":"confirmed"}]}\`
- \`file\` attachment reference with inline preview (works anywhere blocks render, including inside \`accordion\` items). \`{"type":"file","attachment_id":"att-…"}\` (upload first, max 128 chars). Renders inline images (tap to enlarge), sandboxed PDF previews, and text/CSV excerpts (first 20 lines, 64 KB cap) via \`GET /api/attachments/{id}/preview\` with Open + Download actions; other types or files over 10 MB fall back to a download row.
- \`divider\` section separator with optional centered \`label\` (max 80 chars). \`{"type":"divider","label":"Verification"}\`
- \`badge_row\` sparing status chip(s) (1-12 items; label max 40 chars; tone: ok|warn|bad|neutral|info). Steer away from decorative chips or rows of labels: only use a chip for a genuine status not already stated in the title, summary, agenda, or stat delta (for example "Best recent day", "Approve with nits", "Blocked on review"). One status chip beats a row of labels; move run IDs, gate lists, dates, and provenance into \`accordion\` items. \`{"type":"badge_row","badges":[{"label":"Best recent day","tone":"ok"}]}\` (earns its place because it calls out a milestone not stated in the stat value or delta).
- \`before_after\` two-panel comparison (collapses to single column on mobile). \`before\` and \`after\` each accept \`label?\` (max 60 chars), \`body?\` (markdown subset, max 4000 chars), and/or \`image?\` (\`{src, alt, caption?}\`); each side requires \`body\` or \`image\`. \`{"type":"before_after","before":{"label":"Before","body":"P95: **1,420ms**"},"after":{"label":"After","body":"P95: **310ms**"}}\`
- \`metric\` single prominent stat card (use \`stat_row\` for multiple). \`{"type":"metric","label":"Checkout P95","value":"310ms","delta":"-78%","tone":"ok","note":"Across 5,000 requests"}\` tone: ok|warn|bad|neutral.
- \`steps\` vertical workflow stepper (1-16 items; \`title\` max 100 chars, \`detail?\` inline markdown max 400 chars, \`status?\`: done|current|todo). \`{"type":"steps","items":[{"title":"Run migration","status":"done"},{"title":"Canary deploy","detail":"10% traffic","status":"current"},{"title":"Full rollout","status":"todo"}]}\`
- \`key_points\` highlighted takeaways list with check icons, distinct from \`checklist\` (no done state; optional \`title\` max 80 chars; 1-12 inline-markdown strings, aim <=140 chars each, max 280). Prefer over prose paragraphs. \`{"type":"key_points","title":"Takeaways","items":["All 48 specs green","Zero errors during canary"]}\`
- \`diff\` line-level code diff (distinct from \`diff_summary\`, which shows per-file counts). Optional \`title\` (max 80 chars) and \`language\` (max 20 chars); \`lines\` requires 1-200 entries of \`{kind: "add"|"remove"|"context", text}\` (\`text\` max 300 chars, empty string allowed for blank lines). Long lines scroll horizontally inside the block; diffs over 40 lines collapse behind an expand toggle. \`{"type":"diff","title":"src/auth/refresh.ts","language":"ts","lines":[{"kind":"context","text":"const ttlMs = 30_000"},{"kind":"remove","text":"return reuseToken(session)"},{"kind":"add","text":"return rotateToken(session, ttlMs)"}]}\`
- \`gallery\` multi-image grid with click/tap enlarge lightbox (distinct from \`image\`, which shows one image). Optional \`title\` (max 80 chars); \`images\` requires 1-12 entries of \`{src, alt, caption?}\` (\`alt\` required, max 200 chars; \`caption\` max 200 chars). Allowed \`src\` schemes: \`https://\`, \`http://\`, root-relative \`/\`, or \`data:image/(png|jpeg|gif|webp)\` (\`javascript:\`, \`data:text/html\`, and \`data:image/svg+xml\` are rejected). \`{"type":"gallery","title":"Layout pass","images":[{"src":"https://example.com/mobile.png","alt":"Mobile view","caption":"390px single column"},{"src":"https://example.com/desktop.png","alt":"Desktop view","caption":"Wide dashboard"}]}\`
- \`map\` static styled location pin card with a Directions link (no external map tiles or API keys; renders on dashboard card face and inside accordions). Requires \`label\` (max 80 chars) and at least one of \`query\` (max 200 chars), \`address\` (max 200 chars), or \`lat\`+\`lng\` (finite, -90..90 / -180..180, both or neither). Optional \`href\` (https URL) overrides the generated Google Maps directions link. \`{"type":"map","label":"Northwind Civic Hall","address":"410 Harbor Ridge Rd, Cedar Port, OR 97014","lat":45.5231,"lng":-122.6765}\`
- \`countdown\` live deadline timer with escalating tone (\`neutral\` >7d, \`warn\` <=7d, \`bad\` <=24h and overdue) and deadline bar (renders on dashboard card face and inside accordions). Requires \`label\` (max 80 chars) and \`target\` (ISO date \`YYYY-MM-DD\` or datetime). Optional \`start\` (ISO date/datetime strictly before \`target\`) drives elapsed bar fraction; without \`start\`, the bar fills across a 14-day urgency window. Optional \`note\` (max 240 chars). \`{"type":"countdown","label":"Renewal window closes","target":"2027-01-02T23:59:00Z","start":"2026-12-20T00:00:00Z","note":"Confirm before auto-billing runs."}\`
- \`poll\` interactive single-owner poll with stable slug \`id\` (\`^[a-z0-9][a-z0-9_-]{0,63}$\`, unique across all poll/form blocks on the card, including accordion-nested). \`question\` (max 200 chars), \`options\` (2-8 items: \`{id (slug, unique within poll), label (<=80), detail? (<=200)}\`), optional \`allow_change\` (boolean, default \`true\`). \`{"type":"poll","id":"release-window","question":"When should Sage promote Northwind v2.4?","options":[{"id":"tonight","label":"Tonight at 8 PM","detail":"Low traffic window"},{"id":"tomorrow","label":"Tomorrow morning"}],"allow_change":true}\`
- \`form\` interactive structured form with stable slug \`id\` (same slug and card-wide uniqueness rules as \`poll\`), optional \`title\` (max 120 chars), and \`fields\` (1-12 items: \`{id (slug, unique within form), label (<=80), type: "text"|"select"|"date", required?, options? (select only: 2-12 strings <=80 chars each), placeholder? (<=120), maxLength? (text only: integer 1..2000)}\`). \`{"type":"form","id":"deploy-details","title":"Release checklist","fields":[{"id":"window","label":"Target date","type":"date","required":true},{"id":"region","label":"Primary region","type":"select","required":true,"options":["us-east","eu-central"]},{"id":"notes","label":"Note for Atlas","type":"text","maxLength":400}]}\`
- \`calendar\` generic month grid for any daily metric, log, or streak (not tied to any specific domain; use for steps, calories, deploys, spend, sleep, focus hours, or habits). \`month?\` (\`YYYY-MM\`; derived from \`days[0].date\` when omitted, required if \`days\` is empty; up to 62 unique \`YYYY-MM-DD\` entries accepted and out-of-month days are ignored in the grid), \`title?\` (max 80 chars), \`unit?\` (max 24 chars), \`days: [{date, value?, label?, tone?, detail?, blocks?}]\` (\`value\` finite number; \`label\` max 40 chars; \`tone\`: ok|warn|bad|neutral|info, explicit tone wins over value heat tint; \`detail\` max 1000 chars; \`blocks?\` nested \`ContentBlock[]\` shown in the selected-day panel, no nested \`calendar\` or \`accordion\`; composable inside \`accordion\` items). Selecting a day reveals its full date, value+unit, label, detail, and nested blocks below the grid.

Example \`calendar\` block (Dec 2026 steps and calories sample; any daily metric works the same way):

\`\`\`json
{
  "type": "calendar",
  "month": "2026-12",
  "title": "Daily steps",
  "unit": "steps",
  "days": [
    { "date": "2026-12-08", "value": 8420, "label": "2,180 kcal", "tone": "ok", "detail": "Morning 45m walk plus errands." },
    { "date": "2026-12-09", "value": 6150, "label": "2,310 kcal", "detail": "Desk day, short evening loop." },
    { "date": "2026-12-10", "value": 10340, "label": "2,090 kcal", "tone": "ok" },
    { "date": "2026-12-12", "value": 4120, "label": "2,640 kcal", "tone": "warn", "detail": "Holiday party dinner." },
    { "date": "2026-12-15", "value": 9870, "label": "2,120 kcal", "tone": "ok" },
    { "date": "2026-12-18", "value": 7640, "label": "2,240 kcal" },
    { "date": "2026-12-21", "value": 11250, "label": "2,190 kcal", "tone": "ok" },
    { "date": "2026-12-24", "value": 5280, "label": "2,720 kcal", "tone": "warn", "detail": "Travel day and family dinner." },
    {
      "date": "2026-12-26",
      "value": 10840,
      "label": "2,140 kcal",
      "tone": "ok",
      "detail": "Long trail walk before lunch; hit both step and calorie targets.",
      "blocks": [
        {
          "type": "stat_row",
          "stats": [
            { "label": "Calories", "value": "2,140 kcal", "delta": "-160 vs goal", "tone": "ok" },
            { "label": "Protein", "value": "148 g", "tone": "ok" }
          ]
        },
        {
          "type": "key_value",
          "items": [
            { "key": "Activity", "value": "Trail walk (6.4 km, 72 min)" },
            { "key": "Active burn", "value": "610 kcal" }
          ]
        }
      ]
    }
  ]
}
\`\`\`

## Interactive blocks: poll and form

\`poll\` and \`form\` blocks let the owner submit votes or structured data
directly inside a card (or inside an \`accordion\` item) without closing
the card or moving it through formal question rounds.

- **Stable IDs survive re-pushes:** submissions are stored server-side
  in their own table keyed by \`(card_id, block_id)\`, never inside
  \`components[]\` JSON. Keep the same block \`id\` when re-pushing a
  card so existing owner answers remain attached. Duplicate poll/form
  block IDs on the same card (including accordion-nested blocks) are
  rejected with 400.
- **Submission endpoint (owner-only):**
  \`POST /api/cards/{id}/blocks/{blockId}/submit\` with \`{"optionId": "..."}\`
  for a \`poll\` or \`{"answers": {"field-id": "value"}}\` for a \`form\`.
  Values are validated against the block definition (existing option;
  required fields present; select value in \`options\`; real \`YYYY-MM-DD\`
  date; text length <= \`maxLength\` or 2000). Re-submitting replaces the
  stored payload idempotently; a poll with \`allow_change: false\` rejects
  a second vote with 409. Frozen cards return 409. Each submit records a
  \`responded\` history entry, broadcasts \`card.updated\` over SSE, and
  returns the updated card.
- **How agents read results:** fetch the card (\`GET /api/cards/{id}\` or
  \`GET /api/cards\`) and read \`card.block_submissions\`:
  \`[{block_id, kind: "poll"|"form", payload, updated_at}]\`.
  For a poll, \`payload\` is \`{optionId, optionLabel}\`. For a form,
  \`payload\` is \`{answers: {fieldId: value}}\`.
- **Wake events:** submitting a poll fires a \`confucius.poll\` wake
  ping; submitting a form fires \`confucius.form\`, both carrying
  \`card_id\` and \`block_id\`. On wake, fetch the card and read
  \`card.block_submissions\`.

## Worked flow

1. Push: POST /api/cards {dedupe_key, intent:"decide", urgency:"today",
   title, summary, recommendation, links, components:[stat_row, quote],
   questions:[{id:"merge", prompt:"Merge?", options:[{id:"hold",
   label:"Keep hold", recommended:true},{id:"merge", label:"Merge now",
   destructive:true}]}]}.
2. Owner answers; you get a wake ping and/or poll /api/decisions.
3. Act on the answer (your own checks first), ack the decision.
4. Mark Done with detail, or append follow-up questions.

## Dashboard widgets and layout (\`intent: "track"\`)

The Home **Dashboard** is a 6-column responsive grid on desktop (collapsing
to a single column on mobile) that renders open \`track\` cards as rich,
clickable widgets. Clicking any widget opens its full card drawer
(accordions, history, chat, actions). Keep the card face brief: short
title, summary <= 280 chars (aim <= 200), the visual widget, and any
details inside \`accordion\` items. Update each tracker in place by
re-pushing with the same \`dedupe_key\`.

Optional \`dashboard\` field on \`POST /api/cards\` and \`PATCH /api/cards/{id}\`
(pass \`null\` to clear back to automatic inference):

- \`section\`: optional single-line string (trimmed, max 24 chars) naming a
  broad Dashboard tab (for example \`Money\`, \`Health\`, \`Trips\`, \`People\`,
  \`Home\`, \`Goals\`). Omit \`section\` to place the card on the always-visible area above the tab bar.
- \`span\`: \`full\` (6/6), \`two-thirds\` (4/6), \`half\` (3/6), \`third\` (2/6).
  There is no quarter span; stat rows are three \`third\` cards across (the
  top summary strip is built-in app chrome, not an agent span). Mix spans
  deliberately: a \`full\` graph on top, \`two-thirds\` + \`third\` pairs, and
  rows of three \`third\` stat cards.
- \`widget\`: \`chart\` (real line/area/bar graph on the dashboard face, with
  optional paired KPI strip), \`stat\` (big tabular numbers from \`metric\` or
  \`stat_row\`; omit \`badge_row\` unless adding a single genuine status not
  stated elsewhere), \`agenda\` (compact chronological schedule, top 4 items
  on face), \`timeline\` (compact vertical timeline, top 4 items on face), or
  \`standard\` (default face blocks).
- \`order\`: optional integer \`-1000..1000\` to pin priority widgets near the
  top (lower numbers first).

### Dashboard section tabs (optional)

Tabbing is **optional**: you choose whether to use sections at all.

- **No section = unsectioned.** Cards without \`dashboard.section\` are unsectioned: they render
  always-visible above the tab bar. When you use tabs, section every
  dashboard card so nothing floats above them. If no open \`track\` card declares a \`section\`,
  the Dashboard renders as a single untabbed grid with no tab bar.
- **Keep tabs broad, never per-card or per-topic.** If you use tabs, group
  cards into wide life areas like \`Money\`, \`Health\`, \`Trips\`, \`People\`,
  \`Home\`, or \`Goals\`, not narrow per-card or per-topic tabs like
  \`Calories\`, \`Weight\`, \`Concerts\`, or \`PR #75\`.
- **Unlimited cards per tab, same grid rules.** Put as many cards inside a
  section tab as you want, using the exact same \`span\`, \`widget\`, and
  \`order\` composition as an untabbed dashboard.
- **Only create a section when there is enough to fill it.** A single card
  does not need its own tab; keep it unsectioned until a broad area has
  multiple related trackers. Empty sections never appear because tabs are
  derived from open track cards.
- **Symmetry: rows must resolve.** Choose spans so every row completes
  the 6-column grid: \`full\` alone, \`two-thirds\` + \`third\`, \`half\` +
  \`half\`, or three \`third\` cards. No orphan partial rows: a lone card
  left in a row goes \`full\` width (or resize its row-mates so the row
  completes). Symmetry, as all things should be.
- **Ordering:** sections sort by the lowest \`dashboard.order\` in each
  section, then alphabetically by section name. There is no hardcoded
  default tab: every tab name is whatever you choose, so name the first
  tab what it actually is (for example \`Work\`).

Example card inside a \`Money\` section tab (short 1-2 word title, concise
summary, stat face, itemized details in \`accordion\`):

\`\`\`json
{
  "dedupe_key": "bills-due",
  "intent": "track",
  "urgency": "normal",
  "title": "Bills due",
  "summary": "$618 across 3 upcoming bills in the next 14 days.",
  "tags": ["money", "bills"],
  "dashboard": { "section": "Money", "span": "third", "widget": "stat", "order": 1 },
  "components": [
    {
      "type": "metric",
      "label": "Next 14 days",
      "value": "$618",
      "delta": "3 bills",
      "tone": "warn",
      "note": "Next: Backup server ($240) tonight"
    },
    {
      "type": "accordion",
      "items": [
        {
          "title": "Upcoming bills",
          "blocks": [
            {
              "type": "table",
              "columns": [
                { "key": "bill", "label": "Bill" },
                { "key": "due", "label": "Due" },
                { "key": "amount", "label": "Amount", "align": "right" }
              ],
              "rows": [
                { "bill": "Backup server", "due": "Tonight", "amount": "$240" },
                { "bill": "Electric utility", "due": "Jan 4", "amount": "$198" },
                { "bill": "Fiber internet", "due": "Jan 9", "amount": "$180" }
              ]
            }
          ]
        }
      ]
    }
  ]
}
\`\`\`

### Composition guidance

- **Prefer stat cards.** Big number, label, subline. Use a \`metric\` or
  \`stat_row\` block on a \`stat\` widget; put supporting detail in
  \`accordion\` items inside the drawer, not on the face.
- **Steer away from chips, tags, and \`badge_row\` on faces.** Delete any
  chip that duplicates the title, summary, agenda dates, stat values, run
  IDs, or gate names already shown elsewhere on the face. Use a chip only
  for a genuine status not stated elsewhere on the face (for example:
  "best recent day", "approve with nits", "blocked on review"). One status
  chip beats a row of labels; if the status is already in the summary or
  stat delta, skip the chip.
- **Move detail into \`accordion\`, do not delete it.** Run IDs, gate
  lists, extra dates, and provenance belong in collapsed \`accordion\`
  items (or \`agenda\` items for real show/event dates), where they stay
  one tap away in the drawer while keeping the card face clean.
- **Vary spans; avoid half/half walls.** Do not default to 2-column
  \`half\` + \`half\` grids. A dashboard of identical halves reads like a
  spreadsheet. Pair a \`full\` chart on top with \`two-thirds\` + \`third\` rows
  and rows of three \`third\` stat cards.
- **Use timelines sparingly.** Reach for \`timeline\` only when the sequence
  itself is the point (a run history, an incident unfolding). Most trackers
  belong as a \`stat\` card or \`chart\`, not a timeline.
- **Agenda only when dates matter.** Use \`agenda\` for real dated schedules
  (upcoming shows, trips, appointments). If nothing is scheduled, make it a
  \`stat\` or \`standard\` card, not an agenda.

### Example dashboard layout (4 rows)

| Row | Span | Widget | Order | Card |
| --- | --- | --- | --- | --- |
| 1 | \`full\` | \`chart\` | 1 | Daily calories (14-day line graph + KPI strip) |
| 2 | \`two-thirds\` | \`chart\` | 2 | Weight trend (line graph vs goal) |
| 2 | \`third\` | \`stat\` | 3 | Daily steps (\`9,420\` 7-day avg + 1 genuine status chip) |
| 3 | \`third\` | \`stat\` | 4 | E2E failures (\`0\`, run ID and gate list in accordion) |
| 3 | \`third\` | \`stat\` | 5 | PRs awaiting review (\`4\`, open PR list in accordion) |
| 3 | \`third\` | \`stat\` | 6 | Bills due (\`$30.50\`, breakdown in accordion) |
| 4 | \`two-thirds\` | \`agenda\` | 7 | Upcoming concerts (dated show schedule, venue details in accordion) |
| 4 | \`third\` | \`stat\` | 8 | Next trip (\`12 days\`, itinerary in accordion) |

When \`dashboard\` is omitted, Confucius infers sensible defaults from
\`components[]\`:

- Contains \`chart\` -> \`widget: "chart"\` (\`span: "full"\` when paired with
  \`stat_row\`/\`metric\` or >=10 data points, else \`"two-thirds"\`).
- Contains \`timeline\` or \`agenda\` -> \`widget: "timeline"\` or \`"agenda"\`
  (\`span: "half"\`).
- Stat/metric heavy (\`metric\` or \`stat_row\` without heavier list blocks)
  -> \`widget: "stat"\` (\`span: "third"\` for 1-2 stats, \`"half"\` for 3+).
- Single \`progress\` or \`countdown\` -> \`widget: "standard"\`, \`span: "third"\`.
- Everything else -> \`widget: "standard"\`, \`span: "half"\`.

Tailor widgets to the owner's actual life: nutrition/calories, weight,
sleep/steps, savings/budgets, upcoming shows/trips, home projects, or
engineering health.

### Example: Full-width calorie line graph (\`track\` + \`chart\` + \`stat_row\`)

\`\`\`json
{
  "dedupe_key": "daily-calories",
  "intent": "track",
  "urgency": "normal",
  "title": "Daily calories",
  "short_title": "Calories",
  "summary": "Averaging 2,140 kcal over the last 14 days, 160 under the 2,300 goal.",
  "change_note": "Logged dinner (640 kcal)",
  "tags": ["health", "nutrition"],
  "dashboard": { "span": "full", "widget": "chart", "order": 1 },
  "provenance": { "basis": "Daily nutrition log", "infoAge": "2026-12-27T18:00:00Z", "confidence": "high" },
  "components": [
    {
      "type": "stat_row",
      "stats": [
        { "label": "Today", "value": "1,820 kcal", "delta": "480 left", "tone": "neutral" },
        { "label": "14-day avg", "value": "2,140 kcal", "delta": "-160 vs goal", "tone": "ok" },
        { "label": "Protein avg", "value": "148 g", "delta": "+8 g", "tone": "ok" }
      ]
    },
    {
      "type": "chart",
      "variant": "line",
      "x": "day",
      "goal": 2300,
      "unit": "kcal",
      "series": [
        { "key": "kcal", "label": "Calories" },
        { "key": "avg", "label": "7-day avg" }
      ],
      "data": [
        { "day": "Dec 14", "kcal": 2210, "avg": 2190 },
        { "day": "Dec 16", "kcal": 2080, "avg": 2170 },
        { "day": "Dec 18", "kcal": 2340, "avg": 2195 },
        { "day": "Dec 20", "kcal": 2120, "avg": 2180 },
        { "day": "Dec 22", "kcal": 2010, "avg": 2155 },
        { "day": "Dec 24", "kcal": 2480, "avg": 2185 },
        { "day": "Dec 26", "kcal": 2090, "avg": 2160 },
        { "day": "Dec 27", "kcal": 1820, "avg": 2140 }
      ]
    }
  ]
}
\`\`\`

### Example: Weight trend graph (2/3) paired with a stat widget (1/3)

\`\`\`json
{
  "dedupe_key": "weight-trend",
  "intent": "track",
  "urgency": "normal",
  "title": "Weight trend",
  "summary": "184.4 lb this morning, down 6.8 lb since Oct 1 and on pace for the 182 lb goal.",
  "tags": ["health"],
  "dashboard": { "span": "two-thirds", "widget": "chart", "order": 2 },
  "components": [
    {
      "type": "chart",
      "variant": "line",
      "x": "week",
      "goal": 182,
      "unit": "lb",
      "series": [
        { "key": "weight", "label": "Scale" },
        { "key": "trend", "label": "7-day trend" }
      ],
      "data": [
        { "week": "Oct 1", "weight": 191.2, "trend": 191.0 },
        { "week": "Nov 1", "weight": 188.4, "trend": 188.9 },
        { "week": "Dec 1", "weight": 186.2, "trend": 186.8 },
        { "week": "Dec 15", "weight": 185.0, "trend": 185.6 },
        { "week": "Dec 27", "weight": 184.4, "trend": 184.7 }
      ]
    }
  ]
}
\`\`\`

Stat widget (\`span: "third"\`, pairs beside the 2/3 weight graph). The
single \`badge_row\` chip earns its place because "Best recent day" is a
genuine status not stated in the title, summary, or \`+14% vs goal\` delta:

\`\`\`json
{
  "dedupe_key": "daily-steps",
  "intent": "track",
  "urgency": "normal",
  "title": "Daily steps",
  "summary": "9,420 average over 7 days, beating the 8,000 target five days straight.",
  "tags": ["health"],
  "dashboard": { "span": "third", "widget": "stat", "order": 3 },
  "components": [
    {
      "type": "metric",
      "label": "7-day average",
      "value": "9,420",
      "delta": "+14% vs goal",
      "tone": "ok",
      "note": "Today: 11,480 steps so far"
    },
    {
      "type": "badge_row",
      "badges": [
        { "label": "Best recent day", "tone": "ok" }
      ]
    }
  ]
}
\`\`\`

Stat card in a 3-up row (\`span: "third"\`, \`metric\` only on the face; no
redundant \`badge_row\` since \`48/48 green\` is already in the delta, and
run ID, duration, and gate list live in \`accordion\`):

\`\`\`json
{
  "dedupe_key": "e2e-failures",
  "intent": "track",
  "urgency": "normal",
  "title": "E2E failures",
  "summary": "0 failing specs across 48 tests on main.",
  "tags": ["ci"],
  "dashboard": { "span": "third", "widget": "stat", "order": 4 },
  "components": [
    {
      "type": "metric",
      "label": "Failing specs",
      "value": "0",
      "delta": "48/48 green",
      "tone": "ok",
      "note": "Last run 20m ago"
    },
    {
      "type": "accordion",
      "items": [
        {
          "title": "Latest run and gates",
          "body": "Run \`#1843\` on \`main\` finished in 6m 14s with 0 retries.",
          "blocks": [
            {
              "type": "key_value",
              "items": [
                { "key": "Run ID", "value": "#1843" },
                { "key": "Gates", "value": "unit, typecheck, playwright-e2e" }
              ]
            }
          ]
        }
      ]
    }
  ]
}
\`\`\`

## Example: E2E track card (summary + face stats + accordion details)

Keep the card face short and put root cause, fix, verification, and
run logs inside \`accordion\` items:

\`\`\`json
{
  "dedupe_key": "storefront-e2e-suite",
  "intent": "track",
  "urgency": "normal",
  "title": "Storefront E2E suite",
  "short_title": "Storefront E2E",
  "summary": "47/48 specs green on main after fixing the checkout cookie race. 1 flake left in billing-export.",
  "change_note": "Fix verified on run #1842",
  "tags": ["e2e", "storefront"],
  "provenance": {
    "basis": "Playwright run #1842 on commit 9f4c2a1",
    "infoAge": "2026-12-26T18:30:00Z",
    "confidence": "high"
  },
  "components": [
    {
      "type": "stat_row",
      "stats": [
        { "label": "Passed", "value": "47/48", "delta": "+3 vs prev", "tone": "ok" },
        { "label": "Duration", "value": "6m 14s", "delta": "-42s", "tone": "ok" }
      ]
    },
    {
      "type": "callout",
      "tone": "warn",
      "title": "1 remaining flake in billing-export",
      "body": "Passed on retry 2/2; tracking under issue #418."
    },
    {
      "type": "accordion",
      "items": [
        {
          "title": "Root cause",
          "body": "## Session cookie race\\n\\nParallel workers shared one seeded buyer account:\\n- Worker 2 rotated the session token mid-checkout\\n- Worker 4 received \`401\` on \`POST /api/cart/confirm\`"
        },
        {
          "title": "Fix",
          "body": "Isolated per-worker buyer fixtures in commit \`9f4c2a1\` and disabled shared storage state for checkout specs.",
          "blocks": [
            {
              "type": "diff_summary",
              "files": [
                { "path": "e2e/fixtures/buyer.ts", "added": 34, "removed": 12 },
                { "path": "e2e/specs/checkout.spec.ts", "added": 8, "removed": 6 }
              ]
            }
          ]
        },
        {
          "title": "Verification",
          "body": "Ran 3 consecutive full passes on \`main\` with 4 workers:\\n1. Run \`#1840\`: 48/48 pass\\n2. Run \`#1841\`: 48/48 pass\\n3. Run \`#1842\`: 47/48 pass, 1 flake on \`billing-export\`",
          "blocks": [
            {
              "type": "results",
              "rows": [
                { "name": "checkout/confirm-order", "status": "pass", "meta": "19s" },
                { "name": "billing/export-csv", "status": "flake", "meta": "retry 2/2", "detail": "S3 presign timeout" }
              ]
            }
          ]
        },
        {
          "title": "Run log",
          "body": "\`\`\`log\\n18:24:11 PASS checkout/confirm-order (19.1s)\\n18:29:44 WARN billing/export-csv retry 1 failed: timeout\\n18:30:02 PASS billing/export-csv (retry 2)\\n\`\`\`"
        }
      ]
    }
  ]
}
\`\`\`

## Backup, export, and restore (owner only)

Backup endpoints are owner-only (agents receive 403).

- **Export:** \`GET /api/backup/export?format=json|sqlite\` downloads
  \`confucius-backup-YYYY-MM-DD.json\` or \`.sqlite\` with
  \`Content-Disposition: attachment\` and \`X-Content-Type-Options: nosniff\`.
  - **JSON (\`format=json\`):** Versioned envelope (\`format: "confucius-backup"\`,
    \`version: 1\`, \`exported_at\`, \`schema_version\`, \`tables\`, \`manifest\`).
    Includes cards, card history, responses, block submissions, chat, calendar
    events, webhooks (metadata only), webhook deliveries, users, agents, and
    attachment bytes base64-encoded up to 5 MB per file / 25 MB total (larger
    or missing files are metadata-only and listed in \`manifest.skipped[]\`).
    **Excludes all secrets:** \`api_keys\`, \`agents.wake_token\`,
    \`webhooks.secret\`, \`enrollment_tokens\`, \`wake_targets\`,
    \`push_subscriptions\`, and \`vapid-keys.json\`. After a JSON restore, the
    owner's current API key is preserved, agents must re-enroll or rotate keys,
    restored webhooks are disabled with fresh placeholder secrets until rotated
    and re-enabled, and the SQLite FTS5 search index (\`cards_fts\`) is rebuilt
    automatically.
  - **SQLite (\`format=sqlite\`):** Consistent snapshot created via
    \`VACUUM INTO\`. **Full instance DB backup: contains secrets** (API key
    hashes, wake secrets, webhook signing secrets, enrollment token hashes,
    push subscriptions); store safely. Does not bundle on-disk attachments,
    avatars, or \`vapid-keys.json\`.
- **Two-step safe restore:** \`POST /api/backup/import\` (50 MB max; multipart
  field \`file\` or raw JSON/SQLite body):
  1. **Dry-run:** \`POST /api/backup/import?dry_run=1\` (or
     \`POST /api/backup/import/dry-run\`) validates the envelope/version/schema
     and returns table counts, conflicts, skipped attachments, warnings, and a
     stateless HMAC \`confirm_token\` bound to the exact payload hash (expires in
     10 minutes). Writes nothing.
  2. **Replace restore:** \`POST /api/backup/import?mode=replace&confirm_token=<token>\`
     (only \`mode=replace\` is supported in v1; merge is out of scope). Before
     replacing data, Confucius writes an automatic rollback snapshot to
     \`$DATA_DIR/backups/pre-import-<timestamp>.sqlite\` (keeping the latest 3).
     JSON restores preserve IDs, sanitize attachment filenames against path
     traversal, keep the current owner API key, and run inside a single
     transaction. SQLite restores validate \`meta.schema_version <= current\`,
     atomically swap the DB file, reopen the handle safely without restart, and
     run pending migrations. On any error, the transaction or file swap rolls
     back to the pre-import snapshot.

Owner-only destructive endpoint: \`POST /api/wipe\` deletes everything
(users, agents, keys, cards, attachments) and returns the instance to
onboarding. Agents cannot call it; every token stops working after it.

Roadmap note: an MCP server wrapping these same service functions is
planned later; the REST contract above is the stable surface.
`
