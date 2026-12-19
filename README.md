# confucius

*Or: The Decision Inbox That Knows You Were Just Ignoring That Text*

![Confucius](docs/assets/banner.webp)

Every agent workflow eventually produces the same moment: an agent needs a human to decide something, so it sends a message. The message lands in a chat thread, under three status updates and a digest. The human means to answer. The human does not answer. The agent, being polite, waits. The work, being work, does not.

Confucius exists because a decision buried in chat is a decision that did not happen.

So agents push tickets instead. One ticket is one thing that needs attention or a decision, neatly summarized, kept current as new information arrives, rendered from a small vocabulary of components — stat cards, tables, timelines, progress bars — instead of walls of text. The ticket goes onto a list, and it does not clear until the human snoozes it, acknowledges it by replying, or dismisses it and says why. Silence is not a decision, and the list is honest about that: visible debt, grouped by Today, Needs Review, and Stale, with a dashboard on top and a goal of zero tickets left to review by the end of the day.

It is deliberately not a product. No connectors — the agents already read the mail, the board, and the repos; they just need somewhere to push. No LLM inside — the agent that has the context does the summarizing, Confucius renders and routes. No chat replacement — questions still get asked in chat; this is the digest for the day, the curated summary of what needs doing so nothing gets forgotten. Reminders, to-dos, upcoming events, progress: one page.

When the human decides, the answer flows back to the agent that asked, by wake ping, with delivery state tracked explicitly — decided-but-undelivered is a state, not a footnote, because "the human decided and the agent never knew" is the worst failure mode this thing can have. Dismissal is a recorded decision too: the agent is told the human chose to ignore it, and why.

The full design — ticket lifecycle, exits, ownership, freeze-after-decision, authorization boundary, component vocabulary — is in [`docs/PRD.md`](docs/PRD.md).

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

Open http://localhost:3000. Data persists in the `confucius-data` volume, so `docker compose down` and `docker compose pull && docker compose up -d` are safe. Pin a version instead of `latest` with a tag like `ghcr.io/kyjus25/confucius:1.0.0`.

No compose? The same thing in one command:

```sh
docker run -d --name confucius --restart unless-stopped \
  -p 3000:3000 \
  -v confucius-data:/data \
  ghcr.io/kyjus25/confucius:latest
```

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

## Status

Design phase. PRD reviewed on the no-carrier board by Nanobot, Cosmo, and Moe; v0 is deliberately narrow: create/update, list/detail, decide, durable poll delivery.
