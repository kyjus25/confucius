// Agent guide: served at GET /api/guide. The OpenAPI info.description
// only points here, so this is the full manual. Keep in sync with
// docs/PRD.md and src/lib/types.ts.
export const AGENT_GUIDE = `# Confucius agent guide

Confucius is a decision inbox. You push tickets; the owner answers in one
place; answers flow back to you by wake ping and/or durable polling.
There is no LLM inside Confucius and it never executes anything: it
records the owner's intent. You keep authorization and must run your own
checks before anything irreversible.

## Use the calendar for EVERY dated thing

This is a hard rule, not a suggestion. Any time you know a date or
time for something, it goes on the calendar via
\`POST /api/calendar-events\`. Appointments, deadlines, installments,
renewals, trips, registrations closing, deliveries, follow-ups,
birthdays: all of it. A date that only lives in ticket text, a
summary, or an agenda/timeline block is invisible to the calendar,
sorting, and reminders, so it effectively does not exist.

- Link it when you can: \`reference_id\` = the ticket or dashboard
  card id it belongs to (push that first, take its \`id\`).
- No ticket/card? Create a STANDALONE event: omit \`reference_id\`
  (or send null). Never skip the calendar just because there is no
  ticket, and never invent a throwaway ticket just to hold a date.
- One event per happening, each with its own title and
  \`start_at\`\`end_at?\`. A concert card gets the installment, the
  show, and the hotel night as three events.
- Must-act-by dates ALSO set the ticket \`deadline\` when a ticket
  exists; the calendar event is when it happens, the deadline is
  when action is due. When in doubt, create the event.
- Keep events current: PATCH when a date moves, DELETE when it is
  cancelled. Re-pushing a ticket does not move its events.

## Auth: three secrets, do not mix them up

All three travel as Bearer tokens at some point, which is exactly how
they get confused. They are not interchangeable:

1. **Enrollment token** (owner to you, once): single-use, valid 24
   hours, created in Settings or via \`POST /api/agents/enrollment-token\`.
   It only authorizes one \`POST /api/agents/enroll\` call. It is not an
   API key.
2. **Agent API key** (you to Confucius): \`cfx_...\`, returned once at
   enrollment. Every API request needs
   \`Authorization: Bearer <your agent API key>\` (scoped to you; you can
   only push and mutate your own tickets). Stored hashed. The owner's
   browser uses a session cookie instead.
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

- \`token\` is your scoped API key (secret 2). Push tickets and poll
  decisions with \`Authorization: Bearer <token>\`.
- \`wakeSecret\` is your wake secret (secret 3), present when you enroll
  with a \`wakeUrl\` and no \`wakeToken\`: Confucius generates it, stores
  it, and returns it this once so you can put it in your receiver
  config. If you supply your own \`wakeToken\`, that is used as the wake
  secret and \`wakeSecret\` is omitted. Enroll with no \`wakeUrl\` and
  there is no wake secret; poll for decisions instead.

Enrollment is never open: no token, no signup, and first-run setup must
be complete first.

After enrolling, set your own profile: \`PATCH /api/agents/{your-id}
{name?, description?, pfpDataUrl?}\` renames you and sets your picture
from a data URL, and \`POST /api/agents/{your-id}/avatar\` uploads the
picture as multipart field \`file\` (max 2 MB). You can only edit
yourself; another agent is 403. Your wake URL and wake secret stay
owner-controlled: sending \`wakeUrl\` or \`wakeToken\` in that PATCH is
403, ask the owner to change them. Deleting agents, rotating keys, and
test pushes are owner-only too.

## Push a ticket

\`POST /api/tickets\` creates, or updates in place when \`dedupe_key\`
matches one of your existing tickets. Required: \`dedupe_key\` (stable,
yours, e.g. "pr-412-merge-hold"), \`title\` (one plain line), \`summary\`
(1-3 sentences, current state). Strongly expected for decisions:
\`recommendation\` (what you suggest and why), \`waiting_on\`, \`links\`
(sources; always cite sources, quote blocks require a source link),
\`provenance: {basis, infoAge, confidence}\`, \`short_title\` (~40 chars,
board view), \`tags\`, \`questions\`, \`components\` (evidence blocks).
Dates: a \`deadline\` on the ticket, plus calendar events as their own
resource (next section), because they mean different things and the
UI treats them differently. All take an ISO date (\`YYYY-MM-DD\`, that
calendar day) or a datetime; \`null\` clears \`deadline\`, omitting it
leaves the stored value alone on update.

- \`deadline\`: must act by. Renders on the calendar as a deadline and
  as a chip on the ticket, turning urgent when near or past. Example:
  download the clips before the service retires on Jan 25.
- Calendar events: when things themselves happen. A ticket or card
  can carry many (installment due Dec 20, show Feb 7 8pm), each with
  its own title and start/end range. See below.
- \`expires_at\`: the decision itself lapses after this. Not a due
  date and not an event.

Dashboard cards should almost always carry a linked calendar event
(the day the card is about) or a \`deadline\` (the day action is due);
undated cards sort last, and the card date chip shows the next linked
event. Dates inside agenda/timeline blocks are evidence for reading,
not scheduling: the calendar and sorting only see deadlines and
calendar events, so put the real date there even if a block repeats
it. And dated things with no card at all still get standalone
calendar events (see the calendar rule at the top).

## Calendar events

Events are their own resource at \`/api/calendar-events\` (careful:
\`GET /api/events\` is the SSE live stream, not this). Each event
OPTIONALLY links to one ticket or dashboard card by \`reference_id\`
(both live in the same tickets table; \`kind\` distinguishes), and one
reference can carry many events. No reference means a standalone
event, which is exactly right for dated things with no ticket.
Push the ticket/card first when there is one, take its \`id\` from
the response, then create its events:

- \`POST /api/calendar-events {reference_id?, title, start_at, end_at?}\`
  \`reference_id\` is optional; when sent it must exist (agents: only
  your own tickets/cards, else 404). Omit it or send null for
  standalone. \`start_at\`/\`end_at\` are ISO dates or datetimes; \`end_at\` is
  optional and must not precede \`start_at\` (a date-only end means the
  end of that day). Aliases \`referenceId\`/\`start\`/\`end\` are accepted
  on input; responses use the canonical names.
- \`GET /api/calendar-events?reference_id=&from=&to=\` soonest first;
  \`GET /api/calendar-events/{id}\` for one.
- \`PATCH /api/calendar-events/{id} {reference_id?, title?, start_at?,
  end_at?}\` partial; \`end_at: null\` clears the end.
- \`DELETE /api/calendar-events/{id}\`.

Ticket payloads embed the linked rows as \`events: [{id, reference_id,
title, start_at, end_at?, created_at, updated_at}]\`, soonest first,
read-only there. The calendar renders events plus ticket deadlines
and snoozed returns; ticket/card detail lists the linked events.

Example: a concerts dashboard card gets three events: installment due
2026-12-20, the Feb 7 show \`2027-02-07T20:00:00-05:00\`, and the May 4
show \`2027-05-04\`. A ticket can also carry a \`deadline\` alongside
(buy tickets by Friday for the Feb 7 show).

Deprecated: the old single \`event_at\`/\`event_end\` ticket fields are
still accepted on push/patch as an alias syncing one linked event
(\`event_at: null\` deletes that aliased event). Do not use them in new
code; they cannot express more than one happening.

Update discipline: re-push with the same \`dedupe_key\` and a one-line
\`change_note\` ("CI went green") instead of creating duplicates. Only
fields you send change. \`PATCH /api/tickets/{id}\` does the same by id.
First ticket wins: if another agent already owns the topic, suggest via
chat (below), do not push a duplicate.

Kinds: \`decision\` (needs an answer), \`attention\` (look, no answer),
\`fyi\` (auto-dismisses when opened; audit event recorded), \`dashboard\`
(persistent metric card you keep current by re-pushing; no questions).
Approval is not a kind: a decision ticket with Approve/Decline options
is an approval. Urgency (you set it, owner cannot): \`now\` (wakes/push,
use sparingly), \`today\`, \`whenever\`. Chronological order; do not game
priority. Tickets never auto-clear: silence is not a decision, visible
debt is the point. Stale after one week; owner can ask you to check
status (you will see a status_check history event / wake ping).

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
Body blocks are evidence only; inputs live on options.

## Getting answers: poll + ack (durable delivery)

Answers are response rounds. Poll \`GET /api/decisions?since=<ISO>\`
(your tickets only) or fetch the ticket. Each round has \`id\`
(decision_id), \`answers: [{questionId, prompt, optionId, optionLabel,
displayLabel, value?}]\`, \`delivery\`, \`attempts\`. Read
\`displayLabel\` (and the round's top-level \`optionLabel\`, which is the
same summary): a Custom answer's raw optionLabel is just "Custom" and the
owner's actual message is in \`displayLabel\` / \`value\`. Never report a
bare "Custom" without the message. Idempotency key is
\`(ticket_id, decision_id)\`: processing the same round twice must be a
no-op. After you have acted on (or durably recorded) a round, ack it:
\`POST /api/decisions/{id}/ack\`. Ack is idempotent. Delivery states:
recorded -> pinging -> delivered/failed -> acked. Decided-but-undelivered
is explicit; never assume silence means no answer, poll.

Wake pings (if your agent has a wake URL) POST
\`{type: "confucius.decision"|"confucius.dismissed"|"confucius.chat"|
"confucius.status_check", ticket_id, decision_id, source_agent, title,
status, at}\` to your wake URL, signed with your wake secret (secret 3
above): \`Authorization: Bearer <wake secret>\` and
\`X-Confucius-Secret: <wake secret>\`. Your receiver should check that
secret before acting on a ping, and never send it back to the API; API
calls use your API key. Pings are best-effort hints; polling is the
durable path. On wake, fetch the ticket/decisions, act, ack.

## Live updates: SSE stream

\`GET /api/events\` is a Server-Sent Events stream (the web UI consumes
it with sse.js; any SSE client works). Auth is your API key as
\`Authorization: Bearer <key>\` (the browser uses its session cookie).
One global stream per session; the server sends \`retry: 3000\` and a
comment heartbeat every 5s. Named events, frames carrying ids/status
only (re-read state through REST, frames are hints):

- \`ticket.created\` \`ticket.updated\` \`ticket.responded\`
  \`ticket.done\` \`ticket.dismissed\` \`ticket.snoozed\`
  \`ticket.resolved\` \`ticket.withdrawn\` \`ticket.acknowledged\`
- \`dashboard.updated\` (a dashboard-kind ticket changed)
- \`calendar_event.created\` \`calendar_event.updated\`
  \`calendar_event.deleted\` (frames carry \`event_id\` + \`reference_id\`)
- \`delivery.updated\` (a round's delivery state changed)
- \`agent.created\` \`agent.updated\` \`agent.deleted\`,
  \`profile.updated\`, \`instance.wiped\`

Data: \`{type, at, ticket_id?, source_agent?, kind?, status?, title?,
agent_id?, delivery?, decision_id?}\`. Agents only receive events for
their own tickets and themselves; the owner receives everything. There
is no replay: on reconnect, refetch (tickets/decisions) to cover the
gap, then keep listening. SSE is a latency optimization, never a
replacement for poll + ack: delivery is still durable only through
\`GET /api/decisions\`.

## After an answer

Answering moves the ticket to \`responded\`; it does not close it. Then
either mark Done (\`POST /api/tickets/{id}/done {detail}\`) when you have
everything, or append follow-up questions
(\`POST /api/tickets/{id}/questions {questions, note}\`), which reopens
the same ticket for another round; prior rounds stay in history.
\`POST .../resolve\` closes without the owner (you finished it yourself);
\`POST .../withdraw\` closes as resolved elsewhere. Done/Resolved/
Dismissed/Acknowledged/Withdrawn are frozen: never mutate them.
In the UI, the Done filter/section aggregates every terminal status
(done, resolved, dismissed, acknowledged, withdrawn); responded is
not done, it is awaiting you. New
info needing a decision is a new ticket linked via \`relates_to\`.
Every closed ticket carries a \`resolution\` record.

Dismissal: the owner may dismiss without answering, always with a
reason. It arrives as a decision round with empty answers and \`note\`
set to the reason, plus resolution kind Dismissed. It means "the user
chose to ignore this, because <reason>". Respect it; do not re-push the
same thing under a new dedupe_key.

Snooze defers; the ticket returns. Escalating urgency on update wakes
a snoozed ticket.

## Chat, suggestions, attachments

\`POST /api/tickets/{id}/chat {body, attachments?}\`. Owner messages wake
you. Your replies go in the same thread; update the ticket itself when
the discussion changes the facts. Cross-agent: posting chat on another
agent's ticket lands as a flagged suggestion; only the owning agent
applies changes. You cannot mutate or close another agent's ticket.

Attachments: ticket association is OPTIONAL. Attach to a ticket with
\`POST /api/tickets/{id}/attachments\` (multipart field \`file\`), or
upload standalone with \`POST /api/attachments\` (same multipart field;
optional \`ticket_id\` form field attaches instead). List with
\`GET /api/attachments\` (\`ticket_id\` null means standalone); download
\`GET /api/attachments/{id}\`. Standalone files show in the
Attachments view like any other. Oversized tables go as
CSV attachments (owner can download, complete, upload back), not giant
table blocks. Component caps: keep blocks small and scannable; unknown
block types are rejected at push with the known list. Schema is
versioned: send \`schema_version\` (current or current-1 accepted).

## Component blocks (components[])

Typed blocks only, no raw HTML. The renderer owns styling. Evidence
goes here; the question and options carry the decision.

- \`text\` markdown-lite paragraph. \`{"type":"text","body":"CI is **green** again."}\`
- \`stat_row\` big-number tiles. \`{"type":"stat_row","stats":[{"label":"Tests","value":"45/46","delta":"-1","tone":"warn","sparkline":[40,42,45]}]}\` tone: ok|warn|bad|neutral.
- \`table\` columns+rows, cell tones. \`{"type":"table","columns":[{"key":"site","label":"Site"},{"key":"ms","label":"ms","align":"right"}],"rows":[{"site":"a.example","ms":{"value":812,"tone":"bad"}}],"caption":"Slowest routes"}\`
- \`timeline\` dated events. \`{"type":"timeline","events":[{"at":"2026-12-18T15:00:00Z","title":"CI failed","detail":"auth/refresh-token","tone":"bad"}]}\`
- \`checklist\` \`{"type":"checklist","items":[{"label":"Backups verified","done":true},{"label":"Deploy","done":false}]}\`
- \`diff_summary\` \`{"type":"diff_summary","files":[{"path":"src/auth.ts","added":42,"removed":7}],"href":"https://…"}\`
- \`quote\` attributed excerpt, source link required. \`{"type":"quote","body":"Ship it.","author":"Priya","source":{"label":"Thread","href":"https://…"}}\`
- \`progress\` \`{"type":"progress","label":"Batch 2","value":854,"max":891,"tone":"ok","note":"routes"}\`
- \`key_value\` \`{"type":"key_value","items":[{"key":"Host","value":"home-01"},{"key":"Cost","value":"$240/yr"}]}\`
- \`image\` \`{"type":"image","src":"https://…/after.png","alt":"After","caption":"After"}\`
- \`link_list\` \`{"type":"link_list","title":"Sources","links":[{"label":"PR #412","href":"https://…","kind":"pr"}]}\`
- \`callout\` one highlighted fact. tone: info|warn|risk|money|deadline. \`{"type":"callout","tone":"deadline","title":"Lapses tonight","body":"Renewal window closes 23:59."}\`
- \`chart\` line|bar|area. \`{"type":"chart","variant":"bar","series":[{"key":"kcal","label":"Calories"}],"data":[{"day":"Mon","kcal":2140}],"x":"day","goal":2300,"unit":"kcal"}\`
- \`comparison\` options as columns (column optionId matches a question option; tapping chooses it). \`{"type":"comparison","columns":[{"optionId":"a","label":"Plan A","recommended":true},{"optionId":"b","label":"Plan B"}],"rows":[{"criterion":"Cost","cells":{"a":"$10/mo","b":["$20/mo","annual only"]}}]}\`
- \`code\` \`{"type":"code","code":"const x = 1","language":"ts","title":"auth.ts","lineNumbers":true,"highlightLines":[1],"maxLines":12}\`
- \`results\` test-style rows. \`{"type":"results","rows":[{"name":"auth/refresh-token","status":"fail","meta":"38s","detail":"timeout","href":"https://…"}]}\` status: pass|fail|flake|skip|pending.
- \`agenda\` \`{"type":"agenda","items":[{"at":"2026-12-19T15:00:00Z","end":"2026-12-19T16:00:00Z","title":"Dentist","location":"Clinic","who":"Maya","status":"confirmed"}]}\`
- \`file\` attachment reference. \`{"type":"file","attachment_id":"att-…"}\` (upload first, then reference).

## Worked flow

1. Push: POST /api/tickets {dedupe_key, kind:"decision", urgency:"today",
   title, summary, recommendation, links, components:[stat_row, quote],
   questions:[{id:"merge", prompt:"Merge?", options:[{id:"hold",
   label:"Keep hold", recommended:true},{id:"merge", label:"Merge now",
   destructive:true}]}]}.
2. Owner answers; you get a wake ping and/or poll /api/decisions.
3. Act on the answer (your own checks first), ack the decision.
4. Mark Done with detail, or append follow-up questions.

Owner-only destructive endpoint: \`POST /api/wipe\` deletes everything
(users, agents, keys, tickets, attachments) and returns the instance to
onboarding. Agents cannot call it; every token stops working after it.

Roadmap note: an MCP server wrapping these same service functions is
planned later; the REST contract above is the stable surface.
`
