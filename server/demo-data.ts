// Demo tickets for CONFUCIUS_SEED_DEMO=1 installs only. Server-side:
// never imported by the client bundle, never seeded on real installs.
import type { Ticket } from "../src/lib/types"
import { SCHEMA_VERSION } from "../src/lib/types"
import { ago, daysAgo, fromNow, hoursAgo } from "../src/lib/format"

// Small inline SVG "screenshots" so image blocks have something to show.
function mockShot(label: string, hue = 48, variant: "ui" | "chart" | "list" = "ui") {
  const bg = `oklch(0.97 0.02 ${hue})`
  const fg = `oklch(0.68 0.16 ${hue})`
  const ink = `oklch(0.35 0.04 268)`
  const body =
    variant === "chart"
      ? `<polyline points="40,210 110,170 180,186 250,120 320,140 390,80 460,96 540,60" fill="none" stroke="${fg}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`
      : variant === "list"
        ? [0, 1, 2, 3]
            .map(
              (i) =>
                `<rect x="40" y="${70 + i * 44}" width="22" height="22" rx="6" fill="${i < 2 ? fg : "none"}" stroke="${fg}" stroke-width="2"/><rect x="76" y="${76 + i * 44}" width="${260 - i * 30}" height="10" rx="5" fill="${ink}" opacity="0.25"/>`,
            )
            .join("")
        : `<rect x="40" y="64" width="200" height="150" rx="14" fill="white" stroke="${fg}" stroke-opacity="0.4"/><rect x="260" y="64" width="300" height="20" rx="6" fill="${ink}" opacity="0.2"/><rect x="260" y="98" width="240" height="12" rx="6" fill="${ink}" opacity="0.12"/><rect x="260" y="122" width="270" height="12" rx="6" fill="${ink}" opacity="0.12"/><rect x="260" y="174" width="110" height="38" rx="10" fill="${fg}"/><circle cx="140" cy="139" r="34" fill="${fg}" opacity="0.35"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="260" viewBox="0 0 600 260"><rect width="600" height="260" fill="${bg}"/><rect x="0" y="0" width="600" height="34" fill="${ink}" opacity="0.06"/><circle cx="20" cy="17" r="5" fill="${ink}" opacity="0.2"/><circle cx="38" cy="17" r="5" fill="${ink}" opacity="0.2"/><circle cx="56" cy="17" r="5" fill="${ink}" opacity="0.2"/><text x="580" y="22" text-anchor="end" font-family="sans-serif" font-size="12" fill="${ink}" opacity="0.55">${label}</text>${body}</svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}


type Seed = Partial<Ticket> & Pick<Ticket, "id" | "title" | "summary" | "kind" | "source_agent">

function ticket(seed: Seed): Ticket {
  const created = seed.created_at ?? hoursAgo(3)
  return {
    schema_version: SCHEMA_VERSION,
    created_at: created,
    updated_at: seed.updated_at ?? created,
    urgency: "today",
    tags: [],
    status: "open",
    dedupe_key: seed.id,
    links: [],
    relates_to: [],
    components: [],
    questions: [],
    responses: [],
    provenance: { basis: "Pushed by agent", infoAge: created, confidence: "high" },
    history: [{ at: created, who: seed.source_agent, kind: "created", note: "Ticket created" }],
    history_summary: [],
    chat: [],
    attachments: [],
    events: [],
    ...seed,
  }
}

const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

export const MOCK_TICKETS: Ticket[] = [
  // ───────────────────────── Decisions (open) ─────────────────────────
  ticket({
    id: "39c3ac3b-070e-4ec9-addf-4734c20a3ca5",
    kind: "decision",
    source_agent: "sage",
    title: "Approve $240 backup server renewal before it lapses tonight",
    short_title: "Backup server renewal $240",
    summary:
      "The yearly dedicated box that runs the relay receiver renews at midnight. The card on file expired in November, so auto-renew will fail.",
    recommendation:
      "Approve. Moving the receiver to the home server is a weekend of work and the box is still at 11% CPU. Renewing is cheaper than the migration.",
    waiting_on: "Hosting billing (cutoff 11:59 PM)",
    urgency: "now",
    tags: ["money", "time-sensitive", "infra"],
    created_at: hoursAgo(1.5),
    updated_at: ago(22),
    change_note: "Hosting provider sent a second reminder",
    expires_at: fromNow(11 * 60),
    components: [
      { type: "callout", tone: "money", title: "$240.00 / year, charged to card ••1009", body: "Charge happens when you approve. Sage will update the card on file first." },
      {
        type: "key_value",
        items: [
          { key: "Server", value: "Dedicated server · eu-central" },
          { key: "Runs", value: "relay receiver, wake relay" },
          { key: "Avg load (30d)", value: "11% CPU · 3.1 / 64 GB RAM" },
          { key: "Lapses", value: "Tonight, 11:59 PM CST" },
        ],
      },
      { type: "file", attachment_id: "a3" },
    ],
    questions: [
      {
        id: "q1",
        prompt: "Should I update the expired card and renew the backup server for another year ($240)?",
        options: [
        { id: "approve", label: "Approve", recommended: true, detail: "Update card, renew 12 months" },
        { id: "monthly", label: "Switch to monthly", detail: "$22/mo, cancel anytime" },
        { id: "decline", label: "Decline", destructive: true, detail: "Let it lapse; receiver goes down" },
        ],
      },
    ],
    links: [
      { label: "Hosting invoice #R0049-221", href: "#", kind: "email" },
      { label: "Server dashboard", href: "#", kind: "doc" },
    ],
    attachments: [{ id: "a3", name: "hosting-invoice-R0049-221.pdf", size: "84 KB", mime: "application/pdf", from: "sage" }],
    provenance: { basis: "Two hosting billing emails (Dec 16, Dec 18) and the server's 30-day metrics", infoAge: ago(22), confidence: "high" },
    history_summary: ["Created from the hosting provider's first reminder email", "Updated when the second reminder arrived and the expired card was confirmed"],
    history: [
      { at: hoursAgo(1.5), who: "sage", kind: "created", note: "Ticket created from hosting billing email" },
      { at: ago(22), who: "sage", kind: "updated", note: "Hosting provider sent a second reminder" },
    ],
  }),
  ticket({
    id: "df6b56e5-fd0f-487c-bcce-632400ce4c17",
    kind: "decision",
    source_agent: "sage",
    title: "Merge hold on PR #75: CI rerun still fails 1 of 46",
    short_title: "PR #75 merge hold",
    summary:
      "The rerun Priya asked for finished. 45 of 46 CI tests pass; `auth/refresh-token` fails the same way it did Tuesday, so it isn't a flake.",
    recommendation:
      "Keep the hold. The failing test covers the token refresh path PR #75 touches, and Orin's read is that it's a real regression.",
    waiting_on: "Priya's merge call on relay",
    urgency: "today",
    tags: ["relay", "board", "github"],
    created_at: hoursAgo(26),
    updated_at: ago(12),
    change_note: "CI rerun finished: still 1 failing",
    components: [
      {
        type: "stat_row",
        stats: [
          { label: "CI tests", value: "45/46", tone: "warn", delta: "same as Tue" },
          { label: "Coverage", value: "81.4%", delta: "+0.6%", tone: "ok", sparkline: [78, 79, 79.5, 80.2, 80.8, 81.4] },
          { label: "Reviews", value: "1 of 2", tone: "neutral" },
        ],
      },
      {
        type: "results",
        rows: [
          { name: "auth/refresh-token", status: "fail", meta: "38s", detail: "Second rotation, same as Tue. Not a flake" },
          { name: "auth/session-store", status: "pass", meta: "6s" },
          { name: "checkout/cart-totals", status: "pass", meta: "4s" },
          { name: "webhook/retry-backoff", status: "flake", meta: "2/5 reruns", detail: "Passed on retry without code changes" },
          { name: "catalog/search-index", status: "pass", meta: "11s" },
          { name: "admin/customer-lookup", status: "skip", meta: "needs staging DB", detail: "Skipped in this run" },
          { name: "e2e/checkout-payment", status: "pending", detail: "Queued after auth suite" },
        ],
      },
      {
        type: "code",
        language: "log",
        title: "ci-2219 · auth.log excerpt",
        maxLines: 8,
        highlightLines: [13],
        code: [
          "09:41:02 INFO  ci: run #2219 started (46 tests)",
          "09:41:09 PASS  auth/login-email",
          "09:41:15 PASS  auth/session-store",
          "09:41:22 PASS  checkout/cart-totals",
          "09:41:31 WARN  webhook/retry-backoff slow (8.2s > 5s budget)",
          "09:41:38 PASS  catalog/search-index",
          "09:41:43 SKIP  admin/customer-lookup (needs staging DB)",
          "09:41:52 RUN   auth/refresh-token … rotation 1 ok",
          "09:42:01 RUN   auth/refresh-token … rotation 2",
          "09:42:04 INFO  token endpoint returned 200, new cookie set",
          "09:42:09 INFO  client sent refresh with stale cookie jar",
          "09:42:12 INFO  asserting session still valid after rotation …",
          "09:42:12 ERROR auth/refresh-token FAIL expected 200 got 401",
          "09:42:12 INFO  ci: run #2219 finished: 45 passed, 1 failed",
        ].join("\n"),
      },
      {
        type: "quote",
        body: "The refresh test is failing on the second rotation, which is exactly the code path this PR rewrites. I would not call this flaky.",
        author: "Orin on the relay board",
        source: { label: "relay #412", href: "#", kind: "board" },
      },
      {
        type: "diff_summary",
        href: "#",
        files: [
          { path: "src/auth/refresh.ts", added: 84, removed: 31 },
          { path: "src/auth/session-store.ts", added: 22, removed: 9 },
          { path: "test/ci/auth.refresh.spec.ts", added: 40, removed: 0 },
        ],
      },
    ],
    questions: [
      {
        id: "q1",
        prompt: "What should I tell Priya to do with PR #75?",
        options: [
        { id: "hold", label: "Keep hold", recommended: true, detail: "Sage tells Priya on the board" },
        { id: "wren", label: "Post Wren review", detail: "Ask Wren for a second read first" },
        { id: "close", label: "Close PR", destructive: true, allow_note: true },
        ],
      },
      {
        id: "q2",
        prompt: "Should Wren's review go on the PR now, or wait until the test is fixed?",
        options: [
          { id: "post-now", label: "Post it now", recommended: true, detail: "Priya sees the findings while it's fresh" },
          { id: "wait-fix", label: "Wait for the fix", detail: "One clean review instead of two rounds" },
        ],
      },
      {
        id: "q3",
        prompt: "Refresh the PR preview for Priya to poke at?",
        options: [
          { id: "refresh", label: "Refresh preview", detail: "Rebuilds ndf6b56e5-fd0f-487c-bcce-632400ce4c17 with the current head" },
          { id: "leave", label: "Leave it", recommended: true, detail: "Preview still matches the failing head" },
        ],
      },
    ],
    links: [
      { label: "PR #75 · token refresh rewrite", href: "#", kind: "pr" },
      { label: "Issue #45 · sessions expire early", href: "#", kind: "issue" },
      { label: "relay #412", href: "#", kind: "board" },
    ],
    relates_to: [
      { label: "PR #79 progress (FYI)", href: "/tickets/b015e774-70ba-417e-968c-70e339ece981", kind: "confucius" },
      { label: "E2E batch dashboard", href: "/tickets/1793e507-5f1d-4e06-9d79-73e0571edcf3", kind: "confucius" },
    ],
    provenance: { basis: "CI run #2219 and the relay #412 thread", infoAge: ago(12), confidence: "high" },
    history_summary: [
      "Opened when Priya asked for a decision on the hold",
      "Orin's review added as a quote",
      "CI rerun finished: still failing on the same test",
    ],
    history: [
      { at: hoursAgo(26), who: "sage", kind: "created", note: "Ticket created from relay #412" },
      { at: hoursAgo(9), who: "orin", kind: "updated", note: "Orin suggested adding the failing test name" },
      { at: hoursAgo(8), who: "sage", kind: "updated", note: "Applied Orin's suggestion" },
      { at: ago(12), who: "sage", kind: "updated", note: "CI rerun finished: still 1 failing" },
    ],
    chat: [
      { id: "m1", at: hoursAgo(10), from: "owner", body: "Is the failing test new in this PR or did it exist before?" },
      {
        id: "m2",
        at: hoursAgo(10),
        from: "sage",
        body: "It existed. It has been green on main for 40 runs. It only fails on this branch, on the second token rotation. I added the failing test to the ticket summary.",
      },
      {
        id: "m3",
        at: hoursAgo(9),
        from: "orin",
        body: "Suggested an edit to the summary.",
        suggestion: { by: "orin", summary: "Name the failing test (`auth/refresh-token`) in the summary so the decision is obvious without opening CI." },
      },
      {
        id: "m4",
        at: hoursAgo(8),
        from: "sage",
        body: "Applied Orin's suggestion. Here's the CI log excerpt for reference.",
        attachments: [{ id: "a1", name: "ci-2219-auth.log", size: "14 KB", mime: "text/plain", from: "sage" }],
      },
    ],
  }),
  ticket({
    id: "8f7c6656-8ff8-4944-9f40-bff53d47edd5",
    kind: "decision",
    source_agent: "pm-check",
    title: "Untracked Northwind time on Dec 10: how many hours for NW-1896?",
    short_title: "NW-1896 hours, Dec 10",
    summary:
      "You committed to NW-1896 from 9:40 AM to 3:15 PM on Dec 10 but nothing is logged in the tracker. The calendar shows a 45 minute lunch in between.",
    recommendation: "Log 4.5 hours. That's the commit window minus lunch, rounded down to the half hour.",
    waiting_on: "PM check (weekly work-log close-out Friday)",
    urgency: "today",
    tags: ["northwind", "worklog", "time"],
    created_at: hoursAgo(5),
    components: [
      {
        type: "timeline",
        events: [
          { at: "2026-12-10T15:15:00", title: "Last commit · fix: retry on 429", detail: "northwind-api · 3 files" },
          { at: "2026-12-10T12:30:00", title: "Lunch (calendar)", detail: "45 min", tone: "neutral" },
          { at: "2026-12-10T11:02:00", title: "Commit · webhook backoff" },
          { at: "2026-12-10T09:40:00", title: "First commit · NW-1896 branch created", tone: "ok" },
        ],
      },
      {
        type: "table",
        caption: "Logged this week",
        columns: [
          { key: "day", label: "Day" },
          { key: "ticket", label: "Ticket" },
          { key: "hours", label: "Hours", align: "right" },
        ],
        rows: [
          { day: "Mon Dec 8", ticket: "NW-1880", hours: 6 },
          { day: "Tue Dec 9", ticket: "NW-1880", hours: 7.5 },
          { day: "Wed Dec 10", ticket: "NW-1896", hours: { value: "-", tone: "bad" } },
          { day: "Thu Dec 11", ticket: "NW-1902", hours: 5 },
          { day: "Fri Dec 12", ticket: "NW-1902", hours: { value: 8.5, tone: "warn" } },
        ],
      },
      { type: "file", attachment_id: "a2" },
    ],
    questions: [
      {
        id: "q1",
        prompt: "How many hours should PM check log to NW-1896 for Dec 10?",
        options: [
        { id: "h3", label: "3 hours" },
        { id: "h45", label: "4.5 hours", recommended: true },
        { id: "h55", label: "5.5 hours", detail: "Full commit window" },
        { id: "exact", label: "Log exact hours", input: { type: "number", step: 0.5, default: 4.5, unit: "h" } },
        ],
      },
    ],
    attachments: [{ id: "a2", name: "northwind-week-50.csv", size: "3 KB", mime: "text/csv", from: "pm-check" }],
    links: [
      { label: "NW-1896 · Webhook retries", href: "#", kind: "ticket" },
      { label: "northwind-api commits, Dec 10", href: "#", kind: "pr" },
    ],
    provenance: { basis: "git log for northwind-api, Calendar, work logs", infoAge: hoursAgo(5), confidence: "medium" },
    history_summary: ["Created by Friday's PM check"],
  }),
  ticket({
    id: "2032c4be-3eff-4e6b-9996-11c033e233b7",
    kind: "decision",
    source_agent: "sage",
    title: "Pick the layout for Daybreak's morning check-in",
    short_title: "Daybreak check-in layout",
    summary: "Three directions for the check-in screen. All three are built behind a flag; this only picks which ships to you first.",
    recommendation: "B. It keeps the question first and puts yesterday's answer one tap away, which matches how you said you use it.",
    waiting_on: "Daybreak v0.4 build",
    urgency: "whenever",
    tags: ["daybreak", "design"],
    created_at: hoursAgo(20),
    components: [
      {
        type: "comparison",
        columns: [
          { optionId: "a", label: "A · Stacked", image: { src: mockShot("A · stacked tickets", 250), alt: "Layout A mockup", caption: "One question per screen" } },
          { optionId: "b", label: "B · Question first", recommended: true, image: { src: mockShot("B · question first", 48), alt: "Layout B mockup", caption: "Yesterday one tap away" } },
          { optionId: "c", label: "C · Checklist", image: { src: mockShot("C · checklist", 155, "list"), alt: "Layout C mockup", caption: "Single checklist" } },
        ],
        rows: [
          { criterion: "Effort", cells: { a: "Small: reorder existing tickets", b: "**Medium**: new drawer for yesterday", c: "Small: collapse to one list" } },
          { criterion: "Morning focus", cells: { a: "Slowest, most focused", b: "Question first, context below", c: "Fastest, least reflective" } },
          { criterion: "Ships to", cells: { a: "Behind `daybreak.layout=a`", b: ["Flag `daybreak.layout=b`", "You only, first week"] } },
        ],
      },
    ],
    questions: [
      {
        id: "q1",
        prompt: "Which layout direction should ship first in Daybreak v0.4?",
        options: [
        { id: "a", label: "A · Stacked", detail: "Slowest, most focused" },
        { id: "b", label: "B · Question first", recommended: true },
        { id: "c", label: "C · Checklist", detail: "Fastest, least reflective" },
        ],
      },
    ],
    attachments: [{ id: "a4", name: "daybreak-checkin-wireframes.png", size: "418 KB", mime: "image/png", from: "sage" }],
    provenance: { basis: "Daybreak design notes, Dec 14 chat with Alex", infoAge: hoursAgo(20), confidence: "medium" },
  }),
  ticket({
    id: "d2b52680-5075-4915-86e3-051dbb448f19",
    kind: "decision",
    source_agent: "sage",
    title: "photo-archive cleanup is blocked by the execution-risk check",
    short_title: "photo-archive cleanup blocked",
    summary:
      "The old photo-archive repo on the NAS is 12 GB. It has two branches that were never pushed, so the risk check stopped the delete.",
    recommendation: "Leave it for now. The unpushed branches look like experiments, but nothing is lost by waiting until you've looked.",
    waiting_on: "NAS cleanup job",
    urgency: "whenever",
    tags: ["nas", "cleanup"],
    created_at: daysAgo(2),
    components: [
      {
        type: "key_value",
        items: [
          { key: "Size", value: "12.1 GB" },
          { key: "Last commit", value: "Mar 3, 2024" },
          { key: "Unpushed branches", value: "spike/thumbnail-cache, wip/importer" },
          { key: "Remote", value: "github.com/example/photo-archive (archived)" },
        ],
      },
      { type: "callout", tone: "risk", title: "Nothing is deleted until the unpushed branches are verified", body: "Processing pushes both branches to the archive remote first, then deletes the local copy." },
      {
        type: "checklist",
        items: [
          { label: "Snapshot NAS volume", done: true },
          { label: "Verify remote matches main", done: true },
          { label: "Push unpushed branches", done: false },
          { label: "Delete local copy", done: false },
        ],
      },
    ],
    questions: [
      {
        id: "q1",
        prompt: "Should I push the two unpushed branches and delete the 12 GB local copy, or leave it alone?",
        options: [
        { id: "process", label: "Process and delete", destructive: true, detail: "Push branches, then delete" },
        { id: "leave", label: "Leave it", recommended: true },
        ],
      },
    ],
    provenance: { basis: "NAS scan on Dec 16 and git status of the repo", infoAge: daysAgo(2), confidence: "high" },
  }),
  ticket({
    id: "5d5e7a05-4238-4097-bb6c-2fcea5967449",
    kind: "decision",
    source_agent: "pr-watcher",
    title: "Priya requested your review on PR #81: receiver backoff",
    short_title: "Review PR #81",
    summary: "Small change: the wake receiver now backs off exponentially instead of retrying every 5 seconds. CI is green.",
    recommendation: "Approve. It's 60 lines, tested, and fixes the retry storm from last Thursday.",
    waiting_on: "Priya",
    urgency: "today",
    tags: ["relay", "github", "review"],
    created_at: hoursAgo(4),
    components: [
      {
        type: "diff_summary",
        href: "#",
        files: [
          { path: "receiver/backoff.go", added: 41, removed: 6 },
          { path: "receiver/backoff_test.go", added: 19, removed: 0 },
        ],
      },
      {
        type: "checklist",
        items: [
          { label: "CI · build", done: true },
          { label: "CI · unit", done: true },
          { label: "CI · e2e smoke", done: true },
          { label: "Wren review", done: false },
        ],
      },
    ],
    questions: [
      {
        id: "q1",
        prompt: "Approve PR #81?",
        options: [
        { id: "approve", label: "Approve", recommended: true },
        { id: "notmine", label: "Not mine" },
        ],
      },
    ],
    links: [{ label: "PR #81 · receiver backoff", href: "#", kind: "pr" }],
    provenance: { basis: "GitHub review request webhook and PR diff", infoAge: hoursAgo(4), confidence: "high" },
  }),

  // ───────────────────────── Attention ─────────────────────────
  ticket({
    id: "9c997c99-f39a-4fc1-822e-19d8e37aa50a",
    kind: "attention",
    source_agent: "e2e-watcher",
    title: "Nightly E2E flake rate is climbing: 6% this week",
    short_title: "E2E flake rate 6%",
    summary: "Up from 2% two weeks ago. Most flakes are in the checkout suite and started after the Playwright 1.58 bump.",
    urgency: "whenever",
    tags: ["e2e", "ci"],
    created_at: hoursAgo(7),
    components: [
      {
        type: "chart",
        variant: "area",
        x: "week",
        unit: "%",
        series: [{ key: "rate", label: "Flake rate" }],
        data: [
          { week: "W45", rate: 1.8 },
          { week: "W46", rate: 2.1 },
          { week: "W47", rate: 2.0 },
          { week: "W48", rate: 3.4 },
          { week: "W49", rate: 4.9 },
          { week: "W50", rate: 6.1 },
        ],
      },
    ],
    questions: [
      {
        id: "q1",
        prompt: "Want an agent to investigate the checkout flakes, or just pin Playwright back to 1.57?",
        options: [
        { id: "investigate", label: "Ask Sage to investigate", recommended: true },
        { id: "pin", label: "Pin Playwright to 1.57" },
        ],
      },
    ],
    provenance: { basis: "Last 42 nightly runs", infoAge: hoursAgo(7), confidence: "high" },
  }),
  ticket({
    id: "83044864-1436-4d3f-9cd1-04c25b8def46",
    kind: "attention",
    source_agent: "pr-watcher",
    title: "Issue #112 reporter is waiting on a repro answer",
    short_title: "Issue #112 repro answer",
    summary: "Someone asked whether the SSE drop happens behind a public tunnel. It's been 3 days without a reply.",
    urgency: "today",
    tags: ["github", "confucius"],
    created_at: daysAgo(3),
    components: [
      {
        type: "quote",
        body: "Does this repro for you behind the tunnel? I only see it there, never on the LAN.",
        author: "@riverbend-dev on GitHub",
        source: { label: "Issue #112", href: "#", kind: "issue" },
      },
    ],
    questions: [
      {
        id: "q1",
        prompt: "Should an agent reply to @riverbend-dev on GitHub Issue #112?",
        options: [
        { id: "reply", label: "Have Sage reply", allow_note: true, recommended: true, detail: "Tell Sage what to say" },
        { id: "notmine", label: "Not mine" },
        ],
      },
    ],
    links: [{ label: "Issue #112 · SSE drops", href: "#", kind: "issue" }],
    provenance: { basis: "GitHub issue thread", infoAge: daysAgo(3), confidence: "high" },
  }),

  // ───────────────────────── Stale (over a week) ─────────────────────────
  ticket({
    id: "f2fb3796-128f-4f21-a731-973ba3d4b89f",
    kind: "decision",
    source_agent: "sage",
    title: "Rotate the VPN auth key used by the home server?",
    short_title: "Rotate home server VPN key",
    summary: "The reusable key expires Jan 3. Sage can mint a new one and roll it to the home server and the NAS.",
    recommendation: "Rotate now while you're around to fix it if the home server drops off the VPN.",
    urgency: "whenever",
    tags: ["infra", "vpn"],
    created_at: daysAgo(9),
    updated_at: daysAgo(9),
    questions: [
      {
        id: "q1",
        prompt: "Rotate the home server and NAS VPN auth key now, or wait until Jan 2?",
        options: [
        { id: "rotate", label: "Rotate now", recommended: true },
        { id: "later", label: "Remind me Jan 2" },
        ],
      },
    ],
    provenance: { basis: "VPN admin API", infoAge: daysAgo(9), confidence: "high" },
  }),
  ticket({
    id: "7b5e6d78-485f-4121-a2eb-742f3dc350aa",
    kind: "attention",
    source_agent: "sage",
    title: "Maya asked you to book the kids' dentist follow-up",
    short_title: "Book kids' dentist",
    summary: "Dr. Ortiz's office wants a 6-month follow-up for both kids. Maya mentioned it on Dec 8.",
    urgency: "whenever",
    tags: ["family", "maya"],
    created_at: daysAgo(10),
    updated_at: daysAgo(10),
    questions: [
      {
        id: "q1",
        prompt: "Have you booked Dr. Ortiz yet, or should this come back Monday?",
        options: [
        { id: "booked", label: "I booked it" },
        { id: "remind", label: "Remind me Monday" },
        ],
      },
    ],
    provenance: { basis: "Messages thread with Maya, Dec 8", infoAge: daysAgo(10), confidence: "medium" },
  }),

  // ───────────────────────── Snoozed ─────────────────────────
  ticket({
    id: "6b64456f-1ddc-4895-8974-9d5e274fa0db",
    kind: "decision",
    source_agent: "sage",
    title: "Renew alexrivers.dev for 3 years?",
    short_title: "Renew alexrivers.dev",
    summary: "Renews Feb 2. 3-year renewal saves $9 over yearly.",
    urgency: "whenever",
    tags: ["money", "infra"],
    created_at: daysAgo(4),
    status: "snoozed",
    snoozed_until: fromNow(18 * 60),
    questions: [
      {
        id: "q1",
        prompt: "Renew alexrivers.dev for 3 years?",
        options: [
        { id: "3y", label: "Renew 3 years", recommended: true },
        { id: "1y", label: "Renew 1 year" },
        ],
      },
    ],
    provenance: { basis: "Domain registrar", infoAge: daysAgo(4) },
  }),
  ticket({
    id: "722bc077-3229-4aad-a280-9e9f14087f07",
    kind: "attention",
    source_agent: "sage",
    title: "Photo library backup is 2 weeks behind",
    short_title: "Photo backup 2 weeks behind",
    summary: "The NAS to cloud sync paused when the API token rotated.",
    urgency: "whenever",
    tags: ["nas"],
    created_at: daysAgo(1),
    status: "snoozed",
    snoozed_until: fromNow(3 * 24 * 60),
    questions: [
      { id: "q1", prompt: "Photo library backup is 2 weeks behind", options: [{ id: "fix", label: "Have Sage fix the token", recommended: true }] },
    ],
    provenance: { basis: "Cloud sync log", infoAge: daysAgo(1) },
  }),

  // ───────────────────────── FYI ─────────────────────────
  ticket({
    id: "b015e774-70ba-417e-968c-70e339ece981",
    kind: "fyi",
    source_agent: "sage",
    title: "Relay: PR #79 is open and waiting on Priya's merge call",
    short_title: "PR #79 waiting on Priya",
    summary: "Wren approved. Nothing needed. Clears on open.",
    urgency: "whenever",
    tags: ["relay", "board"],
    created_at: hoursAgo(2),
    components: [
      { type: "progress", label: "Approvals", value: 2, max: 2, tone: "ok" },
      { type: "link_list", links: [{ label: "PR #79 · board digest tickets", href: "#", kind: "pr" }, { label: "relay #418", href: "#", kind: "board" }] },
    ],
    provenance: { basis: "GitHub PR #79", infoAge: hoursAgo(2) },
  }),
  ticket({
    id: "cbde6b6a-0aa2-4114-8f5e-4dc95c91ca6e",
    kind: "fyi",
    source_agent: "sage",
    title: "School is out Dec 22 – Jan 5",
    short_title: "School out Dec 22-Jan 5",
    summary: "Winter break starts Monday. Maya already arranged care for Dec 22–23.",
    urgency: "whenever",
    tags: ["family", "kids"],
    created_at: hoursAgo(6),
    provenance: { basis: "School newsletter email, Dec 17", infoAge: hoursAgo(6) },
  }),

  // ───────────────────────── Dashboard ─────────────────────────
  ticket({
    id: "4a23efa5-a787-4baa-a35d-a9fee8e793a1",
    kind: "dashboard",
    source_agent: "sage",
    title: "Today",
    short_title: "Today",
    dedupe_key: "today",
    summary: "Three things to do, two follow-ups, one event tonight.",
    urgency: "whenever",
    tags: ["life"],
    created_at: daysAgo(30),
    updated_at: ago(8),
    change_note: "Added Maya's pharmacy pickup",
    components: [
      {
        type: "checklist",
        items: [
          { label: "Pick up Maya's prescription (pharmacy, after 4)", done: false },
          { label: "Move Nina's piano lesson to Thursday", done: true },
          { label: "Return the borrowed tent", done: false },
          { label: "Send Q4 invoice to Northwind", done: false },
        ],
      },
      {
        type: "agenda",
        items: [
          { at: fromNow(6 * 60), end: fromNow(7.5 * 60), title: "Nina's winter concert", location: "Riverside Elementary gym", who: "sage", status: "confirmed" },
          { at: fromNow(26 * 60), title: "Maya's mom arrives", location: "AUS · AA 2219 · 2:05 PM", who: "sage", status: "confirmed" },
          { at: fromNow(4 * 24 * 60), title: "Christmas Eve dinner at the Rivers'", location: "The Rivers'", status: "tentative" },
        ],
      },
    ],
    provenance: { basis: "Reminders, Calendar, Maya's messages", infoAge: ago(8) },
  }),
  ticket({
    id: "88428f68-4e1e-4902-b8fd-f662eb82a632",
    kind: "dashboard",
    source_agent: "sage",
    title: "Calories this week",
    short_title: "Calories this week",
    summary: "Averaging 2,140, 160 under target. Yesterday was the long run.",
    urgency: "whenever",
    tags: ["health"],
    created_at: daysAgo(40),
    updated_at: ago(35),
    components: [
      {
        type: "stat_row",
        stats: [
          { label: "Today", value: "1,380", delta: "920 left", tone: "neutral", sparkline: [180, 640, 980, 1240, 1380] },
          { label: "7-day avg", value: "2,140", delta: "−160 vs goal", tone: "ok", sparkline: [2210, 2380, 1990, 2050, 2420, 2600, 1380] },
          { label: "Protein avg", value: "142 g", delta: "+12 g", tone: "ok", sparkline: [128, 135, 141, 139, 147, 152, 142] },
        ],
      },
      {
        type: "chart",
        variant: "bar",
        x: "day",
        goal: 2300,
        unit: "kcal",
        series: [{ key: "kcal", label: "Calories" }],
        data: days.map((d, i) => ({ day: d, kcal: [2210, 2380, 1990, 2050, 2420, 2600, 1380][i] })),
      },
    ],
    provenance: { basis: "Fitness app export", infoAge: ago(35) },
  }),
  ticket({
    id: "b93f56b2-df01-46fd-9392-fc713d827ee8",
    kind: "dashboard",
    source_agent: "sage",
    title: "Weight trend",
    short_title: "Weight trend",
    summary: "Down 6.8 lb since Oct 1. On pace for the Feb goal.",
    urgency: "whenever",
    tags: ["health"],
    created_at: daysAgo(80),
    updated_at: hoursAgo(9),
    components: [
      {
        type: "chart",
        variant: "line",
        x: "week",
        goal: 182,
        unit: "lb",
        series: [
          { key: "weight", label: "Weight" },
          { key: "trend", label: "7-day trend" },
        ],
        data: [
          { week: "Oct 1", weight: 191.2, trend: 191.0 },
          { week: "Oct 15", weight: 189.9, trend: 190.1 },
          { week: "Nov 1", weight: 188.4, trend: 188.9 },
          { week: "Nov 15", weight: 188.9, trend: 188.0 },
          { week: "Dec 1", weight: 186.2, trend: 186.8 },
          { week: "Dec 8", weight: 185.0, trend: 185.6 },
          { week: "Dec 15", weight: 184.4, trend: 184.7 },
        ],
      },
    ],
    provenance: { basis: "Bathroom scale", infoAge: hoursAgo(9) },
  }),
  ticket({
    id: "1793e507-5f1d-4e06-9d79-73e0571edcf3",
    kind: "dashboard",
    source_agent: "e2e-watcher",
    title: "E2E batches",
    short_title: "E2E batches",
    summary: "Batch 1 passed. Batch 2 at 854 of 891 routes; a failure spawns a decision ticket.",
    urgency: "whenever",
    tags: ["e2e", "northwind"],
    created_at: daysAgo(3),
    updated_at: ago(3),
    change_note: "Batch 2 +37 routes",
    components: [
      { type: "progress", label: "Batch 1 · checkout + auth", value: 412, max: 412, tone: "ok", note: "Passed 2h ago" },
      { type: "progress", label: "Batch 2 · catalog", value: 854, max: 891, note: "~6 min left" },
      { type: "progress", label: "Batch 3 · admin", value: 0, max: 640, tone: "neutral", note: "Queued" },
    ],
    provenance: { basis: "E2E runner on ci-02", infoAge: ago(3) },
  }),
  ticket({
    id: "ed558b63-351e-4afd-86fb-929269965cb6",
    kind: "dashboard",
    source_agent: "pm-check",
    title: "Work log · week 51",
    short_title: "Work log, week 51",
    summary: "26.5 hours across 4 tickets. Sage wrote the summaries so the ticket IDs mean something.",
    urgency: "whenever",
    tags: ["northwind", "worklog"],
    created_at: daysAgo(4),
    updated_at: hoursAgo(1),
    components: [
      {
        type: "table",
        columns: [
          { key: "ticket", label: "Ticket" },
          { key: "what", label: "What it actually was" },
          { key: "hours", label: "Hrs", align: "right" },
        ],
        rows: [
          { ticket: "NW-1880", what: "Rebuilt the invoice PDF renderer so totals stop wrapping", hours: 9 },
          { ticket: "NW-1896", what: "Webhook retries with backoff for the Stripe 429 storms", hours: { value: "4.5?", tone: "warn" } },
          { ticket: "NW-1902", what: "Admin search: indexed customer email + phone", hours: 8.5 },
          { ticket: "NW-1911", what: "Pairing with Dana on the migration dry run", hours: 4.5 },
        ],
      },
    ],
    provenance: { basis: "Work logs + git commits", infoAge: hoursAgo(1) },
  }),
  ticket({
    id: "92439a7c-e174-4908-bd06-46b56dc69333",
    kind: "dashboard",
    source_agent: "sage",
    title: "Reading list",
    short_title: "Reading list",
    summary: "4 of 12 books this year.",
    urgency: "whenever",
    tags: ["life"],
    created_at: daysAgo(60),
    updated_at: daysAgo(8),
    components: [{ type: "progress", label: "2026 goal", value: 4, max: 12, tone: "neutral" }],
    provenance: { basis: "Reading app", infoAge: daysAgo(8) },
  }),

  // ───────────────────────── Responded / closed / history ─────────────────────────
  ticket({
    id: "d81257fa-3aaf-47fb-ad7e-e316ee660bd8",
    kind: "decision",
    source_agent: "sage",
    title: "Merge PR #77: board digest formatting",
    short_title: "Merge PR #77",
    summary: "Wren and Orin approved; CI green.",
    urgency: "today",
    tags: ["relay", "github"],
    created_at: hoursAgo(6),
    status: "done",
    questions: [
      {
        id: "q1",
        prompt: "Merge PR #77: board digest formatting",
        options: [
        { id: "merge", label: "Approve", recommended: true },
        { id: "wait", label: "Wait for Priya" },
        ],
      },
    ],
    decision: { id: "dec-77", at: hoursAgo(3), optionId: "merge", optionLabel: "Approve", delivery: "acked", attempts: 1, lastAttemptAt: hoursAgo(3) },
    responses: [
      {
        id: "dec-77", round: 1, at: hoursAgo(3), optionId: "merge", optionLabel: "Approve", delivery: "acked", attempts: 1, lastAttemptAt: hoursAgo(3),
        answers: [{ questionId: "q1", prompt: "Merge PR #77: board digest formatting", optionId: "merge", optionLabel: "Approve" }],
      },
    ],
    resolution: { kind: "Done", at: hoursAgo(3), detail: "Alex chose Approve. Sage merged and posted on #409." },
    history: [
      { at: hoursAgo(6), who: "sage", kind: "created", note: "Ticket created" },
      { at: hoursAgo(3), who: "owner", kind: "responded", note: "Round 1: Approve" },
      { at: hoursAgo(3), who: "sage", kind: "done", note: "Marked Done: merged and posted on #409" },
      { at: hoursAgo(3), who: "system", kind: "delivered", note: "Wake ping delivered, Sage fetched the decision" },
    ],
    provenance: { basis: "GitHub PR #77", infoAge: hoursAgo(6) },
  }),
  ticket({
    id: "2714646c-62ff-45d4-94ba-a88cd92ccd48",
    kind: "decision",
    source_agent: "pm-check",
    title: "Log 3 hours to NW-1880 for Dec 9 evening",
    short_title: "Log 3h to NW-1880",
    summary: "Late commits after 8 PM.",
    urgency: "today",
    tags: ["northwind", "worklog"],
    created_at: hoursAgo(4),
    status: "responded",
    questions: [
      { id: "q1", prompt: "Log 3 hours to NW-1880 for Dec 9 evening", options: [{ id: "log", label: "Log 3h", recommended: true }] },
    ],
    decision: { id: "dec-1880", at: ago(48), optionId: "log", optionLabel: "Log 3h", delivery: "retrying", attempts: 3, lastAttemptAt: ago(4) },
    responses: [
      {
        id: "dec-1880", round: 1, at: ago(48), optionId: "log", optionLabel: "Log 3h", delivery: "retrying", attempts: 3, lastAttemptAt: ago(4),
        answers: [{ questionId: "q1", prompt: "Log 3 hours to NW-1880 for Dec 9 evening", optionId: "log", optionLabel: "Log 3h" }],
      },
    ],
    history: [
      { at: hoursAgo(4), who: "pm-check", kind: "created", note: "Ticket created" },
      { at: ago(48), who: "owner", kind: "responded", note: "Round 1: Log 3h" },
      { at: ago(4), who: "system", kind: "delivered", note: "Wake ping failed (attempt 3): receiver timed out" },
    ],
    provenance: { basis: "git log", infoAge: hoursAgo(4) },
  }),
  ticket({
    id: "e6881293-fb9e-40ba-9fb6-f2e884dd8f26",
    kind: "decision",
    source_agent: "sage",
    title: "Priya merged PR #74: no decision needed anymore",
    short_title: "PR #74 merged",
    summary: "Was waiting on your approval; Priya merged it after Wren's review.",
    urgency: "today",
    tags: ["relay"],
    created_at: daysAgo(1),
    status: "resolved",
    resolution: { kind: "Resolved", at: hoursAgo(20), detail: "Sage closed it: Priya merged PR #74 without needing Alex." },
    provenance: { basis: "GitHub", infoAge: hoursAgo(20) },
  }),
  ticket({
    id: "9bef9dbd-459a-488f-bdf8-0a76f02c380c",
    kind: "attention",
    source_agent: "pr-watcher",
    title: "Dependabot PRs piling up on old-portfolio",
    short_title: "Dependabot on old-portfolio",
    summary: "11 open Dependabot PRs.",
    urgency: "whenever",
    tags: ["github"],
    created_at: daysAgo(2),
    status: "dismissed",
    decision: { id: "dec-dis", at: daysAgo(1), note: "That repo is archived. Stop watching it.", delivery: "acked", attempts: 1 },
    resolution: { kind: "Dismissed", at: daysAgo(1), detail: "“That repo is archived. Stop watching it.”" },
    provenance: { basis: "GitHub", infoAge: daysAgo(2) },
  }),
  ticket({
    id: "3cb62335-36e8-45c9-a02a-79ae61a3f80b",
    kind: "fyi",
    source_agent: "sage",
    title: "relay deployed v0.9.2 to the home server",
    short_title: "relay v0.9.2 deployed",
    summary: "Deploy finished in 41s.",
    urgency: "whenever",
    tags: ["relay"],
    created_at: hoursAgo(5),
    status: "acknowledged",
    resolution: { kind: "Acknowledged", at: hoursAgo(4), detail: "Opened by Alex." },
    provenance: { basis: "Deploy log", infoAge: hoursAgo(5) },
  }),
  ticket({
    id: "8b532a8e-c510-4ce6-8022-82a73c2900b5",
    kind: "decision",
    source_agent: "sage",
    title: "Reschedule Northwind sync with Dana?",
    short_title: "Reschedule Northwind sync",
    summary: "Conflicted with Nina's concert.",
    urgency: "today",
    tags: ["northwind", "calendar"],
    created_at: hoursAgo(8),
    status: "withdrawn",
    resolution: { kind: "Withdrawn", at: hoursAgo(7), detail: "Dana moved the meeting herself." },
    provenance: { basis: "Calendar", infoAge: hoursAgo(8) },
  }),
]
