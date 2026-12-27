import * as React from "react"
import { createFileRoute } from "@tanstack/react-router"
import { ArrowRightIcon, CheckIcon, Code2Icon, CopyIcon, EyeIcon, HourglassIcon, SparklesIcon } from "lucide-react"
import { toast } from "@/lib/toast"
import { copyText } from "@/lib/copy"
import type { Attachment, Block, Card, DeliveryStatus, Option, Resolution } from "@/lib/types"
import { SCHEMA_VERSION } from "@/lib/types"
// Block examples below are documentation fixtures, not live data.
// Small inline SVG "screenshots" so image blocks have something to show.
function exampleShot(label: string, hue = 48, variant: "ui" | "chart" | "list" = "ui") {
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

import { useCards } from "@/lib/queries"
import { ago, daysAgo, fromNow, hoursAgo } from "@/lib/format"
import { Page, PageTitle, SectionHeading } from "@/components/page"
import { BlockView, type BlockContext } from "@/components/blocks/blocks"
import { ActivityTimeline } from "@/components/card/activity-timeline"
import type { AttachmentPreviewOverride } from "@/components/blocks/attachment-preview"
import { DashboardCard } from "@/components/card/dashboard-card"
import { BlockedChip, DeliveryBadge, ExpiredChip, IntentBadge, ResolutionBadge, deliveryMeta } from "@/components/card/meta"
import { CardRelationsSection } from "@/components/card/card-relations"
import { DismissButton, OptionButtons, SnoozeMenu, StatusCheckButton } from "@/components/card/actions"
import { Card as UiCard, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

export const Route = createFileRoute("/components")({
  component: ComponentsPage,
})

const BLOCK_SAMPLES: { name: string; purpose: string; block: Block }[] = [
  {
    name: "text",
    purpose: "Short safe markdown block (aim <=280 chars; move longer detail to accordion).",
    block: {
      type: "text",
      body: "The rerun finished with **45 of 46** passing.\n\n- Only failure: `auth/refresh-token` on the second rotation\n- See [relay #412](#) for Orin's read",
    },
  },
  {
    name: "stat_row",
    purpose: "Stat cards, optional sparkline.",
    block: {
      type: "stat_row",
      stats: [
        { label: "CI tests", value: "45/46", delta: "same as Tue", tone: "warn" },
        { label: "Coverage", value: "81.4%", delta: "+0.6%", tone: "ok", sparkline: [78, 79, 79.5, 80.2, 80.8, 81.4] },
        { label: "Flake rate", value: "6.1%", delta: "+1.2%", tone: "bad", sparkline: [2.0, 2.4, 3.1, 4.5, 4.9, 6.1] },
      ],
    },
  },
  {
    name: "table",
    purpose: "Sortable table, cell tones.",
    block: {
      type: "table",
      caption: "Work log",
      columns: [
        { key: "card", label: "Card" },
        { key: "what", label: "What it actually was" },
        { key: "hours", label: "Hours", align: "right" },
      ],
      rows: [
        { card: "NW-1880", what: "Rebuilt invoice PDF renderer", hours: { value: 6, tone: "ok" } },
        { card: "NW-1896", what: "Webhook backoff for Stripe 429s", hours: { value: "-", tone: "bad" } },
        { card: "NW-1902", what: "Admin customer search index", hours: { value: 8.5, tone: "warn" } },
      ],
    },
  },
  {
    name: "timeline",
    purpose: "Dated events, newest first.",
    block: {
      type: "timeline",
      events: [
        { at: ago(12), title: "CI rerun finished: still 1 failing", detail: "Run #2219", tone: "warn" },
        { at: hoursAgo(4), title: "Orin reviewed on relay #412", detail: "Called it a real regression" },
        { at: hoursAgo(9), title: "PR #75 opened", detail: "3 files, +146 −40", tone: "ok" },
      ],
    },
  },
  {
    name: "checklist",
    purpose: "Done/open checklist.",
    block: {
      type: "checklist",
      items: [
        { label: "Snapshot NAS volume", done: true },
        { label: "Verify remote matches main", done: true },
        { label: "Push unpushed branches", done: false },
        { label: "Delete local copy", done: false },
      ],
    },
  },
  {
    name: "diff_summary",
    purpose: "Files changed, +/- counts.",
    block: {
      type: "diff_summary",
      href: "#",
      files: [
        { path: "src/auth/refresh.ts", added: 84, removed: 31 },
        { path: "src/auth/session-store.ts", added: 22, removed: 9 },
        { path: "test/ci/auth.refresh.spec.ts", added: 40, removed: 0 },
      ],
    },
  },
  {
    name: "quote",
    purpose: "Excerpt with source link.",
    block: {
      type: "quote",
      body: "The refresh test is failing on the second rotation, which is exactly the code path this PR rewrites. I would not call this flaky.",
      author: "Orin on the relay board",
      source: { label: "relay #412", href: "/cards/demo-relay-412", kind: "board" },
    },
  },
  {
    name: "progress",
    purpose: "Progress bar.",
    block: {
      type: "progress",
      label: "Batch 2 · catalog routes",
      value: 854,
      max: 891,
      note: "~6 min left",
    },
  },
  {
    name: "key_value",
    purpose: "Definition list.",
    block: {
      type: "key_value",
      items: [
        { key: "Server", value: "Dedicated server · eu-central" },
        { key: "Avg load (30d)", value: "11% CPU · 3.1 / 64 GB RAM" },
        { key: "Lapses", value: "Tonight, 11:59 PM CST" },
      ],
    },
  },
  {
    name: "image",
    purpose: "Image with caption.",
    block: {
      type: "image",
      src: exampleShot("PR #75 · before / after", 48, "ui"),
      alt: "Example image",
      caption: "B: question first",
    },
  },
  {
    name: "link_list",
    purpose: "Typed source links.",
    block: {
      type: "link_list",
      title: "Related sources",
      links: [
        { label: "PR #75 · token refresh rewrite", href: "#", kind: "pr" },
        { label: "relay #412", href: "#", kind: "board" },
        { label: "NW-1896 · Webhook retries", href: "#", kind: "ticket" },
      ],
    },
  },
  {
    name: "callout",
    purpose: "One-line flag for one fact (title <=60, body <=140).",
    block: {
      type: "callout",
      tone: "money",
      title: "$240.00 / year, charged to card ••1009",
      body: "Charged on approval.",
    },
  },
  {
    name: "chart",
    purpose: "Bar, line, area. Optional goal.",
    block: {
      type: "chart",
      variant: "bar",
      x: "day",
      goal: 2300,
      unit: "kcal",
      series: [{ key: "kcal", label: "Calories" }],
      data: [
        { day: "Mon", kcal: 2210 },
        { day: "Tue", kcal: 2380 },
        { day: "Wed", kcal: 1990 },
        { day: "Thu", kcal: 2050 },
        { day: "Fri", kcal: 2420 },
        { day: "Sat", kcal: 2600 },
        { day: "Sun", kcal: 1380 },
      ],
    },
  },
  {
    name: "comparison",
    purpose: "Options as columns. Tap to choose.",
    block: {
      type: "comparison",
      columns: [
        { optionId: "a", label: "A · Stacked", image: { src: exampleShot("A · stacked cards", 250), alt: "Example layout A", caption: "One question per screen" } },
        { optionId: "b", label: "B · Question first", recommended: true, image: { src: exampleShot("B · question first", 48), alt: "Example layout B", caption: "Yesterday one tap away" } },
        { optionId: "c", label: "C · Checklist", image: { src: exampleShot("C · checklist", 155, "list"), alt: "Example layout C", caption: "Single checklist" } },
      ],
      rows: [
        { criterion: "Effort", cells: { a: "Small: reorder existing cards", b: "**Medium**: new drawer for yesterday", c: "Small: collapse to one list" } },
        { criterion: "Ships to", cells: { a: "Behind `daybreak.layout=a`", b: ["Flag `daybreak.layout=b`", "You only, first week"], c: "-" } },
      ],
    },
  },
  {
    name: "code",
    purpose: "Code, log, or diff excerpt.",
    block: {
      type: "code",
      language: "diff",
      title: "receiver/backoff.go",
      lineNumbers: true,
      maxLines: 8,
      highlightLines: [4],
      code: [
        "--- a/receiver/backoff.go",
        "+++ b/receiver/backoff.go",
        " const baseDelay = 100 * time.Millisecond",
        "-retry immediately on every wake ping",
        "+delay := backoffFor(attempt) // exponential, capped at 30s",
        " for {",
        "   err := deliver(ping)",
        "   if err == nil { break }",
        "+  sleep(delay)",
        "+  delay *= 2",
        " }",
        " ",
        " // last Thursday this loop retried every 5s and",
        " // hammered the wake relay for 11 minutes straight",
      ].join("\n"),
    },
  },
  {
    name: "results",
    purpose: "Pass/fail rows.",
    block: {
      type: "results",
      rows: [
        { name: "auth/refresh-token", status: "fail", meta: "38s", detail: "Second rotation, same as Tue" },
        { name: "checkout/cart-totals", status: "pass", meta: "4s" },
        { name: "webhook/retry-backoff", status: "flake", meta: "2/5 reruns", detail: "Passed on retry without code changes" },
        { name: "admin/customer-lookup", status: "skip", meta: "needs staging DB" },
        { name: "e2e/checkout-payment", status: "pending", detail: "Queued after auth suite" },
      ],
    },
  },
  {
    name: "agenda",
    purpose: "Upcoming items by time.",
    block: {
      type: "agenda",
      items: [
        { at: fromNow(4 * 24 * 60), title: "Christmas Eve dinner at the Rivers'", location: "The Rivers'", status: "tentative" },
        { at: fromNow(6 * 60), end: fromNow(7.5 * 60), title: "Nina's winter concert", location: "Riverside Elementary gym", who: "sage", status: "confirmed" },
        { at: fromNow(26 * 60), title: "Dentist follow-up, Dr. Ortiz", location: "5280 Bee Cave Rd", who: "sage", status: "conflict", href: "#" },
      ],
    },
  },
  {
    name: "file",
    purpose: "Inline attachment preview for images, PDFs, and text/CSV.",
    block: { type: "file", attachment_id: "demo-csv" },
  },
  {
    name: "divider",
    purpose: "Section separator with optional label.",
    block: { type: "divider", label: "Verification" },
  },
  {
    name: "badge_row",
    purpose: "Wrapping status pills (ok, warn, bad, info, neutral).",
    block: {
      type: "badge_row",
      badges: [
        { label: "48/48 green", tone: "ok" },
        { label: "Staging", tone: "info" },
        { label: "1 flake", tone: "warn" },
        { label: "2 blockers", tone: "bad" },
        { label: "v1.4.2", tone: "neutral" },
      ],
    },
  },
  {
    name: "before_after",
    purpose: "Side-by-side text or image comparison; stacks on mobile.",
    block: {
      type: "before_after",
      before: {
        label: "Before",
        image: { src: exampleShot("Before · 2-col table", 250, "list"), alt: "Before mobile layout", caption: "Cramped columns at 390px" },
        body: "Checkout P95 sat at **1,420ms** with shared worker fixtures.",
      },
      after: {
        label: "After",
        image: { src: exampleShot("After · single col", 155, "ui"), alt: "After mobile layout", caption: "Single-column cards at 390px" },
        body: "Checkout P95 dropped to **310ms** after per-worker isolation.",
      },
    },
  },
  {
    name: "metric",
    purpose: "Single prominent stat card.",
    block: {
      type: "metric",
      label: "Checkout P95 latency",
      value: "310ms",
      delta: "-78% vs last week",
      tone: "ok",
      note: "Measured across 5,000 production requests after cache warm-up.",
    },
  },
  {
    name: "steps",
    purpose: "Vertical workflow stepper (done, current, todo).",
    block: {
      type: "steps",
      items: [
        { title: "Isolate buyer fixtures", detail: "Committed on `main` (`9f4c2a1`).", status: "done" },
        { title: "Canary rollout (10%)", detail: "Watching error rate for 30 minutes.", status: "current" },
        { title: "Promote to 100% traffic", detail: "Scheduled after canary sign-off.", status: "todo" },
      ],
    },
  },
  {
    name: "key_points",
    purpose: "Highlighted takeaways list with check icons.",
    block: {
      type: "key_points",
      title: "Key takeaways",
      items: [
        "All **48 specs** passed across 3 consecutive runs on `main`",
        "Zero customer-facing errors observed during canary",
        "Rollback stays one-click until Monday 9:00 AM",
      ],
    },
  },
  {
    name: "calendar",
    purpose: "Month grid for any daily metric; select a day for detail and nested blocks.",
    block: {
      type: "calendar",
      month: "2026-12",
      title: "Daily steps",
      unit: "steps",
      days: [
        { date: "2026-12-07", value: 7820, label: "2,190 kcal" },
        { date: "2026-12-08", value: 9410, label: "2,150 kcal", tone: "ok", detail: "Morning 45m walk before standup." },
        { date: "2026-12-09", value: 6150, label: "2,310 kcal" },
        { date: "2026-12-10", value: 10340, label: "2,090 kcal", tone: "ok" },
        { date: "2026-12-12", value: 4120, label: "2,640 kcal", tone: "warn", detail: "Holiday dinner out; short walk after." },
        { date: "2026-12-14", value: 8650, label: "2,180 kcal" },
        { date: "2026-12-15", value: 11420, label: "2,110 kcal", tone: "ok" },
        { date: "2026-12-17", value: 7290, label: "2,240 kcal" },
        { date: "2026-12-19", value: 9840, label: "2,170 kcal" },
        { date: "2026-12-21", value: 12180, label: "2,210 kcal", tone: "ok", detail: "Long river trail loop." },
        { date: "2026-12-23", value: 8140, label: "2,260 kcal" },
        { date: "2026-12-24", value: 5280, label: "2,720 kcal", tone: "warn", detail: "Travel day and family dinner." },
        { date: "2026-12-25", value: 6420, label: "2,480 kcal", tone: "info", detail: "Neighborhood walk after lunch." },
        {
          date: "2026-12-26",
          value: 10840,
          label: "2,140 kcal",
          tone: "ok",
          detail: "Long trail walk before lunch; hit both step and calorie targets.",
          blocks: [
            {
              type: "stat_row",
              stats: [
                { label: "Calories", value: "2,140 kcal", delta: "-160 vs goal", tone: "ok" },
                { label: "Protein", value: "148 g", tone: "ok" },
              ],
            },
            {
              type: "key_value",
              items: [
                { key: "Activity", value: "Trail walk (6.4 km, 72 min)" },
                { key: "Active burn", value: "610 kcal" },
              ],
            },
          ],
        },
      ],
    },
  },
  {
    name: "map",
    purpose: "Static location pin with Directions link.",
    block: {
      type: "map",
      label: "Northwind Civic Hall",
      address: "410 Harbor Ridge Rd, Cedar Port, OR 97014",
      lat: 45.5231,
      lng: -122.6765,
    },
  },
  {
    name: "countdown",
    purpose: "Near deadline with start window (<=24h urgent tone).",
    block: {
      type: "countdown",
      label: "Northwind renewal window",
      start: daysAgo(3),
      target: fromNow(16 * 60),
      note: "Confirm before auto-billing triggers.",
    },
  },
  {
    name: "countdown",
    purpose: "Far deadline (>7d neutral tone, 14-day urgency window).",
    block: {
      type: "countdown",
      label: "Relay quarterly review",
      target: fromNow(11 * 24 * 60),
      note: "Draft slides due with Sage two days prior.",
    },
  },
  {
    name: "diff",
    purpose: "Line-level diff with add/remove tints and counts.",
    block: {
      type: "diff",
      title: "src/auth/refresh.ts",
      language: "ts",
      lines: [
        { kind: "context", text: "export async function rotateSession(sessionId: string) {" },
        { kind: "context", text: "  const record = await store.get(sessionId)" },
        { kind: "remove", text: "  if (!record) return null" },
        { kind: "remove", text: "  return issueToken(record.userId, record.token)" },
        { kind: "add", text: "  if (!record || record.revokedAt) return null" },
        { kind: "add", text: "  const nextToken = mintToken(record.userId)" },
        { kind: "add", text: "  await store.rotate(sessionId, nextToken)" },
        { kind: "add", text: "  return nextToken" },
        { kind: "context", text: "}" },
      ],
    },
  },
  {
    name: "gallery",
    purpose: "Responsive image grid with enlarge lightbox.",
    block: {
      type: "gallery",
      title: "Northwind checkout QA",
      images: [
        {
          src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEUlEQVR4nGP49u4BHDHg5AAAiHUhMerOiMsAAAAASUVORK5CYII=",
          alt: "Northwind mobile checkout at 390px width",
          caption: "Single-column checkout at 390px",
        },
        {
          src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEUlEQVR4nGN49Ok1HDHg5AAAgm8g9R7U8lkAAAAASUVORK5CYII=",
          alt: "Relay P95 latency trend after cache warm-up",
          caption: "P95 latency after warm-up",
        },
        {
          src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEUlEQVR4nGN4/uYbHDHg5AAAi0shbSd2JF4AAAAASUVORK5CYII=",
          alt: "Atlas pre-release checklist state",
          caption: "Pre-release checks on staging",
        },
      ],
    },
  },
  {
    name: "poll",
    purpose: "Interactive single-owner poll with live results bar.",
    block: {
      type: "poll",
      id: "demo-release-window",
      question: "When should Sage promote Northwind v2.4 to production?",
      options: [
        { id: "tonight", label: "Tonight at 8:00 PM", detail: "Low traffic window; Atlas on call" },
        { id: "tomorrow-am", label: "Tomorrow at 9:00 AM", detail: "Full team online for monitoring" },
        { id: "hold", label: "Hold until Monday", detail: "Wait for Wren's soak test report" },
      ],
      allow_change: true,
    },
  },
  {
    name: "form",
    purpose: "Interactive structured form with text, select, and date fields.",
    block: {
      type: "form",
      id: "demo-handoff-form",
      title: "Release handoff details",
      fields: [
        { id: "target-date", label: "Target deploy date", type: "date", required: true },
        {
          id: "region",
          label: "Primary rollout region",
          type: "select",
          required: true,
          options: ["us-east", "eu-central", "ap-southeast"],
          placeholder: "Select a region",
        },
        {
          id: "owner-note",
          label: "Note for Sage",
          type: "text",
          placeholder: "Any guardrails or timing notes",
          maxLength: 400,
        },
      ],
    },
  },
  {
    name: "accordion",
    purpose: "Collapsible detail sections (brief bullets, link out to full logs).",
    block: {
      type: "accordion",
      items: [
        {
          title: "Root cause",
          body: "## Session cookie race\n\nParallel workers shared one buyer fixture:\n- Worker 2 rotated the token mid-checkout\n- Worker 4 received `401` on confirm",
        },
        {
          title: "Verification",
          body: "3 consecutive passes on `main` after isolating buyer fixtures.",
          blocks: [
            {
              type: "results",
              rows: [
                { name: "checkout/confirm-order", status: "pass", meta: "19s" },
                { name: "billing/export-csv", status: "flake", meta: "retry 2/2" },
              ],
            },
          ],
        },
        {
          title: "Screenshot",
          blocks: [{ type: "file", attachment_id: "demo-shot" }],
        },
      ],
    },
  },
]

const DEMO_CSV_TEXT = [
  "ticket,owner,status,hours",
  "NW-1880,Alex Rivers,done,6.0",
  "NW-1896,Sage,review,3.5",
  "NW-1902,Atlas,in_progress,8.5",
  "NW-1910,Wren,done,2.0",
].join("\n")

const DEMO_CSV_URL = `data:text/csv;charset=utf-8,${encodeURIComponent(DEMO_CSV_TEXT)}`
const DEMO_SHOT_URL = exampleShot("Checkout · 390px", 155, "ui")

const DEMO_ATTACHMENTS: Attachment[] = [
  { id: "demo-csv", name: "northwind-week-50.csv", size: "3 KB", mime: "text/csv", from: "pm-check" },
  { id: "demo-shot", name: "checkout-mobile-390.png", size: "48 KB", mime: "image/png", from: "wren" },
  { id: "demo-pdf", name: "hosting-invoice-R0049-221.pdf", size: "84 KB", mime: "application/pdf", from: "sage" },
]

const DEMO_ATTACHMENT_PREVIEWS: Record<string, AttachmentPreviewOverride> = {
  "demo-csv": { inlineText: DEMO_CSV_TEXT, previewUrl: DEMO_CSV_URL, downloadUrl: DEMO_CSV_URL },
  "demo-shot": { previewUrl: DEMO_SHOT_URL, downloadUrl: DEMO_SHOT_URL },
}

const DEMO_OPTIONS: Option[] = [
  { id: "a", label: "A · Stacked", detail: "Slowest, most focused" },
  { id: "b", label: "B · Question first", recommended: true, detail: "Recommended" },
  { id: "c", label: "C · Checklist", detail: "Fastest, least reflective" },
]

/** Context for interactive showcase blocks (comparison / file):
 * picks show as toasts instead of deciding a real card. */
function demoContext(): BlockContext {
  return {
    sourceAgent: "sage",
    attachments: DEMO_ATTACHMENTS,
    attachmentPreviews: DEMO_ATTACHMENT_PREVIEWS,
    options: DEMO_OPTIONS,
    onPickOption: (optionId, value) => {
      const label = DEMO_OPTIONS.find((o) => o.id === optionId)?.label ?? optionId
      toast.success(value ? `${label}: ${value}` : label)
    },
  }
}

const SAMPLE_OPTION_CARD: Card = {
  id: "demo-options",
  schema_version: SCHEMA_VERSION,
  created_at: hoursAgo(2),
  updated_at: hoursAgo(2),
  source_agent: "sage",
  intent: "decide",
  title: "Demo card for testing option patterns",
  summary: "Demo options.",
  urgency: "today",
  tags: ["demo"],
  status: "open",
  dedupe_key: "demo-options",
  links: [],
  relates_to: [],
  relations: [],
  components: [],
  questions: [
    {
      id: "q1",
      prompt: "Approve the demo change?",
      options: [
        { id: "rec", label: "Approve", recommended: true, detail: "Recommended" },
        { id: "money", label: "Approve ($240)", detail: "Money / external send" },
        { id: "destroy", label: "Delete repo", destructive: true, detail: "Destructive" },
        { id: "exact-hours", label: "Log exact hours", detail: "Exact hours", input: { type: "number", step: 0.5, default: 4.5, unit: "h" } },
      ],
    },
  ],
  responses: [],
  provenance: { basis: "Component library demo", infoAge: hoursAgo(2), confidence: "high" },
  history: [],
  history_summary: [],
  chat: [],
  attachments: [],
  events: [
    {
      id: "demo-event-1",
      card_id: "demo-options",
      title: "Demo installment due",
      start_at: fromNow(3 * 24 * 60),
      created_at: hoursAgo(2),
      updated_at: hoursAgo(2),
    },
    {
      id: "demo-event-2",
      card_id: "demo-options",
      title: "Demo show night",
      start_at: fromNow(10 * 24 * 60),
      end_at: fromNow(10 * 24 * 60 + 120),
      created_at: hoursAgo(2),
      updated_at: hoursAgo(2),
    },
  ],
}


const SAMPLE_ACTIVITY_CARD: Pick<
  Card,
  "source_agent" | "history" | "history_summary" | "responses" | "chat" | "events"
> = {
  source_agent: "sage",
  history_summary: [
    "Opened from Relay #412 after the Northwind token refresh regression",
    "Alex Rivers approved keeping the merge hold until CI passes",
  ],
  events: [
    {
      id: "demo-act-ev-future",
      card_id: "demo-activity",
      source_agent: "sage",
      title: "Northwind release cutover window",
      start_at: fromNow(3 * 24 * 60),
      end_at: fromNow(3 * 24 * 60 + 90),
      created_at: hoursAgo(6),
      updated_at: hoursAgo(6),
    },
    {
      id: "demo-act-ev-past",
      card_id: "demo-activity",
      source_agent: "atlas",
      title: "Staging freeze deadline",
      start_at: daysAgo(1),
      created_at: daysAgo(2),
      updated_at: daysAgo(2),
    },
  ],
  responses: [
    {
      id: "demo-dec-1",
      round: 1,
      at: hoursAgo(2),
      optionId: "hold",
      optionLabel: "Keep merge hold",
      delivery: "acked",
      attempts: 1,
      lastAttemptAt: hoursAgo(2),
      answers: [
        {
          questionId: "q1",
          prompt: "Hold PR #75 until auth/refresh-token passes?",
          optionId: "hold",
          optionLabel: "Keep merge hold",
          displayLabel: "Keep merge hold",
        },
      ],
    },
  ],
  chat: [
    {
      id: "demo-chat-1",
      at: hoursAgo(4),
      from: "orin",
      body: "Second token rotation failed twice on staging too.",
      suggestion: {
        by: "orin",
        summary: "Attach the staging rotation trace from Relay #412.",
      },
    },
    {
      id: "demo-chat-2",
      at: ago(45),
      from: "owner",
      body: "Ping me once the fix lands on main.",
    },
  ],
  history: [
    { at: daysAgo(2), who: "sage", kind: "created", note: "Card created from Relay #412" },
    { at: hoursAgo(5), who: "sage", kind: "updated", note: "CI rerun finished: 45 of 46 passing" },
    { at: hoursAgo(2), who: "owner", kind: "responded", note: "Round 1: Keep merge hold" },
    { at: hoursAgo(2), who: "system", kind: "delivered", note: "Sage fetched the decision" },
    { at: ago(20), who: "owner", kind: "status_check", note: "Asked agent to check status" },
  ],
}

const SAMPLE_STEPPER_CARD: Card = {
  ...SAMPLE_OPTION_CARD,
  id: "demo-stepper",
  dedupe_key: "demo-stepper",
  title: "Demo card with three questions",
  summary: "Three questions.",
  questions: [
    {
      id: "q1",
      prompt: "What should I tell Priya to do with PR #75?",
      options: [
        { id: "hold", label: "Keep hold", recommended: true },
        { id: "close", label: "Close PR", destructive: true, allow_note: true },
      ],
    },
    {
      id: "q2",
      prompt: "How many hours should I log for the investigation?",
      options: [
        { id: "exact", label: "Log exact hours", detail: "Exact hours", input: { type: "number", step: 0.5, default: 2, unit: "h" } },
        { id: "none", label: "Don't log" },
      ],
    },
    {
      id: "q3",
      prompt: "Post the outcome back to the board thread?",
      options: [
        { id: "post", label: "Post it", recommended: true },
        { id: "quiet", label: "Keep it here" },
      ],
    },
  ],
}

const SAMPLE_RELATION_CARDS: Card[] = [
  {
    ...SAMPLE_OPTION_CARD,
    id: "demo-rel-root",
    dedupe_key: "demo-rel-root",
    source_agent: "sage",
    intent: "act",
    status: "open",
    title: "Provision Northwind read replica",
    summary: "Replica must be online before running migration.",
    relations: [],
  },
  {
    ...SAMPLE_OPTION_CARD,
    id: "demo-rel-mid",
    dedupe_key: "demo-rel-mid",
    source_agent: "atlas",
    intent: "decide",
    status: "responded",
    title: "Run Northwind schema migration",
    summary: "Waiting for replica provisioning to complete.",
    relations: [{ card_id: "demo-rel-root", kind: "blocked_by" }],
  },
  {
    ...SAMPLE_OPTION_CARD,
    id: "demo-rel-down",
    dedupe_key: "demo-rel-down",
    source_agent: "wren",
    intent: "act",
    status: "open",
    title: "Enable Relay webhook consumer",
    summary: "Turns on webhook traffic after API deploy.",
    relations: [],
  },
  {
    ...SAMPLE_OPTION_CARD,
    id: "demo-rel-peer",
    dedupe_key: "demo-rel-peer",
    source_agent: "orin",
    intent: "track",
    status: "done",
    title: "Northwind rollout checklist",
    summary: "Pre-flight checks complete.",
    relations: [],
  },
]

const SAMPLE_RELATION_CARD: Card = {
  ...SAMPLE_OPTION_CARD,
  id: "demo-rel-focus",
  dedupe_key: "demo-rel-focus",
  source_agent: "sage",
  intent: "decide",
  status: "open",
  title: "Deploy Northwind API v2",
  summary: "Blocked on schema migration and replica readiness.",
  relations: [
    { card_id: "demo-rel-mid", kind: "blocked_by" },
    { card_id: "demo-rel-down", kind: "blocks" },
    { card_id: "demo-rel-peer", kind: "related" },
    { card_id: "demo-rel-pending", kind: "related" },
  ],
  relation_targets: {
    "demo-rel-mid": {
      id: "demo-rel-mid",
      title: "Run Northwind schema migration",
      status: "responded",
      intent: "decide",
      urgency: "today",
    },
    "demo-rel-down": {
      id: "demo-rel-down",
      title: "Enable Relay webhook consumer",
      status: "open",
      intent: "act",
      urgency: "today",
    },
    "demo-rel-peer": {
      id: "demo-rel-peer",
      title: "Northwind rollout checklist",
      status: "done",
      intent: "track",
      urgency: "normal",
    },
  },
}

function BlockShowcase({ name, purpose, block }: { name: string; purpose: string; block: Block }) {
  const [showJson, setShowJson] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const json = JSON.stringify(block, null, 2)

  const copy = async () => {
    if (await copyText(json)) {
      setCopied(true)
      toast("Copied")
      setTimeout(() => setCopied(false), 1500)
    } else {
      toast.error("Copy failed, select the JSON and copy manually")
    }
  }

  return (
    <UiCard className="min-w-0 gap-4 py-5 shadow-none">
      <CardHeader className="px-4">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-primary">{name}</code>
            </CardTitle>
            <CardDescription className="text-xs">{purpose}</CardDescription>
          </div>
          <Button size="xs" variant="ghost" onClick={() => setShowJson((s) => !s)}>
            <Code2Icon />
            {showJson ? "Rendered" : "JSON"}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="px-4">
        {showJson ? (
          <div className="relative">
            <Button size="icon-xs" variant="ghost" className="absolute top-2 right-2" onClick={copy} aria-label="Copy JSON">
              {copied ? <CheckIcon /> : <CopyIcon />}
            </Button>
            <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed">{json}</pre>
          </div>
        ) : (
          <BlockView block={block} context={demoContext()} />
        )}
      </CardContent>
    </UiCard>
  )
}

function ComponentsPage() {
  const { data: cards = [] } = useCards()
  const dashboards = cards.filter((c) => c.intent === "track")
  const deliveryOrder: DeliveryStatus[] = ["recorded", "pinging", "delivered", "acked", "retrying", "failed"]
  const resolutionKinds: { kind: Resolution["kind"]; who: string; note: string }[] = [
    { kind: "Done", who: "Agent", note: "Agent closed it." },
    { kind: "Resolved", who: "Agent", note: "Closed without you." },
    { kind: "Dismissed", who: "Alex", note: "You dismissed it." },
    { kind: "Acknowledged", who: "Alex", note: "FYI opened." },
    { kind: "Withdrawn", who: "Agent", note: "Agent withdrew it." },
  ]

  return (
    <Page crumbs={[{ label: "Component library" }]}>
      <PageTitle
        title="Component library"
        description={`Schema v${SCHEMA_VERSION}`}
      />

      <Tabs defaultValue="blocks" className="space-y-6">
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="blocks">Block vocabulary ({BLOCK_SAMPLES.length})</TabsTrigger>
          <TabsTrigger value="options">Card options & exits</TabsTrigger>
          <TabsTrigger value="stages">Completion & delivery</TabsTrigger>
          <TabsTrigger value="dashboards">Dashboard & graphs</TabsTrigger>
        </TabsList>

        {/* 1. Typed block vocabulary */}
        <TabsContent value="blocks" className="space-y-4">
          <UiCard className="gap-3 py-4 shadow-none">
            <CardHeader className="px-4 pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-sm">Card best practices</CardTitle>
                <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                  Advisory warnings on POST/PATCH
                </Badge>
              </div>
              <CardDescription className="text-xs">
                Card face = decision or status plus stats/badges. Prefer structured blocks over paragraphs.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-2 px-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border bg-muted/30 p-2.5">
                <p className="font-medium text-foreground">Summary &amp; title</p>
                <p className="mt-0.5 text-muted-foreground">Title &lt;=60 chars. Summary 1-2 sentences, current state only.</p>
              </div>
              <div className="rounded-lg border bg-muted/30 p-2.5">
                <p className="font-medium text-foreground">Callout &amp; text</p>
                <p className="mt-0.5 text-muted-foreground">Callout one line (&lt;=140). Text &lt;=280 chars.</p>
              </div>
              <div className="rounded-lg border bg-muted/30 p-2.5">
                <p className="font-medium text-foreground">Accordion detail</p>
                <p className="mt-0.5 text-muted-foreground">Brief bullets only; link out to full logs via link_list.</p>
              </div>
              <div className="rounded-lg border bg-muted/30 p-2.5">
                <p className="font-medium text-foreground">One card, in place</p>
                <p className="mt-0.5 text-muted-foreground">One ask per card. Rewrite on update via dedupe_key.</p>
              </div>
            </CardContent>
          </UiCard>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
            {BLOCK_SAMPLES.map((s, i) => (
              <BlockShowcase key={`${s.name}-${i}`} {...s} />
            ))}
          </div>
        </TabsContent>

        {/* 2. Card options & exits */}
        <TabsContent value="options" className="space-y-6">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
            <UiCard className="py-5 shadow-none">
              <CardHeader className="px-4">
                <CardTitle className="text-sm">List layout (card detail)</CardTitle>
                <CardDescription className="text-xs">Shortcuts 1-9. Custom always included.</CardDescription>
              </CardHeader>
              <CardContent className="px-4">
                <OptionButtons card={SAMPLE_OPTION_CARD} layout="list" onSubmit={(a) => toast.success(a.map((x) => x.value ?? x.optionLabel).join(" · "))} />
              </CardContent>
            </UiCard>

            <div className="space-y-6">
              <UiCard className="py-5 shadow-none">
                <CardHeader className="px-4">
                  <CardTitle className="text-sm">Inline layout (expanded inbox row)</CardTitle>
                  <CardDescription className="text-xs">Detail in tooltip.</CardDescription>
                </CardHeader>
                <CardContent className="px-4">
                  <OptionButtons card={SAMPLE_OPTION_CARD} layout="inline" onSubmit={(a) => toast.success(a.map((x) => x.value ?? x.optionLabel).join(" · "))} />
                </CardContent>
              </UiCard>

              <UiCard className="py-5 shadow-none">
                <CardHeader className="px-4">
                  <CardTitle className="text-sm">Card exits & controls</CardTitle>
                  <CardDescription className="text-xs">Snooze, dismiss, status check.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap items-center gap-2 px-4">
                  <SnoozeMenu card={SAMPLE_OPTION_CARD} />
                  <DismissButton card={SAMPLE_OPTION_CARD} variant="outline" />
                  <StatusCheckButton card={SAMPLE_OPTION_CARD} variant="outline" />
                </CardContent>
              </UiCard>
            </div>
          </div>


          <UiCard className="py-5 shadow-none">
            <CardHeader className="px-4">
              <CardTitle className="text-sm">Multi-question stepper</CardTitle>
              <CardDescription className="text-xs"><code>questions: [...]</code>. One confirm at the end.</CardDescription>
            </CardHeader>
            <CardContent className="px-4">
              <OptionButtons
                card={SAMPLE_STEPPER_CARD}
                layout="list"
                onSubmit={(a) => toast.success(`Sent ${a.length} answers`, { description: a.map((x) => x.value ?? x.optionLabel).join(" · ") })}
              />
            </CardContent>
          </UiCard>

          <UiCard className="py-5 shadow-none">
            <CardHeader className="px-4">
              <CardTitle className="text-sm">Card intents</CardTitle>
              
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3 px-4">
              <IntentBadge intent="decide" />
              <IntentBadge intent="act" />
              <IntentBadge intent="know" />
              <IntentBadge intent="track" />
              <span className="text-muted-foreground">·</span>
              <BlockedChip card={SAMPLE_RELATION_CARD} />
              <Badge variant="outline" className="gap-1 border-warning/40 text-warning">
                <HourglassIcon className="size-3" />
                Stale (&gt;7d)
              </Badge>
              <ExpiredChip card={{ status: "open", expires_at: daysAgo(2) }} />
              <Badge variant="outline" className="gap-1 text-muted-foreground">
                <EyeIcon className="size-3" />
                FYI
              </Badge>
            </CardContent>
          </UiCard>

          <UiCard className="py-5 shadow-none">
            <CardHeader className="px-4">
              <CardTitle className="text-sm">Card relations & dependency chain</CardTitle>
              <CardDescription className="text-xs">
                <code>relations: [...]</code> with grouped links, indented blocker chains, and missing-target fallback.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-4">
              <CardRelationsSection
                card={SAMPLE_RELATION_CARD}
                allCards={[SAMPLE_RELATION_CARD, ...SAMPLE_RELATION_CARDS]}
                onOpenCard={(id) => toast(`Open card ${id}`)}
              />
            </CardContent>
          </UiCard>
        </TabsContent>

        {/* 3. Completion stages & delivery */}
        <TabsContent value="stages" className="space-y-6">
          <section>
            <SectionHeading
              title="Decision delivery pipeline"
            />
            <UiCard className="py-5 shadow-none">
              <CardContent className="space-y-5 px-4">
                <div className="flex flex-wrap items-center gap-2">
                  {(["recorded", "pinging", "delivered", "acked"] as DeliveryStatus[]).map((s, i) => (
                    <React.Fragment key={s}>
                      {i > 0 && <ArrowRightIcon className="size-3.5 text-muted-foreground" />}
                      <div className="rounded-lg border bg-muted/30 px-3 py-2">
                        <DeliveryBadge status={s} />
                      </div>
                    </React.Fragment>
                  ))}
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {deliveryOrder.map((s) => (
                    <div key={s} className="space-y-1 rounded-lg border p-3">
                      <DeliveryBadge status={s} attempts={s === "retrying" ? 3 : undefined} />
                      <p className="text-xs text-muted-foreground">{deliveryMeta[s].help}</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </UiCard>
          </section>

          <section>
            <SectionHeading
              title="Card resolutions (closed & frozen)"
            />
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {resolutionKinds.map((r) => (
                <UiCard key={r.kind} className="gap-2 py-4 shadow-none">
                  <CardHeader className="px-4 pb-0">
                    <div className="flex items-center justify-between">
                      <ResolutionBadge kind={r.kind} />
                      <span className="text-xs text-muted-foreground">by {r.who}</span>
                    </div>
                  </CardHeader>
                  <CardContent className="px-4 text-xs leading-relaxed text-muted-foreground">{r.note}</CardContent>
                </UiCard>
              ))}
            </div>
          </section>

          <section>
            <SectionHeading title="Activity timeline" />
            <UiCard className="py-5 shadow-none">
              <CardHeader className="px-4">
                <CardTitle className="text-sm">Unified events, responses, chat, and history</CardTitle>
                <CardDescription className="text-xs">
                  Upcoming calendar events pin to the top; past activity runs latest first.
                </CardDescription>
              </CardHeader>
              <CardContent className="px-4">
                <ActivityTimeline card={SAMPLE_ACTIVITY_CARD} showHeading={false} />
              </CardContent>
            </UiCard>
          </section>

          <section>
            <SectionHeading title="Update-in-place & cross-agent rules" />
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
              <UiCard className="gap-2 py-4 shadow-none">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <SparklesIcon className="size-4 text-primary" />
                    Update in place
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 text-xs leading-relaxed text-muted-foreground">
                  Same <code className="font-mono">dedupe_key</code> updates the card.
                </CardContent>
              </UiCard>
              <UiCard className="gap-2 py-4 shadow-none">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="text-sm">Cross-agent suggestions</CardTitle>
                </CardHeader>
                <CardContent className="px-4 text-xs leading-relaxed text-muted-foreground">
                  Other agents suggest in thread. Owner mutates.
                </CardContent>
              </UiCard>
            </div>
          </section>
        </TabsContent>

        {/* 4. Dashboard & graphs */}
        <TabsContent value="dashboards" className="space-y-4">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
            {dashboards.map((c) => (
              <DashboardCard key={c.id} card={c} />
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </Page>
  )
}
