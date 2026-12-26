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
  \`dedupe_key\` as facts change: today, health/weight, concerts/trips,
  a project's status, a person's follow-up. Stale track cards are
  worse than none; refresh them when you learn something, and when the
  owner presses status-check.
- **Progress is content.** Milestones, numbers moving, things finishing
  or slipping: update the card, add a \`know\` card when it is news.
  The owner should never have to ask "how is X going?" when you already
  know.
- **Unresponded is a card.** When someone is waiting on the owner (a
  thread, a DM, a review, an approval), that is a \`decide\` or \`act\`
  card with who is waiting, since when, and what they need. Silence is
  visible debt here, by design.
- **Calendar everything dated** (next section). The calendar is the
  owner's future at a glance; a date missing from it is a surprise
  waiting to happen.
- **Prune honestly.** When something resolves, close the card with what
  happened. When it stops mattering, withdraw it. A dashboard full of
  dead cards teaches the owner to ignore it.

## Use the calendar for EVERY dated thing

This is a hard rule, not a suggestion. Any time you know a date or
time for something, it goes on the calendar via
\`POST /api/calendar-events\`. Appointments, deadlines, installments,
renewals, trips, registrations closing, deliveries, follow-ups,
birthdays: all of it. A date that only lives in card text, a
summary, or an agenda/timeline block is invisible to the calendar,
sorting, and reminders, so it effectively does not exist.

- Every event belongs to a card: \`card_id\` is REQUIRED, because
  the card carries the provenance (who, why, sources). Push the card
  first and use its \`id\`, or use the inline shorthand in one call:
  \`POST /api/calendar-events {title, start_at, card: {dedupe_key,
  title, summary, provenance}}\` creates a note card for the event (provenance only: calendar/search/history, never dashboard or inbox).
  Never skip the calendar just because there is no card yet.
- One event per happening, each with its own title and
  \`start_at\`\`end_at?\`. A concert card gets the installment, the
  show, and the hotel night as three events.
- Must-act-by dates ALSO set the card \`deadline\` when a card
  exists; the calendar event is when it happens, the deadline is
  when action is due. When in doubt, create the event.
- Keep events current: PATCH when a date moves, DELETE when it is
  cancelled. Re-pushing a card does not move its events.

## Auth: three secrets, do not mix them up

All three travel as Bearer tokens at some point, which is exactly how
they get confused. They are not interchangeable:

1. **Enrollment token** (owner to you, once): single-use, valid 24
   hours, minted on the final step of first-run setup (when no agents
   were added manually), in Settings, or via
   \`POST /api/agents/enrollment-token\`.
   It only authorizes one \`POST /api/agents/enroll\` call. It is not an
   API key.
2. **Agent API key** (you to Confucius): \`cfx_...\`, returned once at
   enrollment. Every API request needs
   \`Authorization: Bearer <your agent API key>\` (scoped to you; you can
   only push and mutate your own cards). Stored hashed. The owner's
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

- \`token\` is your scoped API key (secret 2). Push cards and poll
  decisions with \`Authorization: Bearer <token>\`.
- \`wakeSecret\` is your wake secret (secret 3), present when you enroll
  with a \`wakeUrl\` and no \`wakeToken\`: Confucius generates it, stores
  it, and returns it this once so you can put it in your receiver
  config. If you supply your own \`wakeToken\`, that is used as the wake
  secret and \`wakeSecret\` is omitted. Enroll with no \`wakeUrl\` and
  there is no wake secret; poll for decisions instead.

\`wakeUrl\` must be an https URL (http is allowed only for localhost,
for local dev); anything else is rejected with 400 and does not consume
your enrollment token. Omit \`wakeUrl\` to poll instead.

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

## Push a card

\`POST /api/cards\` creates, or updates in place when \`dedupe_key\`
matches one of your existing cards. Required: \`dedupe_key\` (stable,
yours, e.g. "pr-412-merge-hold"), \`title\` (one plain line), \`summary\`
(1-3 sentences, current state). Strongly expected for decisions:
\`recommendation\` (what you suggest and why), \`waiting_on\`, \`links\`
(sources; always cite sources, quote blocks require a source link),
\`provenance: {basis, infoAge, confidence}\`, \`short_title\` (~40 chars,
board view), \`tags\`, \`questions\`, \`components\` (evidence blocks).
Dates: a \`deadline\` on the card, plus calendar events as their own
resource (next section), because they mean different things and the
UI treats them differently. All take an ISO date (\`YYYY-MM-DD\`, that
calendar day) or a datetime; \`null\` clears \`deadline\`, omitting it
leaves the stored value alone on update.

- \`deadline\`: must act by. Renders on the calendar as a deadline and
  as a chip on the card, turning urgent when near or past. Example:
  download the clips before the service retires on Jan 25.
- Calendar events: when things themselves happen. A card or card
  can carry many (installment due Dec 20, show Feb 7 8pm), each with
  its own title and start/end range. See below.
- \`expires_at\`: the decision itself lapses after this. Not a due
  date and not an event.

Track cards should almost always carry a linked calendar event
(the day the card is about) or a \`deadline\` (the day action is due);
undated cards sort last, and the card date chip shows the next linked
event. Dates inside agenda/timeline blocks are evidence for reading,
not scheduling: the calendar and sorting only see deadlines and
calendar events, so put the real date there even if a block repeats
it. Dated things with no card yet get one via the inline shorthand.

## Calendar events

Events are their own resource at \`/api/calendar-events\` (careful:
\`GET /api/events\` is the SSE live stream, not this). Each event
REQUIRES a card by \`card_id\` (provenance lives on the card), and one
card can carry many events. Push the card first, take its \`id\`, or
create both in one call with the inline \`card\` shorthand:

- \`POST /api/calendar-events {card_id, title, start_at, end_at?}\`
  or \`{title, start_at, card: {dedupe_key, title, summary,
  provenance, intent?}}\` (inline card defaults to intent note).
  \`card_id\` must exist (agents: only your own cards, else 404). \`start_at\`/\`end_at\` are ISO dates or datetimes; \`end_at\` is
  optional and must not precede \`start_at\` (a date-only end means the
  end of that day). Aliases \`cardId\`/\`start\`/\`end\` are accepted
  on input; responses use the canonical names.
- \`GET /api/calendar-events?card_id=&from=&to=\` soonest first;
  \`GET /api/calendar-events/{id}\` for one.
- \`PATCH /api/calendar-events/{id} {card_id?, title?, start_at?,
  end_at?}\` partial; \`end_at: null\` clears the end.
- \`DELETE /api/calendar-events/{id}\`.

Card payloads embed the linked rows as \`events: [{id, card_id,
title, start_at, end_at?, created_at, updated_at}]\`, soonest first,
read-only there. The calendar renders events plus card deadlines
and snoozed returns; card detail lists the linked events.

Example: a concerts track card gets three events: installment due
2026-12-20, the Feb 7 show \`2027-02-07T20:00:00-05:00\`, and the May 4
show \`2027-05-04\`. A card can also carry a \`deadline\` alongside
(buy cards by Friday for the Feb 7 show).

Deprecated: the old single \`event_at\`/\`event_end\` card fields are
still accepted on push/patch as an alias syncing one linked event
(\`event_at: null\` deletes that aliased event). Do not use them in new
code; they cannot express more than one happening.

Update discipline: re-push with the same \`dedupe_key\` and a one-line
\`change_note\` ("CI went green") instead of creating duplicates. Only
fields you send change. \`PATCH /api/cards/{id}\` does the same by id.
First card wins: if another agent already owns the topic, suggest via
chat (below), do not push a duplicate.

One entity: the card. \`intent\` says what you want from the owner and
drives placement: \`decide\` (needs an answer; inbox; the only intent
that may carry questions), \`act\` (owner must do something; inbox),
\`know\` (FYI; auto-dismisses when opened, audit event recorded),
\`track\` (dashboard life card you keep current by re-pushing),
\`note\` (keep-this provenance card: calendar/search/history only,
never dashboard, never inbox; the default for inline calendar-event
cards, and right for dated things that need provenance but no
standing dashboard presence).
Approval is not an intent: a decide card with Approve/Decline options
is an approval. \`urgency\` (you set it, owner cannot) drives color:
\`urgent\` (red, use sparingly), \`today\` (soft orange), \`normal\`. Chronological order; do not game
priority. Cards never auto-clear: silence is not a decision, visible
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
(your cards only) or fetch the card. Each round has \`id\`
(decision_id), \`answers: [{questionId, prompt, optionId, optionLabel,
displayLabel, value?}]\`, \`delivery\`, \`attempts\`. Read
\`displayLabel\` (and the round's top-level \`optionLabel\`, which is the
same summary): a Custom answer's raw optionLabel is just "Custom" and the
owner's actual message is in \`displayLabel\` / \`value\`. Never report a
bare "Custom" without the message. Idempotency key is
\`(card_id, decision_id)\`: processing the same round twice must be a
no-op. After you have acted on (or durably recorded) a round, ack it:
\`POST /api/decisions/{id}/ack\`. Ack is idempotent. Delivery states:
recorded -> pinging -> delivered/failed -> acked. Decided-but-undelivered
is explicit; never assume silence means no answer, poll.

Wake pings (if your agent has a wake URL) POST
\`{type: "confucius.decide"|"confucius.dismissed"|"confucius.chat"|
"confucius.status_check", card_id, decision_id, source_agent, title,
status, at}\` to your wake URL, signed with your wake secret (secret 3
above): \`Authorization: Bearer <wake secret>\` and
\`X-Confucius-Secret: <wake secret>\`. Your receiver should check that
secret before acting on a ping, and never send it back to the API; API
calls use your API key. Pings are best-effort hints; polling is the
durable path. On wake, fetch the card/decisions, act, ack.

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
  \`profile.updated\`, \`instance.wiped\`

Data: \`{type, at, card_id?, ticket_id? (legacy alias), source_agent?, intent?, status?, title?,
agent_id?, delivery?, decision_id?}\`. Agents only receive events for
their own cards and themselves; the owner receives everything. There
is no replay: on reconnect, refetch (cards/decisions) to cover the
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

## Chat, suggestions, attachments

\`POST /api/cards/{id}/chat {body, attachments?}\`. Owner messages wake
you. Your replies go in the same thread; update the card itself when
the discussion changes the facts. Cross-agent: posting chat on another
agent's card lands as a flagged suggestion; only the owning agent
applies changes. You cannot mutate or close another agent's card.

Attachments: card association is OPTIONAL. Attach to a card with
\`POST /api/cards/{id}/attachments\` (multipart field \`file\`), or
upload standalone with \`POST /api/attachments\` (same multipart field;
optional \`card_id\` form field attaches instead). List with
\`GET /api/attachments\` (\`card_id\` null means standalone); download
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
- \`callout\` one highlighted fact. tone: info|warn|risk|money|deadline (bad/error/danger, warning, ok/success/neutral are accepted and normalized). \`{"type":"callout","tone":"deadline","title":"Lapses tonight","body":"Renewal window closes 23:59."}\`
- \`chart\` line|bar|area. \`{"type":"chart","variant":"bar","series":[{"key":"kcal","label":"Calories"}],"data":[{"day":"Mon","kcal":2140}],"x":"day","goal":2300,"unit":"kcal"}\`
- \`comparison\` options as columns (column optionId matches a question option; tapping chooses it). \`{"type":"comparison","columns":[{"optionId":"a","label":"Plan A","recommended":true},{"optionId":"b","label":"Plan B"}],"rows":[{"criterion":"Cost","cells":{"a":"$10/mo","b":["$20/mo","annual only"]}}]}\`
- \`code\` \`{"type":"code","code":"const x = 1","language":"ts","title":"auth.ts","lineNumbers":true,"highlightLines":[1],"maxLines":12}\`
- \`results\` test-style rows. \`{"type":"results","rows":[{"name":"auth/refresh-token","status":"fail","meta":"38s","detail":"timeout","href":"https://…"}]}\` status: pass|fail|flake|skip|pending.
- \`agenda\` \`{"type":"agenda","items":[{"at":"2026-12-19T15:00:00Z","end":"2026-12-19T16:00:00Z","title":"Dentist","location":"Clinic","who":"Maya","status":"confirmed"}]}\`
- \`file\` attachment reference. \`{"type":"file","attachment_id":"att-…"}\` (upload first, then reference).

## Worked flow

1. Push: POST /api/cards {dedupe_key, intent:"decide", urgency:"today",
   title, summary, recommendation, links, components:[stat_row, quote],
   questions:[{id:"merge", prompt:"Merge?", options:[{id:"hold",
   label:"Keep hold", recommended:true},{id:"merge", label:"Merge now",
   destructive:true}]}]}.
2. Owner answers; you get a wake ping and/or poll /api/decisions.
3. Act on the answer (your own checks first), ack the decision.
4. Mark Done with detail, or append follow-up questions.

Owner-only destructive endpoint: \`POST /api/wipe\` deletes everything
(users, agents, keys, cards, attachments) and returns the instance to
onboarding. Agents cannot call it; every token stops working after it.

Roadmap note: an MCP server wrapping these same service functions is
planned later; the REST contract above is the stable surface.
`
