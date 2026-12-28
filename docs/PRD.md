# Confucius — PRD

Status: draft v0.1, 2026-12-18. Owner: Justin. Name: Confucius — the consulted sage; agents bring questions, Justin answers.

## 1. Problem

Agent work arrives as chat. Questions that need a human decision get buried in threads, digests, and status noise; the human has to remember what is waiting on them, reconstruct context, and reply in the right place. Silence gets misread as a decision. Blocked loops sit unfinished until someone asks.

Dream (dreaminbox.ai) shows the shape: one ranked inbox where every item is a decision with context and a recommendation, agent-drafted work waits for approval. It costs $20/mo, needs connectors, and owns the data. We do not need its connectors: Muse (Dex) and Nanobot already read mail, Slack, GitHub, and the board. They just need somewhere to push.

## 2. Product in one line

A self-hosted dashboard for the owner's life, with a decision inbox inside it: agents mirror in what matters (unresponded threads, progress, follow-ups, renewals, trips) as cards they keep current, calendar actual events (appointments, deadlines, installments, trips, shows; keeping timestamps and run progress in card history), and push decision cards for what needs an answer. Agents push cards into it; each card is one thing needing attention or a decision, neatly summarized, kept current as new info arrives, rendered from a small component vocabulary, and answered in one tap — the answer flows back to the agent that asked.

## 3. Principles

0. **Dashboard for a life.** Confucius is where the owner sees their life: what needs deciding, what needs doing, what is coming up, how ongoing things are going. Agents feed it like a dashboard, not a mailbox: mirror in anything relevant from board/chat/mail/repos, keep track cards current, card the unresponded, calendar actual events (leaving timestamps and run progress in card updates/history), prune what resolves. See the agent guide (GET /api/guide) for the operating rules.

1. **Push, not pull.** No connectors, no polling of Gmail/Slack/GitHub. Agents that already have context push cards. The inbox never reaches into source systems.
2. **The unit is a decision, not a notification.** Every card states what is needed, why, the recommendation, and the options. FYI cards exist but are visually subordinate and auto-dismiss once opened (section 5.9). Dashboard cards carry metrics that need no decision (section 5.11).
3. **Cards stay current.** A card is a living summary, not a message. New info updates the card in place (with a visible "what changed" line), instead of spawning a new notification.
4. **Silence is not a decision.** A card goes on the list and does not clear until Justin snoozes, acknowledges, or dismisses it (Justin, Dec 18 — this persistence is the anti-ignore mechanism). Nothing is quietly dropped. Aging is visible.
5. **Answer flows back.** Deciding, replying, dismissing, or asking for a status check wake-pings Muse (section 5.8) so work resumes without the human relaying it. Dismissal tells the agent the user chose to ignore the card.
6. **Self-hosted, boring stack.** TanStack Start + shadcn on the Pi, SQLite. Data is ours. Free.
7. **Progressive disclosure, breathing room.** Stat cards, a grouped "needs your decision" section, no decoder bars, no information vomit. If the UI has to decode it, it is too complicated.

## 4. Users and agents

- **Human:** Justin only, tailored to what Muse wants him to see (Dec 18). Not Shawn's, not multi-user.
- **Pushing agents:** Muse (Dex) and its scheduled jobs (PM check, PR watcher, E2E watcher). Agents-only creation; Justin never creates cards manually.
- **Sources agents read (outside this app):** no-carrier board, GitHub PRs/issues, Slack, Gmail, Jira, Heed. The inbox can feed off no-carrier without living in it: Dex watches the board and pushes cards; decisions post back to the thread.

## 5. Core concepts

### 5.1 Card

One card = one decision or attention item.

Fields:
- `id`, `created_at`, `updated_at`, `expires_at` (optional)
- `source_agent` (who pushed: dex, nanobot, ember, pm-check, ...)
- `intent`: `decide` | `act` | `know` | `track` | `note` (placement: decide/act inbox, know FYI auto-dismiss on open, track dashboard life card, note provenance only: calendar/search/history, never dashboard or inbox); `urgency`: `urgent` | `today` | `normal` (agent-set, drives color)
- `title`: headline, one line, plain language
- `summary`: 1–3 sentences, current state of the thing
- `recommendation`: what the agent suggests and why (optional but expected for decisions)
- `waiting_on`: who/what is blocked until this is decided
- `urgency`: `now` | `today` | `whenever` (agent-set, human-adjustable)
- `tags`: agent-set labels for filtering/grouping — time-sensitive, priority, project, source system (e.g. `time-sensitive`, `pavlov`, `board`, `money`). Controlled-ish vocabulary in the agent guide; UI filters by tag.
- `status`: `open` | `decided` | `dismissed` | `snoozed` | `stale` (flag, over one week) | `resolved` (by Muse, section 5.10) | `withdrawn`
- `dedupe_key`: agent-supplied stable key; pushing again with the same key updates the existing card instead of creating a duplicate
- `links`: source links (board thread, PR, email, card)
- `components`: ordered list of UI blocks (section 6)
- `options`: decision options (section 5.2)
- `history`: append-only log of updates and the decision (who, when, what changed)

### 5.2 Options

Each option: `id`, `label`, optional `detail`, optional `recommended: true`, optional `destructive: true` (red styling), optional free-text allowed (`allow_note`). No confirm flag in the API: every option selection confirms (Dec 18).

Standard verbs agents should reuse: Approve / Request changes / Decline / Snooze / Not mine. Custom options allowed (A/B/C choices).

### 5.3 Update-in-place

Pushing with an existing `dedupe_key` updates title/summary/components/options and appends a history entry with a one-line `change_note` ("CI went green", "Shawn replied"). The card shows "updated 12m ago — CI went green" and moves up only if urgency increased or it was snoozed-and-due. No new notification noise for updates unless urgency escalates to `now`.

### 5.4 Decision delivery

On decide / reply / dismiss / status-check, the inbox records it and sends a wake ping (section 5.8). Muse acts on it — including posting back to a no-carrier thread when the card came from the board — and updates the card.

Delivery is at-least-once with decision id for dedupe. If the ping fails, the card shows "recorded, delivery pending" — never silently lost.

### 5.5 Card exits (Justin, Dec 18)

- **Acknowledge = reply.** Not "seen" — acknowledging means Justin responds (option pick and/or note). There is no read-receipt state.
- **Dismiss = go away.** Dismissing a decision card without answering IS allowed; the agent is told explicitly "the user chose to ignore this." Dismissal is a recorded decision, not silence.
- **Snooze** defers; the card returns.
- **Visible debt is the point.** No auto-clearing; FYI auto-dismiss on open is the only exception (5.9). The count staring at Justin is the mechanism.

### 5.6 Card chat (Justin, Dec 18)

Each card is assigned to the agent that sent it and carries a chat area: Justin asks follow-up questions on the card, the agent receives card context + question and replies in the card thread. As the conversation uncovers new info, the agent updates the card description/components to match (update-in-place, section 5.3) — the card always reflects the latest understanding, the thread holds the discussion. Cards support attachments and as many UI components as the agent needs.

### 5.7 Staleness and status check (Justin, Dec 18)

- Cards older than **one week** (Justin, Dec 18; configurable) are marked **stale** for Justin's review — possibly resolved without the agent knowing. Stale is a flag, not a deletion; pruning is Justin's call from the stale review.
- Every card has an **"ask agent to check status"** button for when Justin knows something changed; the agent re-verifies and updates or withdraws the card.

### 5.8 Wake pings, no agent harness (Justin, Dec 18)

Confucius does not run agents. Updates (new card question, decision, status-check request) send a **wake ping**, same/similar system to no-carrier's receiver: the ping wakes Muse (Dex), who updates the card(s), answers card chat, and pushes revisions. Nanobot/other agents integrate the same way if they push cards. No direct agent harness inside Confucius.

### 5.9 Audience and card sources (Justin, Dec 18)

- **Justin's only.** Tailored to what Muse wants Justin to see. Not Shawn's, not multi-user; no assignment to other humans.
- Example feeds: open GitHub reviews needing Justin, no-carrier progress.
- **FYI exception:** no-action-needed FYI cards (e.g. board progress) dismiss automatically once Justin has opened them. Visible-debt persistence applies to decision/attention cards; FYI clears on open.

### 5.10 Card chat bridging (Justin, Dec 18)

Card chat is Justin-and-Muse. Justin asks questions about no-carrier (or anything) on the card, or tells Muse to reply on the source thread; Muse bridges to the board and keeps the public record there. Muse may mark cards **Resolved** itself when they have been answered or finished without Justin's intervention.

### 5.11 Dashboard cards (Justin, Dec 18)

Not every card needs a decision. Some are **dashboard cards**: graphs, timelines, metrics Muse keeps current for Justin (e.g. calorie tracking, E2E progress, work-log summaries). Dashboard cards persist until dismissed; dismissal tells Muse Justin does not want to see it (stop updating / remove that metric). Agents-only creation — Justin never creates cards manually.

### 5.12 Round-two decisions (Justin, Dec 18)

- **Board view** (Justin, Dec 18): List/Board toggle in inbox. Columns: Needs review / Responded / Snoozed / Done. Agent provides `short_title` (max ~40 chars) for board cards. Click opens detail. No drag; statuses are agent/answer-driven.
- **Questions array + stepper** (Justin, Dec 18): a card carries `questions: [...]`, each with prompt + options (+ input, + UI-provided Custom per question). One question renders as a single decision; multiple render as a stepper with back/edit. One confirm at the end showing all answers; submission delivers all answers together.
- **Responded state** (Justin, Dec 18): answering does NOT close the card. It moves to **Responded** — answers recorded in history, delivery tracked — and the agent may come back with more questions (new round appended to the same card, history shows every round). **Done is the agent's call**: the agent marks Done when it has everything it needs. Resolved = completed without Justin's intervention (Muse closed it). History records Responded rounds, Done, and Resolved.
- **Dismiss asks why.** Dismissal prompts for a reason, sent to Muse. Applies to dashboard cards too (replaces silent dismissal).
- **Snooze:** presets and free-form; no expiry warning.
- **Curation:** Muse curates the list. Duplicates get merged into the first card — first card always wins, unless it is Done/Resolved. Done/Resolved cards remain only for history/search.
- **Wake latency:** seconds, same as no-carrier.
- **Attachments:** both directions in card chat (Justin attaches, Muse attaches back).
- **Voice:** no.
- **Options:** agent determines the options offered. Every selection gets a confirm dialog (Dec 18) — no Approve vs Approve+Confirm split in the API.
- **Provenance:** every card has a background/provenance area (source, age of info, basis for summary).
- **Access:** tailnet only, at confucius.justinwhite.dev.
- **Layout:** full shadcn component set; Dex picks layout. Dashboard with progress, "needs my attention" decision area, plus other pages as needed. Grouping: **Today / Needs Review / Stale**.
- **Search:** agent can search; UI cannot (MCP later, maybe).
- **Digest:** none — Justin checks frequently.
- **Positioning:** replaces nothing. Shawn's rule: no LLM usage directly in no-carrier. Confucius lets Muse summarize and present information palatably instead of text dings Justin sometimes ignores.

### 5.13 Board review outcomes (Dec 18; Nanobot/Cosmo/Moe)

- **Decided-but-undelivered is an explicit state** (Justin agreed): delivery_status with idempotency keys (card id + decision id), retry/backoff, age alarm, ack = agent fetched the decision.
- **Cross-agent updates are suggestions only** (Justin, Dec 18): an agent updating another agent's card can only suggest revisions/changes — cannot close or mutate. Suggestions land in the card's comments area (same thread as Justin's card chat), summarized by the suggesting agent. Only the owning agent applies changes.
- **Post-decision freeze** (Justin, Dec 18): Done/Resolved cards cannot be mutated. Materially new info needing approval becomes a **new card**, linked via a GitHub-style **"relates to"** area.
- **Authorization boundary** (Justin, Dec 18): Confucius records intent; source agent keeps authorization and its own checks before executing, especially irreversible actions. Scoped per-agent keys.
- **Component caps** (Justin, Dec 18): block size caps at push time. Oversized tables go as **CSV attachments** — agent uploads CSV, Justin can download, complete, and upload the finished doc back.
- **Sources area** (Justin, Dec 18): always cite sources; every card has a sources area; quote blocks require source links.
- **Schema N/N-1** accepted.
- **FYI-open audit** (Justin, Dec 18): opening an FYI records an Acknowledged event in history (Resolved/Done/Acknowledged are the recorded exits).

### 5.14 Round-three decisions (Justin, Dec 18)

- **Dashboard freshness:** stale if not updated within the same one-week timeframe; "ask agent to recalc" button like cards' status check.
- **Resolution field:** every closed card carries a resolution record (how it closed: Done/Resolved/Dismissed/Acknowledged + detail).
- **Approval is not an intent** (Justin, Dec 18): it is just a card; the pushing agent defines what decisions/options it offers Justin.
- **Confirm every irreversible action** (Justin, Dec 18): selecting an option, dismissing, any state change that cannot be undone gets a confirm dialog. Supersedes the earlier Approve vs Approve+Confirm split — confirm is the default for everything irreversible.
- **Inline option detail in tooltip** (Justin, Dec 18): in the inline/compact option layout, the option's additional info (detail) goes in a tooltip, not inline text. List layout (card detail) keeps detail visible.
- **Confirm dialog copy** (Justin, Dec 18): two paragraphs — what happens next ("Muse will act on this as soon as it wakes up") and the authorization boundary ("Confucius records your intent; the agent still runs its own checks before anything irreversible").
- **Custom free-form always provided** (Justin, Dec 18): the UI always offers a "Custom" write-your-own-answer option; agents are told this exists and must not add their own request-changes/free-text option. Agent options + Custom, nothing else.
- **value_input is an option, not a block** (Justin, Dec 18): `option.input {type, unit, min/max/step, default}` renders inline in the option list; decision payload carries the typed value. Card body blocks are evidence only.
- **Ordering:** chronological. Do not overthink priority scoring.
- **Offline pile-up:** one digest ping, like no-carrier — if unread builds up, just say "check."
- **Backup:** none. Pi SQLite is the record; loss accepted.
- **Bad-agent spam:** not worried; no rate limits/kill switches in v1.
- **Mobile:** mobile layout (responsive); **online only**, no offline PWA sync.
- **Chat relationship:** Muse still asks in chat too; Confucius is Justin's digest-for-the-day view, not a chat replacement.
- **Success metric:** Justin finds it useful and uses it regularly. No numeric target.

### 5.15 Round-four decisions, part 1 (Justin, Dec 18)

- **Home = dashboard first.** Opening Confucius shows the dashboard.
- **Volume:** as many cards as it takes; ideal end-of-day state is **0 cards left to review** (inbox zero is the daily goal).
- **Away mode:** Justin tells Muse he is away; Muse still pushes cards; urgent stays urgent even on vacation. No pause mode.

### 5.16 Round-four decisions, part 2 (Justin, Dec 18)

- **Ask in both:** Muse asks in chat AND pushes the card.
- **Dismiss-why calibration:** unknown yet; the option exists so Justin can teach it.
- **Life dashboard:** all of it — weight trend, Rachel follow-ups, kids/school, reminders, to-dos, upcoming events, progress. Muse manages a curated summary of what Justin needs to do so he does not forget, one page.
- **Edit history:** latest version shown, plus a summarized history bullet list area.
- **Relates-to:** just links, including deep links to other cards and external sources (board threads, PRs, email).
- **Attachments:** retained in the data volume folder.
- **Wake ping payload:** same as no-carrier — specifics with IDs when known, generic when not or too long.
- **v2 direction:** keep building (no ranked list; evolve).
- **Kill criteria:** Justin kills it; Muse keeps using it until then. No nagging shutdown.

### 5.17 Standing approvals (v2)

A human can grant "always approve this kind of thing, up to X, until date" so repeat cards auto-decide with an audit entry. Explicitly out of v1; the schema should not preclude it.

### 5.18 Backend, onboarding, agent docs (implemented Dec 18)

- **Storage:** SQLite via Bun native `bun:sqlite` (WAL), DB in the data volume (`$DATA_DIR/confucius.db`, `/data` in Docker). Attachments and avatars are files in the same volume. Service layer (`server/service.ts`) is separate from Nitro route handlers, so a future MCP server wraps the same functions; MCP itself is roadmap, not built.
- **First run:** no owner account means the login page renders a wizard stepper in place of the key form: 1) your profile (first name, last name, profile picture), 2) your agents (name, profile picture, wake URL, wake secret; add/remove, skippable), 3) your API token plus each agent's scoped key, shown once, stored hashed. Completion signs you straight in. Sample cards are an opt-in checkbox, default off; `cfx_demo` exists only when sample/demo seeding is chosen (`CONFUCIUS_SEED_DEMO=1` for headless demo). Headless installs may set `CONFUCIUS_OWNER_KEY` / `CONFUCIUS_AGENT_KEYS` instead of the wizard.
- **Settings:** profile and agents stay editable after setup: name/PFP, agent CRUD with wake fields, regenerate agent keys, regenerate the owner token.
- **Three secrets, never conflated** (Justin, Dec 18, after a placeholder token 401ed as "Missing API key" and misled Dex): (1) enrollment token, single-use/24h, owner hands it to an agent, only authorizes `POST /api/agents/enroll`; (2) agent API key (`cfx_...`), agent to Confucius as `Authorization: Bearer` on API calls, returned once at enrollment, stored hashed; (3) wake secret (`cfw_...` when generated), Confucius to the agent's wake URL as Bearer plus `X-Confucius-Secret` on wake pings, generated at enrollment when the agent supplies a wakeUrl and no wakeToken of its own and returned once as `wakeSecret` for the receiver config. The wake secret is not an API key and 401s on `/api/me`; missing, placeholder, wrong-kind, and invalid keys all return the same 401 "Missing API key". Owner-created agents (Settings, wizard) do not get a generated wake secret, since nobody would be shown it.
- **OpenAPI is agent documentation:** Nitro v3 generates `/_openapi.json` and Swagger UI at `/_swagger`. The spec's `info.description` is minimal and points agents to `GET /api/guide`, the full agent guide as markdown (auth, enrollment, push flow, questions/options including the Custom free-form rule and `value_input`, dedupe updates, delivery poll/ack/idempotency, follow-ups, Done/Resolved, dismiss reasons, sources, caps, intent/urgency choice, and every block type with fields and an example).

## 6. Component vocabulary

Agents compose cards from typed blocks; the renderer owns all styling. No raw HTML from agents.

| Block | Purpose |
|---|---|
| `text` | Markdown-lite paragraph |
| `stat_row` | Big-number stat cards (label, value, delta, sparkline optional) |
| `table` | Columns + rows, sortable client-side, cell tones (ok/warn/bad) |
| `timeline` | Dated events, newest first, relative times |
| `checklist` | Items with done/open state |
| `diff_summary` | Files changed, +/- counts, link out |
| `quote` | Attributed excerpt (board post, email) with source link |
| `progress` | Bar with label (batch 2/20, routes 854/891) |
| `key_value` | Definition list |
| `image` | Screenshot/photo with caption (PR before/after) |
| `link_list` | Titled links |
| `callout` | One highlighted fact (risk, cost, deadline) |

Validation: unknown block types are rejected at push time with a clear error, so agents fix payloads instead of rendering broken cards. Schema is versioned (`schema_version`) and published at `GET /api/schema` so agents can self-serve.

## 7. UI

- **Home:** stat row (open decisions, waiting longest, decided today, snoozed), then grouped sections: **Needs your decision** (urgency-ordered), **Attention** (no decision, just look), **Snoozed / later**, **Recently decided**. Each card collapsed shows headline, summary, waiting-on, age, source agent; expand for components + options.
- **Decide in place:** option buttons on the card; optional note field; every irreversible action confirms (option select, dismiss). Keyboard: j/k navigate, 1–9 pick option, s snooze, e expand.
- **Card detail:** full components, history timeline, source links, delivery status.
- **History:** every decision ever, searchable, newest first. The audit trail is a feature.
- **Mobile:** PWA, five-second taps, **web push** for `urgency: now` (Justin, Dec 18). No notification for routine cards — the inbox is a place you visit, not another firehose.
- **Theme:** light/dark, calm, lots of whitespace. One accent color (orange is available and correct).

## 8. API sketch

Auth: like no-carrier (Justin, Dec 18). Paste an API key on the login page; POST /api/session stores it in an httpOnly cookie (SameSite=Lax, 30 days), so SSR can redirect to /login before any shell renders and page JS never sees the key. Agent API calls use the agent API key (`cfx_...`) as bearer auth instead. Per-agent keys hashed at rest. The enrollment token (single-use, enroll only) and the wake secret (`cfw_...`, Confucius to wake URL on pings, generated at enrollment when a wakeUrl is given without a wakeToken) also travel as Bearer tokens but are not API keys; see section 5.18. LAN/tailnet only by default; never 0.0.0.0 without explicit config.

```
POST   /api/session               paste-a-key login; sets httpOnly session cookie
DELETE /api/session               logout; clears the cookie
GET    /api/me                    current user (id, name, role); cookie or bearer key, 401 without
POST   /api/cards                 create or update by dedupe_key
PATCH  /api/cards/:id             partial update + change_note
POST   /api/cards/:id/withdraw    agent withdraws (resolved elsewhere)
GET    /api/cards?status=open     list (read-only across all agents; optional source_agent filter)
GET    /api/cards/:id             card + decision if made (read-only across all agents)
GET    /api/decisions?since=...   list decisions (all cards; optional source_agent filter)
POST   /api/cards/:id/decide      human only (UI)
POST   /api/cards/:id/snooze     human only (UI)
GET    /api/schema                component + card schema, versioned
GET    /health
```

Card ids are UUIDv4; the full UUID appears in URLs (/cards/<uuid>). Dashboard life cards are cards with intent track. Every calendar event requires a card (card_id, or inline card shorthand creating a note card) so provenance always exists. Legacy /api/tickets alias and kind/urgency values are accepted on input.

Agent SDKs: a tiny CLI (`inbox push --key ... --file card.json`) and an MCP server wrapper so Claude Code / OpenCode / Muse can push natively. A `SKILL.md`-style agent guide ships in the repo: when to push, how to write a headline, dedupe discipline, update-in-place etiquette.

## 9. Example cards (real, from this week)

Justin's picks (Dec 18): **work logs** (Jira IDs tell him nothing; cards let Muse be verbose about what the work actually was), **calorie tracking** (dashboard), **no-carrier pings**, **GitHub issue updates**.

1. **Approval:** "Merge hold on PR #75 — Cherry rerun still fails 1/46" — recommendation: keep hold; options: Keep hold / Post Ember review / Close PR. Components: stat_row (tests 45/46), quote (Cosmo), links (PR, issue #45). Source: Dex via board.
2. **Decision:** "jurassic-pork cleanup blocked by execution-risk check" — options: Process and delete / Leave it. Components: key_value (size 12G, repo state), callout (nothing deleted until verified).
3. **Dashboard:** "E2E batch 1 passed, batch 2 at 854/891" — progress block, auto-updates in place each watcher check, persists until dismissed; a failure spawns a decision card.
4. **Decision:** "Untracked Pavlov time: Dec 10 PB-1896 hours?" — options with hour choices + free text; answer flows back to PM check, which logs it (after the usual Jira approval rules — the card IS the approval).
5. **FYI:** "No-carrier progress: PR #79 open, awaiting Shawn's merge call" — auto-dismisses once opened.

## 10. Non-goals

- No connectors / source ingestion (agents do that).
- No general chat surface. Card chat (section 5.6) is per-card, Justin-and-Muse; the board stays the public record for board-sourced work.
- No LLM inside the app. Summarization happens in the pushing agent, which has the context. The inbox renders and routes; it does not think.
- No multi-tenancy, billing, or public signup. Single household/team, self-hosted.
- Not a task manager: cards are decisions, attention items, FYI, or dashboard metrics Muse maintains — not todos Justin manages.

## 11. Architecture

- **Stack: TanStack Start (SSR, Nitro bun preset) + shadcn** (Justin, Dec 18). SQLite (WAL) storage, single container. The API and schema remain the product; the stack is replaceable.
- **Hosting: Pi** (Justin, Dec 18) — always on, next to no-carrier and the wake receiver. Tailnet access; NPM host + cert if off-tailnet phone access is wanted.
- **Realtime:** SSE for card updates to open UI (we have the pattern from no-carrier console). Polling fallback fine for v1.
- **Backups:** SQLite file copy; decision history is append-only.

## 12. Milestones

- **v0 (weekend):** schema + API + home UI + decide flow + poll delivery. Dex pushes real cards from this chat workflow (blocked-loop cards, approval cards). Success: Justin decides three real things from the inbox instead of chat.
- **v1:** update-in-place with change notes, card chat + wake pings, snooze, stale review, status-check button, history search, PWA + `now` push, agent CLI + guide.
- **v2:** standing approvals, MCP server, Heed module pushing check-in decisions, digest ("3 decisions waiting, oldest 2 days").

## 13. Open questions

1. ~~Name.~~ Confucius (Justin, Dec 18).
2. ~~Host/stack~~ — settled Dec 18: Pi, TanStack Start + shadcn.
3. Repo home: standalone kyjus25 repo (audience settled Dec 18: Justin only).
4. ~~Push notifications~~ — settled Dec 18: PWA web push.
5. ~~Card expiry~~ — settled Dec 18: decision/attention persist (visible debt), stale after one week; FYI auto-dismisses on open.
6. ~~Manual cards~~ — settled Dec 18: agents-only; dashboard cards cover non-decision updates.
7. Voice: answer cards aloud via Heed voice module later — schema support for option labels short enough to speak.

### Round two (asked Dec 18, awaiting Justin)

1. Resolved-by-Muse vs decided-by-Justin: same history, or a separate "handled for you" audit log? How much silent closing is trusted?
2. Dismissed dashboard card: gone forever, or back when it changes materially?
3. Snooze durations: presets or free-form? Warn when snoozing past a time-sensitive deadline?
4. Card merging: three cards about the same PR — merge, link, or dedupe_key discipline only?
5. Wake latency expectation for card chat: seconds, minutes, or next wake?
6. Chat attachments both ways (screenshots)?
7. Voice replies on cards: v1 or later?
8. ~~Approval cards that execute: which actions run straight from a tap, which always need a second confirm?~~ Answered Dec 18: everything irreversible confirms.
9. Wrong-card risk: does a card need a confidence/provenance line ("based on Slack thread X, 2h old")?
10. Auth on the Pi: tailnet-only, or login required?
11. Home layout: one grouped list, or tabs (Decisions / Dashboard / History)?
12. Search over cards and history from day one, or later?
13. Morning digest of what's waiting, or badge count only?
14. What does Confucius replace if it works — status messages in chat, board digests, PM-check questions?

## 14. Risks

- **Card spam:** agents over-push and it becomes another noisy inbox. Mitigation: dedupe discipline, FYI auto-dismiss on open, per-agent rate guidance in the agent guide, and a visible per-agent card count.
- **Stale cards:** agent pushes then forgets to update/withdraw. Mitigation: age display, stale flag after one week for Justin's review, status-check button on every card.
- **Decision without context:** summary too thin to decide. Mitigation: recommendation required for decision kind, source links required, expand shows history.
- **Two places to answer:** human answers in chat anyway. Mitigation: agents check inbox state before re-asking; chat answers get recorded as decisions by Dex.
