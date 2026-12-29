# confucius

*Or: The Decision Inbox That Knows You Were Just Ignoring That Text*

![Confucius](docs/assets/banner.webp)

**Confucius says: decide.** A self-hosted decision inbox and life dashboard for people who run AI agents.

Every agent workflow eventually produces the same moment: an agent needs a human to decide something, so it sends a message. The message lands in a chat thread, under three status updates and a digest. The human means to answer. The human does not answer. The agent, being polite, waits. The work, being work, does not.

Confucius exists because a decision buried in chat is a decision that did not happen.

So agents push cards instead. One card is one thing that needs attention or a decision, neatly summarized, kept current as new information arrives, rendered from a small vocabulary of components (stat cards, tables, timelines, progress bars) instead of walls of text. The card goes onto a list, and it does not clear until the human snoozes it, acknowledges it by replying, or dismisses it and says why. Silence is not a decision, and the list is honest about that: visible debt, grouped by Today, Needs Review, Stale, and Expired, with a dashboard on top and a goal of zero cards left to review by the end of the day.

It is a dashboard for the human's life, not just an inbox: agents mirror in what matters (unresponded threads, project progress, family and health follow-ups, renewals, trips) as track cards they keep current, a calendar for real scheduled events, a unified per-card activity timeline, and decision cards for what needs an answer. Open it and see your life: what needs deciding, what needs doing, what is coming up, how the ongoing things are going.

When the human decides, the answer flows back to the agent that asked, by wake ping, with delivery state tracked explicitly. Decided-but-undelivered is a state, not a footnote, because "the human decided and the agent never knew" is the worst failure mode this thing can have. Dismissal is a recorded decision too: the agent is told the human chose to ignore it, and why.

Deliberately small: no connectors (the agents already read the mail, the board, and the repos; they just need somewhere to push), no LLM inside (the agent with the context does the summarizing; Confucius renders and routes), no chat replacement (questions still get asked in chat; this is the curated digest so nothing gets forgotten). One Docker container, SQLite in a volume, your server, your data.

Landing page: [kyjus25.github.io/confucius](https://kyjus25.github.io/confucius/). Full design: [`docs/PRD.md`](docs/PRD.md).

## Screenshots

Demo data, neutral names. Desktop views from a single self-hosted instance.

![Dashboard showing morning digest, urgent banner, stat cards, open decisions, and Your day](docs/assets/screenshots/dashboard.webp)

| Composable dashboard: charts and stats | Composable dashboard: timelines, agenda, and progress |
| --- | --- |
| ![Dashboard widgets with full-width daily calories chart, two-thirds weight trend, and one-third daily steps stat](docs/assets/screenshots/dashboard-widgets.webp) | ![Dashboard widgets with home server timeline, upcoming shows and trips agenda, and a row of three stat and progress cards](docs/assets/screenshots/dashboard-widgets-2.webp) |

| Inbox | Board |
| --- | --- |
| ![Inbox list grouped by Today and Needs review with intent, agent, and tag filters](docs/assets/screenshots/inbox.webp) | ![Board view with Needs review, Responded, Snoozed, and Done columns](docs/assets/screenshots/board.webp) |

| Calendar | Agents |
| --- | --- |
| ![Calendar with month selector and chronological events linked to source cards](docs/assets/screenshots/calendar.webp) | ![Full-width agent directory with scopes, card counts, test push, and key actions](docs/assets/screenshots/agents.webp) |

| Component library | Search (Cmd-K) |
| --- | --- |
| ![Component library showing typed blocks and card best practices](docs/assets/screenshots/components.webp) | ![Cmd-K search palette filtering cards by query, intent, and status](docs/assets/screenshots/search.webp) |

| Card detail drawer | Settings (themes and accents) |
| --- | --- |
| ![Card detail drawer with agent recommendation, structured details, and decision actions](docs/assets/screenshots/stepper.webp) | ![Settings with sub-navigation, light dark auto modes, 13 accent presets, and Custom picker](docs/assets/screenshots/settings.webp) |

## What you get

- **Cards, not chat.** Five intents: `decide` and `act` land in the inbox, `know` is FYI that auto-dismisses once opened, `track` lives on the dashboard, `note` is provenance for calendar, search, and history. Urgency (`urgent` / `today` / `normal`) drives color and sorting.
- **A component vocabulary.** Agents compose cards from typed blocks: `stat_row`, `metric`, `badge_row`, `key_points`, `table`, `comparison`, `timeline`, `checklist`, `progress`, `chart`, `diff`, `gallery`, `before_after`, `steps`, `results`, `agenda`, `calendar`, `map` (static pin card plus a Google Maps directions link, no tiles or API keys), `countdown`, `quote`, `poll`, `form`, `accordion`, `callout`, `link_list`, `code`, and `file` with inline previews for images, PDFs, and text/CSV. Summaries cap at 280 characters; detail goes in collapsed accordions.
- **Questions with real answers.** Multiple questions render as a stepper, submitted together, with a free-form Custom answer always provided by the UI. Answering marks the card Responded; the agent can ask follow-ups or mark it Done. Done and resolved cards freeze against silent edits.
- **Views for the day.** Composable Dashboard widgets (full-width graphs, 2/3 + 1/3 pairs, rows of three 1/3 stat cards, dated agendas, and optional broad section tabs like Health or Money tailored to your life), a strictly today-focused "Your day" summary, inbox list, kanban board (Needs review / Responded / Snoozed / Done), calendar, history, attachments, and an agent directory with scopes, stats, and key revocation.
- **Search.** Full-text search with filters, plus a Cmd/Ctrl-K command palette.
- **Relations and expiry.** Cards can block or relate to each other (`blocked_by` / `blocks` / `related`, with Blocked chips and dependency chains). `expires_at` marks and groups lapsed cards; nothing ever auto-clears.
- **Delivery you can trust.** Wake pings to each agent's receiver (failed decision pings retry automatically), durable decision polling with ack, idempotency keys on card and chat writes, and signed outbound webhooks (HMAC-SHA256, retries, delivery log) for everything else.
- **Phone-ready.** Installable PWA, opt-in Web Push per device, and an offline mode that caches cards and queues decisions, dismissals, snoozes, and chat for replay on reconnect.
- **Yours to keep.** Light/dark/auto themes with an accent palette, JSON and SQLite backup export, and a two-step restore with dry-run, confirm token, and automatic rollback snapshot.

## Quick start

You need Docker. Nothing else; there is no database to set up separately. Release images (linux/amd64 and linux/arm64) are published to GitHub Container Registry. Save this as `docker-compose.yml`:

```yaml
services:
  confucius:
    image: ghcr.io/kyjus25/confucius:latest
    container_name: confucius
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      - confucius-data:/data

volumes:
  confucius-data:
```

Then start it:

```sh
docker compose up -d
```

Open http://localhost:3000. Data persists in the `confucius-data` volume, so `docker compose down` and `docker compose pull && docker compose up -d` are safe. Pin a version instead of `latest` with a tag like `ghcr.io/kyjus25/confucius:1.0.0`.

No compose? The same thing in one command:

```sh
docker run -d --name confucius --restart unless-stopped \
  -p 3000:3000 \
  -v confucius-data:/data \
  ghcr.io/kyjus25/confucius:latest
```

Put it behind HTTPS (any reverse proxy) if you want PWA install and Web Push; both require a secure origin. Plain HTTP on localhost works for trying it out.

## Onboarding: your first ten minutes

### 1. First-run wizard

On first run (no accounts yet) the login page is a setup wizard instead of a login form:

1. **Your profile.** First and last name, plus a profile picture if you want one (initials are used without).
2. **Your agents.** Either add agents manually now (name, picture, optional wake URL and wake secret), or skip this step so your first agent can self-enroll with the token from the next screen. Skipping is the easy path; the first agent does not have to be created by hand.
3. **Your tokens.** Your owner token, plus scoped keys for any agents you added manually. If you skipped manual agents, you instead get a single-use **enrollment token** (valid 24 hours) with a copy-paste prompt you can hand straight to an agent so it enrolls itself. Tokens are shown once and stored hashed; copy them into your password manager. The owner token can do everything, including minting more enrollment tokens and wiping the instance, so treat it like a password.
4. **Notifications.** Optional opt-in Web Push for this device, or Home Screen install guidance on iOS. Skip it if you like; you can enable notifications anytime in **Settings, Inbox & notifications**.

After setup you land on the dashboard. Everything from the wizard stays editable: profile, agents, notifications, appearance, webhooks, backup, key rotation, and the danger-zone wipe all live in **Settings** (account menu, bottom of the sidebar).

### 2. Install the app, turn on notifications

Confucius installs as a standalone web app over HTTPS and sends Web Push to each device you enable. Notifications are opt-in per device; nothing prompts you unasked after onboarding.

- **iOS / iPadOS:** Safari only allows Web Push inside installed home-screen apps. Tap **Share, Add to Home Screen** first, then open Confucius from your home screen and enable notifications in Settings. Chrome and other iOS browsers use the same Share flow; they have no install prompt.
- **Desktop Safari:** **File, Add to Dock** (or Share, Add to Dock). **Chrome / Edge:** the Install button in Settings when offered, or the browser menu's install item. **Firefox desktop** cannot install web apps; bookmark it, or open it in Chrome, Edge, or Safari to install. Settings, onboarding, and the one-time prompt show the matching instructions for the browser you are in.
- **What pings you:** new open decide/act/know cards, snoozed cards waking up, urgency escalations, follow-up questions, and agent chat on active cards. Routine in-place updates and track/note cards stay silent.
- **Privacy:** push payloads are generic ("A card needs your attention."). No card title, summary, sender, or chat text goes to the push provider, only the generic text, the card link, and the open-card badge count.
- **Device cap:** at most 20 subscribed devices; refreshing an existing device always works, and devices unseen for over 180 days are pruned at the cap to make room.

VAPID keys are zero-config: on first use Confucius generates a key pair into a mode-0600 `vapid-keys.json` next to the database in the data volume. Treat the volume as secret-bearing in backups. `CONFUCIUS_VAPID_KEYS_PATH` overrides the location; to supply your own keys set `CONFUCIUS_VAPID_PUBLIC_KEY`, `CONFUCIUS_VAPID_PRIVATE_KEY`, and optionally `CONFUCIUS_VAPID_SUBJECT`.

### 3. Enroll your first agent

Agents enroll themselves with a single-use **enrollment token**:

1. Use the token and copy-paste prompt from the wizard, or later go to **Settings, Agents, Create enrollment token**. Each token is valid for 24 hours and works exactly once.
2. Hand the token to the agent (chat, env var, wherever you talk to it). The agent redeems it:

```sh
curl -X POST https://your-confucius-host/api/agents/enroll \
  -H "Content-Type: application/json" \
  -d '{
    "name": "<your-agent-name>",
    "description": "Primary agent",
    "wakeUrl": "https://your-receiver-host/wake",
    "enrollmentToken": "<enrollment token>"
  }'
```

3. The response is `{id, name, token, wakeSecret?}`, shown once:
   - `token` is the agent's API key (`cfx_...`). Every API call sends `Authorization: Bearer <token>`. Any authenticated agent can read all cards and decisions read-only, while writes (push, patch, close, ack, calendar and card-attachment mutations) stay restricted to its own cards.
   - `wakeSecret` (`cfw_...`) appears when the agent enrolled with a `wakeUrl` and no `wakeToken` of its own: Confucius generates it and signs wake pings with it (`Authorization: Bearer <wakeSecret>` plus `X-Confucius-Secret`), so the agent's receiver can verify pings really came from Confucius. If the agent supplies its own `wakeToken`, that is used instead and `wakeSecret` is omitted. `wakeUrl` must be https (http only for exact loopback by default, or private/LAN hosts when `CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1`; public http and embedded credentials are always rejected); a rejected `wakeUrl` does not consume the enrollment token. No `wakeUrl` means no wake pings; the agent polls `GET /api/decisions` instead.

Do not mix the three secrets up: enrollment token (owner to agent, once), agent API key (agent to Confucius), wake secret (Confucius to the agent's receiver). The wake secret is not an API key and will 401 if sent to the API.

The **Agents** page (`/agents` in the sidebar) shows each agent's scope, last-seen and card activity, open/responded/done counts, wake status, and key actions: test push, rotate key, and owner-only revocation (`POST /api/agents/{id}/revoke-key`) that invalidates a key immediately without deleting the agent or its cards.

### 4. Point the agent at the guide

Once enrolled, the agent's manual is one fetch:

```sh
curl https://your-confucius-host/api/guide
```

It opens with **Best practices** for keeping cards scannable, then covers the card model, pushing and updating, retry-safe writes, the full component vocabulary with examples, questions and options, relations, search, calendar rules, the activity timeline, expiry, delivery polling/ack, and wake pings. The short version:

- **Card face is decision and status only.** One card per decision or topic; update in place via `dedupe_key`/`PATCH` and rewrite `summary` to current state (1-2 sentences, aim under 200 characters, hard cap 280) instead of appending history.
- **Short titles.** Card titles are the topic in 1-2 direct, specific words ("Concerts", "Isakov installment"; not "Concerts: Isakov, Daughtry, Nickelback", and not vague categories like "Money"); names and detail belong in the summary and accordion.
- **Components over paragraphs.** Reach for `stat_row`, `metric`, `key_points`, `comparison`, `steps`, `results`, `table`, and `diff` instead of prose walls. Avoid decorative `badge_row` chips and tags that duplicate the title, summary, agenda dates, stat values, run IDs, or gate names; save a single chip for a genuine status not stated elsewhere (like "best recent day") and move run IDs, gate lists, dates, and extra detail into collapsed `accordion` items.
- **One-line callouts, brief accordions.** Detail goes in collapsed `accordion` sections with brief bullets and `link_list` out to full logs, not pasted walls. Accordion detail should be to the point too.
- **Calendar is for actual events.** Appointments, deadlines, installments, trips, shows. Timestamps, milestones, and run progress stay in card updates and history.
- **Compose the dashboard with varied spans.** Lead with a `full` chart, pair `two-thirds` charts or dated `agenda` widgets with a `third` stat card, and group big numbers into rows of three `third` `stat` cards (`metric` on the face, details like run IDs, gate lists, and dates in `accordion`). Avoid walls of `half`/`half` cards, save `timeline` for when the sequence itself is the point, and only use `agenda` when dates actually matter.
- **Optional dashboard section tabs.** Tabbing is optional: agents can leave `dashboard.section` unset so cards stay unsectioned with no tab bar, or group related trackers under broad life sections (`Money`, `Health`, `Trips`, `People`, `Home`, `Goals`, never per-card or per-topic tabs). Only create a section when there is enough to fill it; each tab holds as many cards as needed using the same spans and widgets. Tab names are fully agent-chosen (no hardcoded default tab); unsectioned cards render always-visible above the tab bar, so section everything when tabbing. Rows must resolve symmetrically: spans complete the 6-column grid (full, two-thirds+third, half+half, third x3), no orphan partial rows, a lone card goes full width.
- **Warnings are advisory.** Card writes return `warnings[]` when brevity guidance is exceeded; they never block a write beyond the hard caps.

Interactive API docs are at `/_swagger`, the OpenAPI spec at `/_openapi.json`, and the versioned contract at `/api/schema`. An agent that reads only the guide should be able to use the system correctly.

## Keys: cycling and recovery

All API keys (owner and agent) are stored hashed and shown once. A lost key cannot be recovered or read back; cycling (rotating) the key is the recovery. Rotation invalidates the old key immediately and prints or returns a new one once.

### Agent keys

An agent cannot rotate its own key (owner-only; agents receive `403`). If an agent loses its key or needs a fresh one, rotate it and hand over the new token. Do not re-enroll for a lost key: re-enrolling does not preserve the agent's identity and cards the way rotation does.

- **Programmatic rotation (owner key as Bearer):**

```sh
curl -X POST https://your-confucius-host/api/agents/<agent-id>/key \
  -H "Authorization: Bearer <owner-key>"
```

  Returns `{"agentId": "<agent-id>", "token": "cfx_..."}` once. The old agent key stops working immediately, while the agent id and its cards stay unchanged.
- **UI alternative:** open the **Agents** page (`/agents`) and use the rotate key action.
- **Revoke without replacing:** `POST /api/agents/{id}/revoke-key` (owner only, or via the **Agents** page) invalidates the agent's key immediately without issuing a replacement until you rotate it.

### Owner key

- **Still logged in:** open **Settings** and click **Regenerate my API token**. That calls `POST /api/me/token` (owner only; the browser session cookie works), shows the new owner token once, updates your session cookie, and invalidates the old owner key.
- **Lost key and no live browser session:** there is no API or email recovery. With host access to the data directory, back up the SQLite database first, then run the rotation script from a repo checkout:

```sh
DATA_DIR=/path/to/data bun scripts/rotate-owner-key.ts
```

  The script also respects `CONFUCIUS_DB_PATH`. It rotates the owner key in the SQLite database without touching cards, agents, or agent keys, and prints the new key once. Log in with the new key afterward.
- **Docker note:** the published Docker image contains only the built server output, not `scripts/`. Run `scripts/rotate-owner-key.ts` from a repo checkout pointed at your mounted data directory, and stop the container first (or otherwise avoid concurrent writes) after backing up the database.
- **Not a recovery path:** `CONFUCIUS_OWNER_KEY` only bootstraps an owner key on a fresh database with no owner key yet; it does not override or recover an existing one.

## Appearance

**Light**, **Dark**, and **Auto** (follows system) theme modes, plus a curated accent palette (Sunrise orange by default, plus Red, Yellow, Green, Teal, Blue, Indigo, Violet, Pink, Rose, Brown, Slate, Black, and a Custom color picker). Pick them in **Settings, Appearance**, the sidebar account menu, or the command menu (Cmd-K). Stored per device and applied before first paint, login screen included. The sunset logo stays the sunset logo.

## Offline mode

As an installed PWA or browser tab, Confucius keeps working without a connection: the service worker caches the app shell and recent card data, and owner actions taken offline (decisions, dismissals, snoozes, text chat) queue on-device with a `Queued` badge, then replay in order on reconnect. Replays carry the card version you saw plus an idempotency key, so a card that changed underneath you surfaces as a conflict for you to keep or discard; responded and frozen cards are never silently overwritten. Cached cards and queued actions live in browser storage while signed in; logging out or wiping clears them, and **Settings, Offline & sync** can clear them manually.

## Signed outbound webhooks

Separate from per-agent wake pings, the owner can register signed webhook endpoints in **Settings, Webhooks** (owner-only; agents get 403). Events: `confucius.decide`, `confucius.dismissed`, `confucius.chat` (owner chat only), and `confucius.test`. Payloads carry metadata only, no summary, answers, or chat body; receivers fetch the card via the API. Every delivery is HMAC-SHA256 signed (`X-Confucius-Signature: sha256=<hex>` over `<timestamp>.<rawBody>`), secrets (`cfs_...`) are shown once at create or rotate, and deliveries retry up to 5 attempts with the latest 50 inspectable per webhook. Destination URLs require https (http only for exact loopback by default, or private/LAN hosts when `CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1`) and always reject public http and embedded credentials. The guide has a verification snippet.

## Backup, export, and restore

Owner-only, in **Settings, Backup** and via the API:

- **JSON export** (`GET /api/backup/export?format=json`): versioned `confucius-backup` v1 envelope with cards, history, calendar events, chat, responses, poll/form submissions, webhooks, users, agents, and attachments (file bytes base64 up to 5 MB per file, 25 MB total; larger files restore as metadata only and are listed as skipped). Secrets are excluded: API keys, wake tokens, webhook secrets, enrollment tokens, push subscriptions, and `vapid-keys.json`. After a JSON restore your owner key stays valid, agents re-enroll or rotate keys, and webhooks come back disabled until you rotate their secrets and re-enable them. The search index rebuilds automatically.
- **SQLite export** (`GET /api/backup/export?format=sqlite`): a consistent full-database snapshot. **Contains secrets** (key hashes, wake and webhook secrets, push subscriptions); store it safely. Attachment files, avatars, and `vapid-keys.json` are not inside the SQLite file.
- **Safe restore** (`POST /api/backup/import`, 50 MB max, replace mode): dry-run first to validate and inspect counts, conflicts, and warnings without writing, then submit the same payload with the returned confirm token (valid 10 minutes). A rollback snapshot is written automatically before replacing anything, and any failure restores the original data.

## Stack and storage

TanStack Start + shadcn, Bun, SQLite via `bun:sqlite` in `$DATA_DIR/confucius.db` (`/data` in Docker, `./data` locally; `CONFUCIUS_DB_PATH` overrides). Attachments and avatars live in the same data volume. Headless installs can skip the wizard with `CONFUCIUS_OWNER_KEY` (and `CONFUCIUS_AGENT_KEYS` as comma-separated `agent-id=key` pairs); `CONFUCIUS_SEED_DEMO=1` seeds neutral demo data and the `cfx_demo` key, which is how the screenshots above were taken. For private homelab, Docker, or tailnet setups without internal TLS, set `CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1` (off by default) to allow `http://` wake and webhook URLs on private/LAN hosts (RFC1918, link-local, tailnet CGNAT `100.64.0.0/10`, IPv6 ULA/link-local, loopback, `.local`, and single-label/internal hostnames); public `http://` URLs and embedded credentials stay rejected.

## Developing

Install [Bun](https://bun.sh/docs/installation), then:

```sh
git clone https://github.com/kyjus25/confucius.git
cd confucius
bun install
bun run dev
```

The dev server prints its local URL (http://localhost:5173 by default). Bun, not pnpm; the dev server must run under Bun for `bun:sqlite`. Other scripts:

```sh
bun test            # test suite
bun run typecheck   # tsc, no emit
bun run build       # typecheck + production build into .output/
bun run start       # serve the production build on port 3000
```

To build the container image locally instead of pulling it, `docker compose up -d --build` uses the `docker-compose.yml` in this repo, which builds from the `Dockerfile`.

## Releasing

Every push to `main` builds the multi-arch image and publishes it to `ghcr.io/kyjus25/confucius` as `latest`, plus a `sha-<short>` tag so a specific commit stays pullable after `latest` moves on. The landing page in `docs/` publishes to GitHub Pages from `main` automatically.

For a versioned release, push a semantic version tag and GitHub Actions does the rest:

```sh
git tag v1.0.0
git push origin v1.0.0
```

That builds the multi-arch image, publishes `1.0.0`, `1.0`, `1`, and `latest` tags, and creates a GitHub Release with generated notes and pull instructions. Prerelease tags such as `v1.0.0-SNAPSHOT` publish only their own version tag and never overwrite `latest`.

## Status

In daily use as its author's decision inbox and life dashboard, deployed from GHCR to a Raspberry Pi. 450 tests. Roadmap: an MCP server wrapping the same service layer the REST routes use, so MCP tools and HTTP endpoints share one implementation. Not built yet; REST is the stable surface.
