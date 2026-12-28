// Demo cards for CONFUCIUS_SEED_DEMO=1 installs only. Server-side:
// never imported by the client bundle, never seeded on real installs.
import type { Card } from "../src/lib/types"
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


type Seed = Partial<Card> & Pick<Card, "id" | "title" | "summary" | "intent" | "source_agent">

function card(seed: Seed): Card {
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
    relations: [],
    components: [],
    questions: [],
    responses: [],
    provenance: { basis: "Pushed by agent", infoAge: created, confidence: "high" },
    history: [{ at: created, who: seed.source_agent, kind: "created", note: "Card created" }],
    history_summary: [],
    chat: [],
    attachments: [],
    events: [],
    ...seed,
  }
}

function todayAt(hour: number, minute = 0): string {
  const d = new Date()
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}

const calorieSeries = [
  { day: "Dec 14", kcal: 2240, avg: 2210 },
  { day: "Dec 15", kcal: 2110, avg: 2195 },
  { day: "Dec 16", kcal: 2320, avg: 2205 },
  { day: "Dec 17", kcal: 2050, avg: 2180 },
  { day: "Dec 18", kcal: 2190, avg: 2175 },
  { day: "Dec 19", kcal: 2410, avg: 2195 },
  { day: "Dec 20", kcal: 1980, avg: 2170 },
  { day: "Dec 21", kcal: 2160, avg: 2165 },
  { day: "Dec 22", kcal: 2090, avg: 2155 },
  { day: "Dec 23", kcal: 2260, avg: 2160 },
  { day: "Dec 24", kcal: 2480, avg: 2185 },
  { day: "Dec 25", kcal: 2180, avg: 2175 },
  { day: "Dec 26", kcal: 2020, avg: 2155 },
  { day: "Dec 27", kcal: 1840, avg: 2140 },
]

export const MOCK_CARDS: Card[] = [
  // ───────────────────────── Decisions (open) ─────────────────────────
  card({
    id: "39c3ac3b-070e-4ec9-addf-4734c20a3ca5",
    intent: "decide",
    source_agent: "sage",
    title: "Approve $240 backup server renewal before it lapses tonight",
    short_title: "Backup server renewal $240",
    summary:
      "The yearly dedicated box that runs the relay receiver renews at midnight. The card on file expired in November, so auto-renew will fail.",
    recommendation:
      "Approve. Moving the receiver to the home server is a weekend of work and the box is still at 11% CPU. Renewing is cheaper than the migration.",
    waiting_on: "Hosting billing (cutoff 11:59 PM)",
    urgency: "urgent",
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
      { at: hoursAgo(1.5), who: "sage", kind: "created", note: "Card created from hosting billing email" },
      { at: ago(22), who: "sage", kind: "updated", note: "Hosting provider sent a second reminder" },
    ],
  }),
  card({
    id: "df6b56e5-fd0f-487c-bcce-632400ce4c17",
    intent: "decide",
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
      { label: "PR #79 progress (FYI)", href: "/cards/b015e774-70ba-417e-968c-70e339ece981", kind: "confucius" },
      { label: "E2E batch dashboard", href: "/cards/1793e507-5f1d-4e06-9d79-73e0571edcf3", kind: "confucius" },
    ],
    provenance: { basis: "CI run #2219 and the relay #412 thread", infoAge: ago(12), confidence: "high" },
    history_summary: [
      "Opened when Priya asked for a decision on the hold",
      "Orin's review added as a quote",
      "CI rerun finished: still failing on the same test",
    ],
    history: [
      { at: hoursAgo(26), who: "sage", kind: "created", note: "Card created from relay #412" },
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
        body: "It existed. It has been green on main for 40 runs. It only fails on this branch, on the second token rotation. I added the failing test to the card summary.",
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
  card({
    id: "8f7c6656-8ff8-4944-9f40-bff53d47edd5",
    intent: "decide",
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
          { key: "card", label: "Card" },
          { key: "hours", label: "Hours", align: "right" },
        ],
        rows: [
          { day: "Mon Dec 8", card: "NW-1880", hours: 6 },
          { day: "Tue Dec 9", card: "NW-1880", hours: 7.5 },
          { day: "Wed Dec 10", card: "NW-1896", hours: { value: "-", tone: "bad" } },
          { day: "Thu Dec 11", card: "NW-1902", hours: 5 },
          { day: "Fri Dec 12", card: "NW-1902", hours: { value: 8.5, tone: "warn" } },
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
  card({
    id: "2032c4be-3eff-4e6b-9996-11c033e233b7",
    intent: "decide",
    source_agent: "sage",
    title: "Pick the layout for Daybreak's morning check-in",
    short_title: "Daybreak check-in layout",
    summary: "Three directions for the check-in screen. All three are built behind a flag; this only picks which ships to you first.",
    recommendation: "B. It keeps the question first and puts yesterday's answer one tap away, which matches how you said you use it.",
    waiting_on: "Daybreak v0.4 build",
    urgency: "normal",
    tags: ["daybreak", "design"],
    created_at: hoursAgo(20),
    components: [
      {
        type: "comparison",
        columns: [
          { optionId: "a", label: "A · Stacked", image: { src: mockShot("A · stacked cards", 250), alt: "Layout A mockup", caption: "One question per screen" } },
          { optionId: "b", label: "B · Question first", recommended: true, image: { src: mockShot("B · question first", 48), alt: "Layout B mockup", caption: "Yesterday one tap away" } },
          { optionId: "c", label: "C · Checklist", image: { src: mockShot("C · checklist", 155, "list"), alt: "Layout C mockup", caption: "Single checklist" } },
        ],
        rows: [
          { criterion: "Effort", cells: { a: "Small: reorder existing cards", b: "**Medium**: new drawer for yesterday", c: "Small: collapse to one list" } },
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
  card({
    id: "d2b52680-5075-4915-86e3-051dbb448f19",
    intent: "decide",
    source_agent: "sage",
    title: "photo-archive cleanup is blocked by the execution-risk check",
    short_title: "photo-archive cleanup blocked",
    summary:
      "The old photo-archive repo on the NAS is 12 GB. It has two branches that were never pushed, so the risk check stopped the delete.",
    recommendation: "Leave it for now. The unpushed branches look like experiments, but nothing is lost by waiting until you've looked.",
    waiting_on: "NAS cleanup job",
    urgency: "normal",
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
  card({
    id: "5d5e7a05-4238-4097-bb6c-2fcea5967449",
    intent: "decide",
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
  card({
    id: "9c997c99-f39a-4fc1-822e-19d8e37aa50a",
    intent: "act",
    source_agent: "e2e-watcher",
    title: "Nightly E2E flake rate is climbing: 6% this week",
    short_title: "E2E flake rate 6%",
    summary: "Up from 2% two weeks ago. Most flakes are in the checkout suite and started after the Playwright 1.58 bump.",
    urgency: "normal",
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
  card({
    id: "83044864-1436-4d3f-9cd1-04c25b8def46",
    intent: "act",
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
  card({
    id: "f2fb3796-128f-4f21-a731-973ba3d4b89f",
    intent: "decide",
    source_agent: "sage",
    title: "Rotate the VPN auth key used by the home server?",
    short_title: "Rotate home server VPN key",
    summary: "The reusable key expires Jan 3. Sage can mint a new one and roll it to the home server and the NAS.",
    recommendation: "Rotate now while you're around to fix it if the home server drops off the VPN.",
    urgency: "normal",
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
  card({
    id: "7b5e6d78-485f-4121-a2eb-742f3dc350aa",
    intent: "act",
    source_agent: "sage",
    title: "Maya asked you to book the kids' dentist follow-up",
    short_title: "Book kids' dentist",
    summary: "Dr. Ortiz's office wants a 6-month follow-up for both kids. Maya mentioned it on Dec 8.",
    urgency: "normal",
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
  card({
    id: "6b64456f-1ddc-4895-8974-9d5e274fa0db",
    intent: "decide",
    source_agent: "sage",
    title: "Renew alexrivers.dev for 3 years?",
    short_title: "Renew alexrivers.dev",
    summary: "Renews Feb 2. 3-year renewal saves $9 over yearly.",
    urgency: "normal",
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
  card({
    id: "722bc077-3229-4aad-a280-9e9f14087f07",
    intent: "act",
    source_agent: "sage",
    title: "Photo library backup is 2 weeks behind",
    short_title: "Photo backup 2 weeks behind",
    summary: "The NAS to cloud sync paused when the API token rotated.",
    urgency: "normal",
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
  card({
    id: "b015e774-70ba-417e-968c-70e339ece981",
    intent: "know",
    source_agent: "sage",
    title: "Relay: PR #79 is open and waiting on Priya's merge call",
    short_title: "PR #79 waiting on Priya",
    summary: "Wren approved. Nothing needed. Clears on open.",
    urgency: "normal",
    tags: ["relay", "board"],
    created_at: hoursAgo(2),
    components: [
      { type: "progress", label: "Approvals", value: 2, max: 2, tone: "ok" },
      { type: "link_list", links: [{ label: "PR #79 · board digest cards", href: "#", kind: "pr" }, { label: "relay #418", href: "#", kind: "board" }] },
    ],
    provenance: { basis: "GitHub PR #79", infoAge: hoursAgo(2) },
  }),
  card({
    id: "cbde6b6a-0aa2-4114-8f5e-4dc95c91ca6e",
    intent: "know",
    source_agent: "sage",
    title: "School is out Dec 22 – Jan 5",
    short_title: "School out Dec 22-Jan 5",
    summary: "Winter break starts Monday. Maya already arranged care for Dec 22–23.",
    urgency: "normal",
    tags: ["family", "kids"],
    created_at: hoursAgo(6),
    provenance: { basis: "School newsletter email, Dec 17", infoAge: hoursAgo(6) },
  }),

  // ───────────────────────── Dashboard ─────────────────────────
  card({
    id: "4a23efa5-a787-4baa-a35d-a9fee8e793a1",
    intent: "track",
    source_agent: "sage",
    title: "Today",
    short_title: "Today",
    dedupe_key: "today",
    summary: "Two stops this afternoon and Nina's concert tonight.",
    urgency: "normal",
    tags: ["today"],
    created_at: daysAgo(30),
    updated_at: ago(8),
    change_note: "Added Maya's pharmacy pickup",
    components: [
      {
        type: "agenda",
        items: [
          { at: todayAt(15, 0), end: todayAt(15, 30), title: "Pharmacy pickup for Maya", location: "Oak Street Pharmacy", status: "confirmed" },
          { at: todayAt(18, 30), end: todayAt(20, 0), title: "Nina's winter concert", location: "Riverside Elementary gym", who: "sage", status: "confirmed" },
        ],
      },
      {
        type: "checklist",
        items: [
          { label: "Pick up Maya's prescription after 3 PM", done: false },
          { label: "Move Nina's piano lesson to Thursday", done: true },
          { label: "Send Q4 invoice to Northwind", done: false },
        ],
      },
    ],
    provenance: { basis: "Today's calendar, reminders, Maya's messages", infoAge: ago(8) },
  }),
  card({
    id: "88428f68-4e1e-4902-b8fd-f662eb82a632",
    intent: "track",
    source_agent: "sage",
    title: "Daily calories",
    short_title: "Daily calories",
    summary: "Averaging 2,140 kcal over the last 14 days, 160 under the 2,300 goal.",
    urgency: "normal",
    tags: ["health", "nutrition"],
    dashboard: { section: "Health", span: "full", widget: "chart", order: 1 },
    created_at: daysAgo(40),
    updated_at: ago(35),
    change_note: "Logged lunch (580 kcal)",
    components: [
      {
        type: "stat_row",
        stats: [
          { label: "Today", value: "1,840 kcal", delta: "460 left", tone: "neutral" },
          { label: "14-day avg", value: "2,140 kcal", delta: "-160 vs goal", tone: "ok" },
          { label: "Protein avg", value: "148 g", delta: "+12 g", tone: "ok" },
        ],
      },
      {
        type: "chart",
        variant: "line",
        x: "day",
        goal: 2300,
        unit: "kcal",
        series: [
          { key: "kcal", label: "Calories" },
          { key: "avg", label: "7-day avg" },
        ],
        data: calorieSeries,
      },
    ],
    provenance: { basis: "Daily nutrition log", infoAge: ago(35) },
  }),
  card({
    id: "b93f56b2-df01-46fd-9392-fc713d827ee8",
    intent: "track",
    source_agent: "sage",
    title: "Weight trend",
    short_title: "Weight trend",
    summary: "184.4 lb this morning, down 6.8 lb since Oct 1 and on pace for the Feb goal.",
    urgency: "normal",
    tags: ["health"],
    dashboard: { section: "Health", span: "two-thirds", widget: "chart", order: 2 },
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
          { week: "Dec 15", weight: 185.0, trend: 185.6 },
          { week: "Dec 27", weight: 184.4, trend: 184.7 },
        ],
      },
    ],
    provenance: { basis: "Bathroom scale", infoAge: hoursAgo(9) },
  }),
  card({
    id: "5c8c7c41-4a78-4f4d-8994-0f4570c1b6a2",
    intent: "track",
    source_agent: "sage",
    title: "Daily steps",
    short_title: "Daily steps",
    summary: "Beating the 8,000 target five days running.",
    urgency: "normal",
    tags: ["health", "movement"],
    dashboard: { section: "Health", span: "third", widget: "stat", order: 3 },
    created_at: daysAgo(21),
    updated_at: hoursAgo(2),
    change_note: "Morning trail walk synced",
    components: [
      {
        type: "metric",
        label: "7-day average",
        value: "9,420",
        delta: "+14% vs goal",
        tone: "ok",
        note: "Today: 8,640 steps so far",
      },
      { type: "progress", label: "Today's goal", value: 8640, max: 8000, tone: "ok", note: "108%" },
    ],
    provenance: { basis: "Watch step sync", infoAge: hoursAgo(2) },
  }),
  card({
    id: "c6c5d1ab-7c0b-4d70-9c4c-b41d4649c9c4",
    intent: "track",
    source_agent: "sage",
    title: "Home server timeline",
    short_title: "Home server",
    summary: "Backups green; relay upgraded; VPN key rotation queued.",
    urgency: "normal",
    tags: ["infra", "home"],
    dashboard: { span: "half", widget: "timeline", order: 4 },
    created_at: daysAgo(14),
    updated_at: hoursAgo(3),
    change_note: "Nightly NAS snapshot verified",
    components: [
      {
        type: "timeline",
        events: [
          { at: hoursAgo(3), title: "Nightly NAS snapshot verified", detail: "0 errors, 1.4 TB synced", tone: "ok" },
          { at: daysAgo(2), title: "Relay upgraded to v0.9.2", detail: "41s zero-downtime restart", tone: "ok" },
          { at: daysAgo(5), title: "UPS battery test passed", detail: "34 min runtime at current load", tone: "neutral" },
          { at: daysAgo(9), title: "VPN auth key flagged for Jan 3 rotation", detail: "Waiting on decision card", tone: "warn" },
        ],
      },
    ],
    provenance: { basis: "Home server cron and relay logs", infoAge: hoursAgo(3) },
  }),
  card({
    id: "f8892b49-3192-4847-b74d-2f7ef53b310e",
    intent: "track",
    source_agent: "sage",
    title: "Upcoming shows & trips",
    short_title: "Upcoming shows",
    summary: "Three concerts and a spring weekend on the books for 2027.",
    urgency: "normal",
    tags: ["life", "concerts"],
    dashboard: { span: "half", widget: "agenda", order: 5 },
    created_at: daysAgo(12),
    updated_at: hoursAgo(6),
    components: [
      {
        type: "agenda",
        items: [
          { at: "2027-01-22T20:00:00", title: "Khruangbin at Moody Amphitheater", location: "Austin, TX · Section 103", status: "confirmed" },
          { at: "2027-03-14T19:30:00", title: "Japanese Breakfast", location: "ACL Live · 2 tickets", status: "confirmed" },
          { at: "2027-05-08T18:00:00", title: "Spring hill country weekend", location: "Fredericksburg cabin", status: "tentative" },
        ],
      },
    ],
    provenance: { basis: "Ticket confirmations and calendar", infoAge: hoursAgo(6) },
  }),
  card({
    id: "92439a7c-e174-4908-bd06-46b56dc69333",
    intent: "track",
    source_agent: "sage",
    title: "Reading list",
    short_title: "Reading list",
    summary: "4 of 12 books finished this year.",
    urgency: "normal",
    tags: ["life"],
    dashboard: { span: "third", widget: "stat", order: 6 },
    created_at: daysAgo(60),
    updated_at: daysAgo(8),
    components: [
      { type: "metric", label: "2026 books", value: "4 / 12", delta: "33%", tone: "neutral", note: "Reading: The Making of Prince of Persia" },
      { type: "progress", label: "Annual goal", value: 4, max: 12, tone: "neutral" },
    ],
    provenance: { basis: "Reading app", infoAge: daysAgo(8) },
  }),
  card({
    id: "1793e507-5f1d-4e06-9d79-73e0571edcf3",
    intent: "track",
    source_agent: "e2e-watcher",
    title: "E2E batches",
    short_title: "E2E batches",
    summary: "Batch 1 passed. Batch 2 at 854 of 891 routes.",
    urgency: "normal",
    tags: ["e2e", "northwind"],
    dashboard: { span: "third", widget: "standard", order: 7 },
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
  card({
    id: "ed558b63-351e-4afd-86fb-929269965cb6",
    intent: "track",
    source_agent: "pm-check",
    title: "Work log · week 51",
    short_title: "Work log, week 51",
    summary: "26.5 hours across 4 cards; full breakdown in drawer.",
    urgency: "normal",
    tags: ["northwind", "worklog"],
    dashboard: { span: "third", widget: "stat", order: 8 },
    created_at: daysAgo(4),
    updated_at: hoursAgo(1),
    components: [
      { type: "metric", label: "Logged hours", value: "26.5h", delta: "4 cards", tone: "ok", note: "4.5h pending on NW-1896" },
      {
        type: "table",
        columns: [
          { key: "card", label: "Card" },
          { key: "what", label: "What it actually was" },
          { key: "hours", label: "Hrs", align: "right" },
        ],
        rows: [
          { card: "NW-1880", what: "Rebuilt the invoice PDF renderer so totals stop wrapping", hours: 9 },
          { card: "NW-1896", what: "Webhook retries with backoff for the Stripe 429 storms", hours: { value: "4.5?", tone: "warn" } },
          { card: "NW-1902", what: "Admin search: indexed customer email + phone", hours: 8.5 },
          { card: "NW-1911", what: "Pairing with Dana on the migration dry run", hours: 4.5 },
        ],
      },
    ],
    provenance: { basis: "Work logs + git commits", infoAge: hoursAgo(1) },
  }),
  card({
    id: "0f6f8730-6b4d-48e0-a6a8-3f2c4e9b71a1",
    intent: "track",
    source_agent: "sage",
    title: "Monthly spend",
    short_title: "Monthly spend",
    summary: "$3,420 spent in December, $580 under the $4,000 monthly budget.",
    urgency: "normal",
    tags: ["money", "budget"],
    dashboard: { section: "Money", span: "two-thirds", widget: "chart", order: 10 },
    created_at: daysAgo(45),
    updated_at: hoursAgo(4),
    change_note: "Synced December card transactions",
    components: [
      {
        type: "stat_row",
        stats: [
          { label: "Spent", value: "$3,420", delta: "-14% vs budget", tone: "ok" },
          { label: "Remaining", value: "$580", delta: "4 days left", tone: "neutral" },
        ],
      },
      {
        type: "chart",
        variant: "bar",
        x: "month",
        goal: 4000,
        unit: "$",
        series: [{ key: "spend", label: "Spend" }],
        data: [
          { month: "Jul", spend: 3890 },
          { month: "Aug", spend: 3640 },
          { month: "Sep", spend: 4120 },
          { month: "Oct", spend: 3780 },
          { month: "Nov", spend: 3910 },
          { month: "Dec", spend: 3420 },
        ],
      },
      {
        type: "accordion",
        items: [
          {
            title: "Category breakdown",
            blocks: [
              {
                type: "table",
                columns: [
                  { key: "category", label: "Category" },
                  { key: "amount", label: "Spent", align: "right" },
                ],
                rows: [
                  { category: "Housing and utilities", amount: "$1,620" },
                  { category: "Groceries", amount: "$840" },
                  { category: "Dining", amount: "$410" },
                  { category: "Transport", amount: "$290" },
                  { category: "Other", amount: "$260" },
                ],
              },
            ],
          },
        ],
      },
    ],
    provenance: { basis: "Bank transaction feed", infoAge: hoursAgo(4) },
  }),
  card({
    id: "3e2c79a4-2c18-4d62-9c12-8b7a5e4d90c2",
    intent: "track",
    source_agent: "sage",
    title: "Bills due",
    short_title: "Bills due",
    summary: "$618 across 3 upcoming bills in the next 14 days.",
    urgency: "normal",
    tags: ["money", "bills"],
    dashboard: { section: "Money", span: "third", widget: "stat", order: 11 },
    created_at: daysAgo(20),
    updated_at: hoursAgo(2),
    change_note: "Server renewal added for tonight",
    components: [
      {
        type: "metric",
        label: "Next 14 days",
        value: "$618",
        delta: "3 bills",
        tone: "warn",
        note: "Next: Backup server ($240) tonight",
      },
      {
        type: "accordion",
        items: [
          {
            title: "Upcoming bills",
            blocks: [
              {
                type: "table",
                columns: [
                  { key: "bill", label: "Bill" },
                  { key: "due", label: "Due" },
                  { key: "amount", label: "Amount", align: "right" },
                ],
                rows: [
                  { bill: "Backup server", due: "Tonight", amount: "$240" },
                  { bill: "Electric utility", due: "Jan 4", amount: "$198" },
                  { bill: "Fiber internet", due: "Jan 9", amount: "$180" },
                ],
              },
            ],
          },
        ],
      },
    ],
    provenance: { basis: "Billing emails and autopay schedule", infoAge: hoursAgo(2) },
  }),

  // ───────────────────────── Responded / closed / history ─────────────────────────
  card({
    id: "d81257fa-3aaf-47fb-ad7e-e316ee660bd8",
    intent: "decide",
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
      { at: hoursAgo(6), who: "sage", kind: "created", note: "Card created" },
      { at: hoursAgo(3), who: "owner", kind: "responded", note: "Round 1: Approve" },
      { at: hoursAgo(3), who: "sage", kind: "done", note: "Marked Done: merged and posted on #409" },
      { at: hoursAgo(3), who: "system", kind: "delivered", note: "Wake ping delivered, Sage fetched the decision" },
    ],
    provenance: { basis: "GitHub PR #77", infoAge: hoursAgo(6) },
  }),
  card({
    id: "2714646c-62ff-45d4-94ba-a88cd92ccd48",
    intent: "decide",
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
      { at: hoursAgo(4), who: "pm-check", kind: "created", note: "Card created" },
      { at: ago(48), who: "owner", kind: "responded", note: "Round 1: Log 3h" },
      { at: ago(4), who: "system", kind: "delivered", note: "Wake ping failed (attempt 3): receiver timed out" },
    ],
    provenance: { basis: "git log", infoAge: hoursAgo(4) },
  }),
  card({
    id: "e6881293-fb9e-40ba-9fb6-f2e884dd8f26",
    intent: "decide",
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
  card({
    id: "9bef9dbd-459a-488f-bdf8-0a76f02c380c",
    intent: "act",
    source_agent: "pr-watcher",
    title: "Dependabot PRs piling up on old-portfolio",
    short_title: "Dependabot on old-portfolio",
    summary: "11 open Dependabot PRs.",
    urgency: "normal",
    tags: ["github"],
    created_at: daysAgo(2),
    status: "dismissed",
    decision: { id: "dec-dis", at: daysAgo(1), note: "That repo is archived. Stop watching it.", delivery: "acked", attempts: 1 },
    resolution: { kind: "Dismissed", at: daysAgo(1), detail: "“That repo is archived. Stop watching it.”" },
    provenance: { basis: "GitHub", infoAge: daysAgo(2) },
  }),
  card({
    id: "3cb62335-36e8-45c9-a02a-79ae61a3f80b",
    intent: "know",
    source_agent: "sage",
    title: "relay deployed v0.9.2 to the home server",
    short_title: "relay v0.9.2 deployed",
    summary: "Deploy finished in 41s.",
    urgency: "normal",
    tags: ["relay"],
    created_at: hoursAgo(5),
    status: "acknowledged",
    resolution: { kind: "Acknowledged", at: hoursAgo(4), detail: "Opened by Alex." },
    provenance: { basis: "Deploy log", infoAge: hoursAgo(5) },
  }),
  card({
    id: "8b532a8e-c510-4ce6-8022-82a73c2900b5",
    intent: "decide",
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
