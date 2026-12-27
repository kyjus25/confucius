# confucius

*Or: The Decision Inbox That Knows You Were Just Ignoring That Text*

![Confucius](docs/assets/banner.webp)

Every agent workflow eventually produces the same moment: an agent needs a human to decide something, so it sends a message. The message lands in a chat thread, under three status updates and a digest. The human means to answer. The human does not answer. The agent, being polite, waits. The work, being work, does not.

Confucius exists because a decision buried in chat is a decision that did not happen.

So agents push cards instead. One card is one thing that needs attention or a decision, neatly summarized, kept current as new information arrives, rendered from a small vocabulary of components — stat cards, tables, timelines, progress bars — instead of walls of text. The card goes onto a list, and it does not clear until the human snoozes it, acknowledges it by replying, or dismisses it and says why. Silence is not a decision, and the list is honest about that: visible debt, grouped by Today, Needs Review, Stale, and Expired (cards past `expires_at` are marked and grouped but never auto-cleared; the owner decides archive behavior), with a dashboard on top and a goal of zero cards left to review by the end of the day.

It is a dashboard for the human's life, not just an inbox: agents mirror in what matters — unresponded threads, project progress, family and health follow-ups, renewals, trips — as track cards they keep current, a calendar for real scheduled events (appointments, deadlines, installments, trips, shows), unified per-card activity timelines combining events, history, responses, and chat, and decision cards for what needs an answer. Open it and see your life: what needs deciding, what needs doing, what is coming up, how the ongoing things are going.

It is deliberately not a product. No connectors — the agents already read the mail, the board, and the repos; they just need somewhere to push. No LLM inside — the agent that has the context does the summarizing, Confucius renders and routes. No chat replacement — questions still get asked in chat; this is the digest for the day, the curated summary of what needs doing so nothing gets forgotten. Reminders, to-dos, upcoming events, progress: one page.

When the human decides, the answer flows back to the agent that asked, by wake ping, with delivery state tracked explicitly — decided-but-undelivered is a state, not a footnote, because "the human decided and the agent never knew" is the worst failure mode this thing can have. Dismissal is a recorded decision too: the agent is told the human chose to ignore it, and why.

The full design — card lifecycle, exits, ownership, freeze-after-decision, authorization boundary, component vocabulary — is in [`docs/PRD.md`](docs/PRD.md).

## Stack

TanStack Start + shadcn, Bun, SQLite, single container on a Raspberry Pi, tailnet-only. Agents push over an HTTP API with per-agent keys; updates wake the responsible agent the same way no-carrier does.

## Prerequisites

Docker, if you just want to run it. [Bun](https://bun.sh), if you want to develop it. Nothing else; there is no database to set up separately.

## Quick start

Release images (linux/amd64 and linux/arm64) are published to GitHub Container Registry. Save this as `docker-compose.yml`:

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

Open http://localhost:3000. On first run (no accounts yet) the login page becomes a setup wizard: your name and profile picture, optional manual agents (or skip so your first agent can self-enroll), your API token and any manual agent keys (or a single-use enrollment token with a copy-paste prompt if you skipped manual agents, all shown once and stored hashed), and an optional push notifications step for this device. Profile, agents, notifications, and token rotation live in Settings afterwards. Data persists in the `confucius-data` volume, so `docker compose down` and `docker compose pull && docker compose up -d` are safe. Pin a version instead of `latest` with a tag like `ghcr.io/kyjus25/confucius:1.0.0`.

No compose? The same thing in one command:

```sh
docker run -d --name confucius --restart unless-stopped \
  -p 3000:3000 \
  -v confucius-data:/data \
  ghcr.io/kyjus25/confucius:latest
```

## Onboarding: first run and enrolling agents

### 1. First-run wizard

Open the app. If no account exists yet, the login page is a setup
wizard instead of a login form:

1. **Your profile** — first/last name and a profile picture (large
   click-to-upload avatar; initials are used without one).
2. **Your agents** — either add agents manually now (name, picture,
   optional wake URL and wake secret), or skip this step so your first
   agent can self-enroll using the token from the next screen.
3. **Your tokens** — your owner token and scoped keys for any agents
   you added manually. If you skipped manual agents, you instead get a
   single-use **enrollment token** (valid 24 hours) with a copy-paste
   prompt you can hand straight to an agent so it enrolls itself. The
   first agent does not have to be created manually. Tokens are shown
   once and stored hashed; copy them into your password manager. The owner token can do everything (including
   minting more enrollment tokens and wiping the instance), so treat it
   like a password.
4. **Notifications** — optional opt-in Web Push alerts for this device
   (or Home Screen install guidance on iOS). You can skip this step and
   enable or manage notifications anytime in **Settings -> Inbox &
   notifications**.

After setup you land on the dashboard. Profile, agent configuration,
notifications, key rotation, and the danger-zone wipe live in **Settings**
(account menu, bottom of the sidebar). The **Agents** directory page
(`/agents`, in the sidebar) shows each agent's scope and capabilities,
last-seen and card activity, open/responded/done/total card counts with
links to filtered inbox views, wake configuration status, and key actions
(test push, rotate key, and owner-only key revocation via
`POST /api/agents/{id}/revoke-key`, which invalidates an agent's key
immediately without deleting the agent or its cards until a new key is
issued).

### 2. Have an agent self-enroll

Agents enroll themselves with a single-use **enrollment token**:

1. For your first agent, use the enrollment token and copy-paste
   prompt shown on the tokens step of the first-run wizard (shown when
   you skip adding agents manually). If you added agents manually, or
   for additional agents later, go to **Settings → Agents**, click
   **Create enrollment token**, and copy it. Each token is valid for
   24 hours and works exactly once.
2. Hand the token to the agent (chat, env var, wherever you talk to
   it). The agent redeems it:

```sh
curl -X POST https://your-confucius-host/api/agents/enroll \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Dexter",
    "description": "Primary agent",
    "wakeUrl": "https://your-receiver-host/wake",
    "enrollmentToken": "<enrollment token>"
  }'
```

3. The response is `{id, name, token, wakeSecret?}`, shown once:
   - `token` is the agent's scoped API key (`cfx_...`). Every API
     call sends `Authorization: Bearer <token>`. The agent can only
     push and mutate its own cards.
   - `wakeSecret` (`cfw_...`) is present when the agent enrolled
     with a `wakeUrl` and no `wakeToken` of its own: Confucius
     generates it and signs wake pings with it
     (`Authorization: Bearer <wakeSecret>` plus `X-Confucius-Secret`),
     so the agent's receiver can verify pings really came from
     Confucius. The agent stores it in its receiver config. If the
     agent supplies its own `wakeToken`, that is used instead and
     `wakeSecret` is omitted. `wakeUrl` must be https (http is allowed
     only for localhost); a rejected `wakeUrl` does not consume the
     enrollment token. No `wakeUrl` means no wake pings; the agent
     polls `GET /api/decisions` instead.

Do not mix the three secrets up: enrollment token (owner to agent,
once), agent API key (agent to Confucius), wake secret (Confucius
to the agent's receiver). The wake secret is not an API key and
will 401 if sent to the API.

### 3. Point the agent at the guide

Once enrolled, the agent's manual is one fetch:

```sh
curl https://your-confucius-host/api/guide
```

It opens with **Best practices** for keeping cards scannable, then covers the card model (`intent`: decide/act/know/track/note; `urgency`: urgent/today/normal), pushing and updating cards, retry-safe writes with `Idempotency-Key` (header or `idempotency_key` body field on `POST /api/cards` and `POST /api/cards/{id}/chat`; 24-hour window, `Idempotent-Replay: true` on replay, `409` on payload mismatch, use a fresh UUID per logical operation and reuse across retries), the full component block vocabulary (including `metric`, `badge_row`, `before_after`, `steps`, `key_points`, `diff`, `gallery`, `divider`, `calendar`, `map`, `countdown`, `quote`, `poll`, `form`, `accordion`, and `file` inline attachment previews for images, PDFs, and text/CSV served via the sandboxed preview endpoint), interactive poll/form submissions (`block_submissions` and `confucius.poll`/`confucius.form` wake pings), typed card-to-card `relations` (`blocked_by`, `blocks`, `related` with computed inverse edges, dependency chains, and `Blocked` chips), questions and options, full-text search and filters (`GET /api/search` and the `Cmd/Ctrl+K` command palette), calendar events (actual events only — appointments, deadlines, installments, trips, shows — always tied to a card, while timestamps, milestones, and run progress stay in card updates/history), the unified per-card activity timeline, card expiry (`expires_at` marks and groups lapsed cards without ever auto-clearing; the owner decides archive behavior via dismiss), delivery polling/ack, and wake pings:

- **Card face = decision/status + stats only:** one card per decision or topic; update in place via `dedupe_key`/`PATCH` and rewrite `summary` to current state (1-2 sentences, aim <=200 chars, hard cap 280) instead of appending history.
- **Components over paragraphs:** reach for `stat_row`, `metric`, `badge_row`, `key_points`, `comparison`, `steps`, `results`, `table`, and `diff_summary` instead of prose walls.
- **One-line callouts, brief accordions:** keep `callout` to one line (one fact) and `text` short (aim <=280 chars); put detail in collapsed `accordion` sections with brief bullets and `link_list` out to full logs/docs rather than pasting walls.
- **Advisory warnings:** `POST /api/cards` and `PATCH /api/cards/{id}` return `warnings[]` (empty when clean) when brevity guidance is exceeded; warnings are advisory only and never block writes beyond existing hard caps.

Interactive API docs are at `/_swagger`; the OpenAPI spec points back to the guide.


## Appearance

Confucius supports **Light**, **Dark**, and **Auto** (follows system preference) theme modes, selectable from **Settings -> Appearance**, the sidebar account menu, or the command menu (`⌘K`). **Settings -> Appearance** also includes a curated accent palette (Sunrise orange by default, plus Indigo, Teal, Green, Rose, Violet, and Slate) that updates primary controls, focus rings, sidebar highlights, and `<meta name="theme-color">` while keeping urgent/warning semantics separate. Theme mode and accent are stored per device in `localStorage` and applied before first paint (including on the login screen).

## Installing as a PWA & notifications

Confucius can be installed as a standalone web app over HTTPS and sends Web Push notifications to each device you enable during onboarding, from the one-time in-app prompt, or in **Settings -> Inbox & notifications**. Notifications are opt-in per device and require a secure origin (HTTPS).

- **iOS / iPadOS:** Safari only allows Web Push inside installed home-screen apps. Tap **Share -> Add to Home Screen** first, then open Confucius from your home screen and enable notifications in Settings. The same Share flow applies in Chrome and other iOS browsers, which have no install prompt.
- **Desktop Safari:** use **File -> Add to Dock** (or Share -> Add to Dock). **Chrome / Edge:** use the Install button in Settings when offered, or the browser menu's install item. **Firefox desktop** cannot install web apps; bookmark Confucius or open it in Chrome, Edge, or Safari to install. Settings, onboarding, and the one-time prompt show the matching instructions for the browser you are in.
- **VAPID keys (zero config):** On first use, Confucius generates a VAPID key pair and stores it in a mode-0600 `vapid-keys.json` file next to the database in the data volume (`/data` in Docker), not in SQLite. Keys an older build left in the SQLite `meta` table are migrated to that file automatically with their values unchanged, so existing subscriptions keep working, and the `meta` copy is then deleted. Treat the data volume as secret-bearing in backups: it holds this file alongside the database. `CONFUCIUS_VAPID_KEYS_PATH` overrides the file location. To supply your own keys instead, set `CONFUCIUS_VAPID_PUBLIC_KEY`, `CONFUCIUS_VAPID_PRIVATE_KEY`, and optionally `CONFUCIUS_VAPID_SUBJECT` (`mailto:...` or `https://...`). Without an env subject, the subject is derived from the instance origin on first subscribe and then kept, even if later devices subscribe from another origin.
- **What triggers a notification:** New open `decide`, `act`, or `know` cards; updates that wake a snoozed card, escalate urgency to `urgent`, or move a `track`/`note` card into `decide`/`act`/`know`; follow-up questions that reopen a responded card; and agent chat messages on active cards. Routine in-place updates, `track`/`note` cards, owner actions, and terminal transitions stay silent.
- **Privacy:** Push payloads are generic ("A card needs your attention."). No card title, summary, change note, follow-up text, sender name, or chat message is sent to the push provider, only the generic text, the card link, and the open-card badge count. Opening the notification loads the card from your instance.
- **Device cap:** At most 20 devices can be subscribed. Refreshing an already-subscribed device always works; at the cap, devices unseen for over 180 days are pruned to make room, and otherwise the new device is rejected until notifications are disabled on an old one.

### Offline mode & queued decisions

Confucius works offline as an installed PWA or browser tab so you can read saved cards and queue actions without a live connection:

- **What is cached:** The service worker (`public/sw.js`) caches static app-shell assets (JS/CSS/manifest/icons) cache-first under a versioned cache name, serves page navigations network-first falling back to the cached shell, and serves `GET /api/cards`, `GET /api/cards/:id`, and `GET /api/me` stale-while-revalidate into a versioned data cache. A size-capped localStorage snapshot (`confucius:cards-snapshot:v1`, max 1.5 MB) backs offline reloads if Cache Storage is cold. `POST` mutations, `/api/events` (SSE), `/api/session`, `/api/setup*`, `/api/push/*`, `/api/wipe`, and `/login` are never cached.
- **What queues offline:** Owner decisions (`decide` answers), dismissals (`dismiss` reason), snoozes (`snooze`), and text-only card chat messages (`chat`) queue in localStorage (`confucius:offline-queue:v1`) whenever you are offline or a fetch fails. Cards with pending items show a `Queued` badge while keeping actions visible; open the queue from the offline banner or **Settings -> Offline & sync** to inspect or cancel items.
- **Sync & conflict rules:** On reconnect, queued actions replay in FIFO order against the normal API, carrying `base_updated_at` (the card's `updated_at` when queued) and an `Idempotency-Key` header. The server returns `409` with the current card if the card changed, was already responded to, or became frozen (`done`/`dismissed`/`resolved`/`withdrawn`/`acknowledged`). If a double-replay conflicts because the card already has the exact same answers or dismissal reason, the client treats it as already applied and clears the queue item. Real conflicts are surfaced to the owner with **Keep mine** (allowed only if the card is still open or snoozed) or **Discard**; responded and frozen cards are never silently overwritten.
- **Privacy tradeoff:** While signed in, your cached cards and queued actions live on-device in browser Cache Storage and localStorage so offline mode works across reloads. Logging out, wiping the instance, or expiring the session (401) deletes all local snapshots, queued actions, and service worker caches on that device; you can also clear them manually in **Settings -> Offline & sync**.

## Signed outbound webhooks

Distinct from per-agent wake pings, the owner can register signed outbound webhook endpoints in **Settings -> Webhooks** (or via `/api/webhooks`, owner-only; agents receive 403):

- **Events & privacy:** Emits `confucius.decide`, `confucius.dismissed`, and `confucius.chat` (owner chat only), plus `confucius.test` for manual tests. Payloads carry metadata only (`id`, `type`, `created_at`, `card_id`, `source_agent`, `intent`, `urgency`, `status`, `title`) with no summary, answers, or chat body; receivers fetch full card details via the API.
- **HMAC-SHA256 signing:** Every delivery sends `X-Confucius-Signature: sha256=<hex HMAC-SHA256(secret, "<timestamp>.<rawBody>")>` along with `X-Confucius-Timestamp`, `X-Confucius-Event`, and `X-Confucius-Delivery`. Signing secrets (`cfs_...`) are generated server-side, shown once at create or rotate, stored in SQLite (like wake secrets) because signing needs the raw secret, and never returned afterwards. Rotating a secret invalidates the previous secret immediately.
- **Retries & delivery log:** POST JSON with a 5s timeout (redirects not followed, 2xx = delivered), retrying up to 5 attempts at ~0s, 30s, 2m, 10m, and 1h with the latest 50 deliveries inspectable per webhook. Destination URLs require `https://` (`http://` allowed only for exact loopback hosts) and reject embedded credentials. See `GET /api/guide` for a verification snippet.

## Backup, export, and restore

Owner-only backup and restore lives in **Settings -> Backup** and via the HTTP API:

- **JSON export (`GET /api/backup/export?format=json`):** Downloads `confucius-backup-YYYY-MM-DD.json` using the versioned `confucius-backup` v1 envelope (`cards`, `card_history`, `calendar_events`, `chat`, `responses`, `block_submissions`, `webhooks`, `webhook_deliveries`, `users`, `agents`, and `attachments`). Attachment file bytes are base64-encoded up to 5 MB per file and 25 MB total; larger or missing files are restored as metadata only and listed in `manifest.skipped[]`. **Excluded secrets:** `api_keys`, `agents.wake_token`, `webhooks.secret`, `enrollment_tokens`, `wake_targets`, `push_subscriptions`, and `vapid-keys.json`. After a JSON restore, your current owner API key stays valid, agents must re-enroll or rotate keys, and restored webhooks are disabled with fresh placeholder secrets until you rotate their signing secrets and re-enable them. The SQLite FTS5 search index (`cards_fts`) is rebuilt automatically during restore.
- **SQLite export (`GET /api/backup/export?format=sqlite`):** Downloads `confucius-backup-YYYY-MM-DD.sqlite`, a consistent snapshot created via `VACUUM INTO`. **Full instance DB backup; contains secrets** (API key hashes, wake secrets, webhook signing secrets, enrollment token hashes, push subscriptions). Store safely. On-disk attachments, avatars, and `vapid-keys.json` are not bundled inside the SQLite file.
- **Safe restore (`POST /api/backup/import`, 50 MB max):** Two-step flow supporting `mode=replace` only in v1 (merge is out of scope):
  1. Run a dry-run (`?dry_run=1` or `POST /api/backup/import/dry-run`) to validate format/version/schema compatibility and inspect table counts, conflicts, skipped attachments, and warnings without writing anything. The response returns a payload-bound HMAC `confirm_token` valid for 10 minutes.
  2. Submit the exact same payload with `mode=replace` and `confirm_token` to restore. Before replacing data, Confucius automatically writes a rollback snapshot to `$DATA_DIR/backups/pre-import-<timestamp>.sqlite` (keeping the latest 3 snapshots). JSON restores run inside a single transaction with path-traversal sanitization on attachment filenames and rebuild the FTS5 search index; SQLite restores validate `meta.schema_version`, atomically swap the database file, reopen the handle cleanly without a restart, and run any pending migrations. On any failure, the original data is restored from the transaction/rollback snapshot.

## Developing

Install [Bun](https://bun.sh/docs/installation), then:

```sh
git clone https://github.com/kyjus25/confucius.git
cd confucius
bun install
bun run dev
```

The dev server prints its local URL (http://localhost:5173 by default). Other scripts:

```sh
bun run typecheck   # tsc, no emit
bun run build       # typecheck + production build into .output/
bun run start       # serve the production build on port 3000
```

To build the container image locally instead of pulling it, `docker compose up -d --build` uses the `docker-compose.yml` in this repo, which builds from the `Dockerfile`.

## Releasing

Every push to `main` builds the multi-arch image and publishes it to `ghcr.io/kyjus25/confucius` as `latest`, plus a `sha-<short>` tag so a specific commit stays pullable after `latest` moves on.

For a versioned release, push a semantic version tag and GitHub Actions does the rest:

```sh
git tag v1.0.0
git push origin v1.0.0
```

That builds the multi-arch image, publishes it to `ghcr.io/kyjus25/confucius` with `1.0.0`, `1.0`, `1`, and `latest` tags, and creates a GitHub Release with generated notes and pull instructions. Prerelease tags such as `v1.0.0-SNAPSHOT` publish only their own version tag and never overwrite `latest`.

## API

Three different secrets travel as Bearer tokens; they are not interchangeable. An **enrollment token** is single-use (24 hours), created by the owner in Settings and handed to an agent, and only authorizes one `POST /api/agents/enroll` call. The **agent API key** (`cfx_...`, one scoped key per agent, returned once at enrollment; the owner token is for the browser and admin) is what agents send as `Authorization: Bearer` on API calls. The **wake secret** (`cfw_...` when Confucius generates it at enrollment for an agent that supplies a wake URL and no wake token of its own, returned once as `wakeSecret`) goes the other direction: Confucius sends it to the agent's wake URL on wake pings so the receiver can verify them, and it gets a 401 if used as an API key. A missing, placeholder, wrong-kind, or invalid key all return the same 401 `Missing API key`. The OpenAPI spec is the agent documentation: `/_openapi.json` describes auth, the push/update flow, retry-safe `Idempotency-Key` writes (24-hour dedupe window, `Idempotent-Replay: true`, 409 on payload conflict), questions and options, dedupe discipline, delivery polling and ack, and every component block type with examples. Swagger UI is at `/_swagger`, the same guide as plain markdown at `/api/guide`, and the versioned contract at `/api/schema`. An agent that reads only the spec should be able to use the system correctly.

Storage is SQLite via Bun's native `bun:sqlite`, in `$DATA_DIR/confucius.db` (`/data` in Docker, `./data` locally; `CONFUCIUS_DB_PATH` overrides). Attachments and avatars live in the same data volume. Headless installs can skip the wizard with `CONFUCIUS_OWNER_KEY` (and `CONFUCIUS_AGENT_KEYS` as `agent-id:key` pairs); `CONFUCIUS_SEED_DEMO=1` seeds the neutral demo data and the `cfx_demo` key.

Roadmap: an MCP server wrapping the same service layer the REST routes use (`server/service.ts`), so MCP tools and HTTP endpoints share one implementation. Not built yet; REST is the stable surface.

## Status

v0 backend implemented: SQLite persistence, first-run onboarding on the login page, per-agent scoped keys, wake pings with durable poll delivery, OpenAPI/Swagger agent docs. PRD reviewed on the no-carrier board by Nanobot, Cosmo, and Moe.
