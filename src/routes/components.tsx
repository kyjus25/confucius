import * as React from "react"
import { createFileRoute } from "@tanstack/react-router"
import { ArrowRightIcon, CheckIcon, Code2Icon, CopyIcon, EyeIcon, HourglassIcon, SparklesIcon } from "lucide-react"
import { toast } from "@/lib/toast"
import { copyText } from "@/lib/copy"
import type { Attachment, Block, Ticket, DeliveryStatus, Option, Resolution } from "@/lib/types"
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

import { useTickets } from "@/lib/queries"
import { ago, daysAgo, fromNow, hoursAgo } from "@/lib/format"
import { Page, PageTitle, SectionHeading } from "@/components/page"
import { BlockView, type BlockContext } from "@/components/blocks/blocks"
import { DashboardCard } from "@/components/ticket/dashboard-card"
import { DeliveryBadge, KindBadge, ResolutionBadge, deliveryMeta } from "@/components/ticket/meta"
import { DismissButton, OptionButtons, SnoozeMenu, StatusCheckButton } from "@/components/ticket/actions"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

export const Route = createFileRoute("/components")({
  component: ComponentsPage,
})

const BLOCK_SAMPLES: { name: string; purpose: string; block: Block }[] = [
  {
    name: "text",
    purpose: "Markdown-lite text.",
    block: {
      type: "text",
      body: "The rerun finished with **45 of 46** passing. The only failure is `auth/refresh-token` on the second rotation. See [relay #412](#) for Orin's read.",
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
        { key: "ticket", label: "Ticket" },
        { key: "what", label: "What it actually was" },
        { key: "hours", label: "Hours", align: "right" },
      ],
      rows: [
        { ticket: "NW-1880", what: "Rebuilt invoice PDF renderer", hours: { value: 6, tone: "ok" } },
        { ticket: "NW-1896", what: "Webhook backoff for Stripe 429s", hours: { value: "-", tone: "bad" } },
        { ticket: "NW-1902", what: "Admin customer search index", hours: { value: 8.5, tone: "warn" } },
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
      source: { label: "relay #412", href: "#", kind: "board" },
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
    purpose: "One highlighted fact.",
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
        { optionId: "a", label: "A · Stacked", image: { src: exampleShot("A · stacked tickets", 250), alt: "Example layout A", caption: "One question per screen" } },
        { optionId: "b", label: "B · Question first", recommended: true, image: { src: exampleShot("B · question first", 48), alt: "Example layout B", caption: "Yesterday one tap away" } },
        { optionId: "c", label: "C · Checklist", image: { src: exampleShot("C · checklist", 155, "list"), alt: "Example layout C", caption: "Single checklist" } },
      ],
      rows: [
        { criterion: "Effort", cells: { a: "Small: reorder existing tickets", b: "**Medium**: new drawer for yesterday", c: "Small: collapse to one list" } },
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
    purpose: "Inline attachment preview.",
    block: { type: "file", attachment_id: "demo-csv" },
  },
]

const DEMO_ATTACHMENTS: Attachment[] = [
  { id: "demo-csv", name: "northwind-week-50.csv", size: "3 KB", mime: "text/csv", from: "pm-check" },
  { id: "demo-pdf", name: "hosting-invoice-R0049-221.pdf", size: "84 KB", mime: "application/pdf", from: "sage" },
]

const DEMO_OPTIONS: Option[] = [
  { id: "a", label: "A · Stacked", detail: "Slowest, most focused" },
  { id: "b", label: "B · Question first", recommended: true, detail: "Recommended" },
  { id: "c", label: "C · Checklist", detail: "Fastest, least reflective" },
]

/** Context for interactive showcase blocks (comparison / file):
 * picks show as toasts instead of deciding a real ticket. */
function demoContext(): BlockContext {
  return {
    sourceAgent: "sage",
    attachments: DEMO_ATTACHMENTS,
    options: DEMO_OPTIONS,
    onPickOption: (optionId, value) => {
      const label = DEMO_OPTIONS.find((o) => o.id === optionId)?.label ?? optionId
      toast.success(value ? `${label}: ${value}` : label)
    },
  }
}

const SAMPLE_OPTION_TICKET: Ticket = {
  id: "demo-options",
  schema_version: SCHEMA_VERSION,
  created_at: hoursAgo(2),
  updated_at: hoursAgo(2),
  source_agent: "sage",
  kind: "decision",
  title: "Demo ticket for testing option patterns",
  summary: "Demo options.",
  urgency: "today",
  tags: ["demo"],
  status: "open",
  dedupe_key: "demo-options",
  links: [],
  relates_to: [],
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
      reference_id: "demo-options",
      title: "Demo installment due",
      start_at: fromNow(3 * 24 * 60),
      created_at: hoursAgo(2),
      updated_at: hoursAgo(2),
    },
    {
      id: "demo-event-2",
      reference_id: "demo-options",
      title: "Demo show night",
      start_at: fromNow(10 * 24 * 60),
      end_at: fromNow(10 * 24 * 60 + 120),
      created_at: hoursAgo(2),
      updated_at: hoursAgo(2),
    },
  ],
}


const SAMPLE_STEPPER_TICKET: Ticket = {
  ...SAMPLE_OPTION_TICKET,
  id: "demo-stepper",
  dedupe_key: "demo-stepper",
  title: "Demo ticket with three questions",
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
    <Card className="min-w-0 gap-4 py-5 shadow-none">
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
    </Card>
  )
}

function ComponentsPage() {
  const { data: tickets = [] } = useTickets()
  const dashboards = tickets.filter((c) => c.kind === "dashboard")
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
          <TabsTrigger value="options">Ticket options & exits</TabsTrigger>
          <TabsTrigger value="stages">Completion & delivery</TabsTrigger>
          <TabsTrigger value="dashboards">Dashboard & graphs</TabsTrigger>
        </TabsList>

        {/* 1. Typed block vocabulary */}
        <TabsContent value="blocks" className="space-y-4">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
            {BLOCK_SAMPLES.map((s) => (
              <BlockShowcase key={s.name} {...s} />
            ))}
          </div>
        </TabsContent>

        {/* 2. Ticket options & exits */}
        <TabsContent value="options" className="space-y-6">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
            <Card className="py-5 shadow-none">
              <CardHeader className="px-4">
                <CardTitle className="text-sm">List layout (ticket detail)</CardTitle>
                <CardDescription className="text-xs">Shortcuts 1-9. Custom always included.</CardDescription>
              </CardHeader>
              <CardContent className="px-4">
                <OptionButtons ticket={SAMPLE_OPTION_TICKET} layout="list" onSubmit={(a) => toast.success(a.map((x) => x.value ?? x.optionLabel).join(" · "))} />
              </CardContent>
            </Card>

            <div className="space-y-6">
              <Card className="py-5 shadow-none">
                <CardHeader className="px-4">
                  <CardTitle className="text-sm">Inline layout (expanded inbox row)</CardTitle>
                  <CardDescription className="text-xs">Detail in tooltip.</CardDescription>
                </CardHeader>
                <CardContent className="px-4">
                  <OptionButtons ticket={SAMPLE_OPTION_TICKET} layout="inline" onSubmit={(a) => toast.success(a.map((x) => x.value ?? x.optionLabel).join(" · "))} />
                </CardContent>
              </Card>

              <Card className="py-5 shadow-none">
                <CardHeader className="px-4">
                  <CardTitle className="text-sm">Ticket exits & controls</CardTitle>
                  <CardDescription className="text-xs">Snooze, dismiss, status check.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap items-center gap-2 px-4">
                  <SnoozeMenu ticket={SAMPLE_OPTION_TICKET} />
                  <DismissButton ticket={SAMPLE_OPTION_TICKET} variant="outline" />
                  <StatusCheckButton ticket={SAMPLE_OPTION_TICKET} variant="outline" />
                </CardContent>
              </Card>
            </div>
          </div>


          <Card className="py-5 shadow-none">
            <CardHeader className="px-4">
              <CardTitle className="text-sm">Multi-question stepper</CardTitle>
              <CardDescription className="text-xs"><code>questions: [...]</code>. One confirm at the end.</CardDescription>
            </CardHeader>
            <CardContent className="px-4">
              <OptionButtons
                ticket={SAMPLE_STEPPER_TICKET}
                layout="list"
                onSubmit={(a) => toast.success(`Sent ${a.length} answers`, { description: a.map((x) => x.value ?? x.optionLabel).join(" · ") })}
              />
            </CardContent>
          </Card>

          <Card className="py-5 shadow-none">
            <CardHeader className="px-4">
              <CardTitle className="text-sm">Ticket kinds</CardTitle>
              
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3 px-4">
              <KindBadge kind="decision" />
              <KindBadge kind="attention" />
              <KindBadge kind="fyi" />
              <KindBadge kind="dashboard" />
              <span className="text-muted-foreground">·</span>
              <Badge variant="outline" className="gap-1 border-warning/40 text-warning">
                <HourglassIcon className="size-3" />
                Stale (&gt;7d)
              </Badge>
              <Badge variant="outline" className="gap-1 text-muted-foreground">
                <EyeIcon className="size-3" />
                FYI
              </Badge>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. Completion stages & delivery */}
        <TabsContent value="stages" className="space-y-6">
          <section>
            <SectionHeading
              title="Decision delivery pipeline"
            />
            <Card className="py-5 shadow-none">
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
            </Card>
          </section>

          <section>
            <SectionHeading
              title="Ticket resolutions (closed & frozen)"
            />
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {resolutionKinds.map((r) => (
                <Card key={r.kind} className="gap-2 py-4 shadow-none">
                  <CardHeader className="px-4 pb-0">
                    <div className="flex items-center justify-between">
                      <ResolutionBadge kind={r.kind} />
                      <span className="text-xs text-muted-foreground">by {r.who}</span>
                    </div>
                  </CardHeader>
                  <CardContent className="px-4 text-xs leading-relaxed text-muted-foreground">{r.note}</CardContent>
                </Card>
              ))}
            </div>
          </section>

          <section>
            <SectionHeading title="Update-in-place & cross-agent rules" />
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
              <Card className="gap-2 py-4 shadow-none">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <SparklesIcon className="size-4 text-primary" />
                    Update in place
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 text-xs leading-relaxed text-muted-foreground">
                  Same <code className="font-mono">dedupe_key</code> updates the ticket.
                </CardContent>
              </Card>
              <Card className="gap-2 py-4 shadow-none">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="text-sm">Cross-agent suggestions</CardTitle>
                </CardHeader>
                <CardContent className="px-4 text-xs leading-relaxed text-muted-foreground">
                  Other agents suggest in thread. Owner mutates.
                </CardContent>
              </Card>
            </div>
          </section>
        </TabsContent>

        {/* 4. Dashboard & graphs */}
        <TabsContent value="dashboards" className="space-y-4">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
            {dashboards.map((c) => (
              <DashboardCard key={c.id} ticket={c} />
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </Page>
  )
}
