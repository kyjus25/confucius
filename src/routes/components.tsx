import * as React from "react"
import { createFileRoute } from "@tanstack/react-router"
import { ArrowRightIcon, CheckIcon, Code2Icon, CopyIcon, EyeIcon, HourglassIcon, SparklesIcon } from "lucide-react"
import { toast } from "sonner"
import type { Block, Card as CardT, DeliveryStatus, Resolution } from "@/lib/types"
import { SCHEMA_VERSION } from "@/lib/types"
import { mockShot } from "@/lib/mock-data"
import { useStore } from "@/lib/store"
import { ago, daysAgo, hoursAgo } from "@/lib/format"
import { Page, PageTitle, SectionHeading } from "@/components/page"
import { BlockView } from "@/components/blocks/blocks"
import { DashboardCard } from "@/components/card/dashboard-card"
import { DeliveryBadge, KindBadge, ResolutionBadge, UrgencyBadge, deliveryMeta } from "@/components/card/meta"
import { DismissButton, OptionButtons, SnoozeMenu, StatusCheckButton } from "@/components/card/actions"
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
    purpose: "Markdown-lite paragraph with **bold**, *italic*, `code`, and links. No raw HTML from agents.",
    block: {
      type: "text",
      body: "The rerun finished with **45 of 46** passing. The only failure is `auth/refresh-token` on the second rotation — see [no-carrier #412](#) for Cosmo's read.",
    },
  },
  {
    name: "stat_row",
    purpose: "Big-number stat cards with label, delta, tone, and optional sparkline.",
    block: {
      type: "stat_row",
      stats: [
        { label: "Cherry tests", value: "45/46", delta: "same as Tue", tone: "warn" },
        { label: "Coverage", value: "81.4%", delta: "+0.6%", tone: "ok", sparkline: [78, 79, 79.5, 80.2, 80.8, 81.4] },
        { label: "Flake rate", value: "6.1%", delta: "+1.2%", tone: "bad", sparkline: [2.0, 2.4, 3.1, 4.5, 4.9, 6.1] },
      ],
    },
  },
  {
    name: "table",
    purpose: "Sortable client-side table with right-aligned numbers and cell tones (ok / warn / bad).",
    block: {
      type: "table",
      caption: "Click any column header to sort",
      columns: [
        { key: "ticket", label: "Ticket" },
        { key: "what", label: "What it actually was" },
        { key: "hours", label: "Hours", align: "right" },
      ],
      rows: [
        { ticket: "PB-1880", what: "Rebuilt invoice PDF renderer", hours: { value: 6, tone: "ok" } },
        { ticket: "PB-1896", what: "Webhook backoff for Stripe 429s", hours: { value: "—", tone: "bad" } },
        { ticket: "PB-1902", what: "Admin customer search index", hours: { value: 8.5, tone: "warn" } },
      ],
    },
  },
  {
    name: "timeline",
    purpose: "Dated events, newest first, with relative times and optional tones.",
    block: {
      type: "timeline",
      events: [
        { at: ago(12), title: "Cherry rerun finished — still 1 failing", detail: "Run #2219", tone: "warn" },
        { at: hoursAgo(4), title: "Cosmo reviewed on no-carrier #412", detail: "Called it a real regression" },
        { at: hoursAgo(9), title: "PR #75 opened", detail: "3 files, +146 −40", tone: "ok" },
      ],
    },
  },
  {
    name: "checklist",
    purpose: "Read-only progress checklist with done/open state and summary count.",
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
    purpose: "Files changed with +/- counts, proportional bar, and link out to GitHub.",
    block: {
      type: "diff_summary",
      href: "#",
      files: [
        { path: "src/auth/refresh.ts", added: 84, removed: 31 },
        { path: "src/auth/session-store.ts", added: 22, removed: 9 },
        { path: "test/cherry/auth.refresh.spec.ts", added: 40, removed: 0 },
      ],
    },
  },
  {
    name: "quote",
    purpose: "Attributed excerpt from a board post, email, or issue — always requires a source link.",
    block: {
      type: "quote",
      body: "The refresh test is failing on the second rotation, which is exactly the code path this PR rewrites. I would not call this flaky.",
      author: "Cosmo on the no-carrier board",
      source: { label: "no-carrier #412", href: "#", kind: "board" },
    },
  },
  {
    name: "progress",
    purpose: "Progress bar with label, fraction, percentage, and note.",
    block: {
      type: "progress",
      label: "Batch 2 · catalog routes",
      value: 854,
      max: 891,
      note: "~6 min left — a failure spawns a decision card",
    },
  },
  {
    name: "key_value",
    purpose: "Compact definition list for structured facts.",
    block: {
      type: "key_value",
      items: [
        { key: "Server", value: "AX41-NVMe · fsn1-dc14" },
        { key: "Avg load (30d)", value: "11% CPU · 3.1 / 64 GB RAM" },
        { key: "Lapses", value: "Tonight, 11:59 PM CST" },
      ],
    },
  },
  {
    name: "image",
    purpose: "Screenshot or mockup with caption. Consecutive image blocks auto-layout in a 2- or 3-column grid.",
    block: {
      type: "image",
      src: mockShot("PR #75 · before / after", 48, "ui"),
      alt: "UI mockup",
      caption: "B — question first, yesterday in a drawer",
    },
  },
  {
    name: "link_list",
    purpose: "Titled list of typed source links (PR, issue, board, ticket, email, Slack, doc).",
    block: {
      type: "link_list",
      title: "Related sources",
      links: [
        { label: "PR #75 · token refresh rewrite", href: "#", kind: "pr" },
        { label: "no-carrier #412", href: "#", kind: "board" },
        { label: "PB-1896 · Webhook retries", href: "#", kind: "ticket" },
      ],
    },
  },
  {
    name: "callout",
    purpose: "One highlighted fact: info, warn, risk, money, or deadline.",
    block: {
      type: "callout",
      tone: "money",
      title: "$240.00 / year, charged to Amex ••1009",
      body: "Charge happens when you approve. Muse updates the expired card on file first.",
    },
  },
  {
    name: "chart",
    purpose: "Graphs for dashboard & attention cards — supports bar, line (multi-series), and area with optional goal line.",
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
]

const SAMPLE_OPTION_CARD: CardT = {
  id: "demo-options",
  schema_version: SCHEMA_VERSION,
  created_at: hoursAgo(2),
  updated_at: hoursAgo(2),
  source_agent: "dex",
  kind: "decision",
  title: "Demo card for testing option patterns",
  summary: "Try any button below to see recommended styling, confirm dialogs, destructive warnings, and inline note capture.",
  urgency: "today",
  tags: ["demo"],
  status: "open",
  dedupe_key: "demo-options",
  links: [],
  relates_to: [],
  components: [],
  options: [
    { id: "rec", label: "Approve", recommended: true, detail: "One-tap recommended option (no extra confirm)" },
    { id: "confirm", label: "Approve ($240)", confirm: true, detail: "Approve + Confirm dialog (money / external send)" },
    { id: "note", label: "Request changes", allow_note: true, detail: "Opens a required note field before sending" },
    { id: "destroy", label: "Delete repo", destructive: true, confirm: true, detail: "Destructive styling + confirm dialog" },
  ],
  provenance: { basis: "Component library demo", infoAge: hoursAgo(2), confidence: "high" },
  history: [],
  history_summary: [],
  chat: [],
  attachments: [],
}

function BlockShowcase({ name, purpose, block }: { name: string; purpose: string; block: Block }) {
  const [showJson, setShowJson] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const json = JSON.stringify(block, null, 2)

  const copy = () => {
    navigator.clipboard?.writeText(json)
    setCopied(true)
    toast("Copied JSON payload")
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Card className="gap-4 py-5 shadow-none">
      <CardHeader className="px-5">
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
      <CardContent className="px-5">
        {showJson ? (
          <div className="relative">
            <Button size="icon-xs" variant="ghost" className="absolute top-2 right-2" onClick={copy} aria-label="Copy JSON">
              {copied ? <CheckIcon /> : <CopyIcon />}
            </Button>
            <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed">{json}</pre>
          </div>
        ) : (
          <BlockView block={block} />
        )}
      </CardContent>
    </Card>
  )
}

function ComponentsPage() {
  const { cards } = useStore()
  const dashboards = cards.filter((c) => c.kind === "dashboard")
  const deliveryOrder: DeliveryStatus[] = ["recorded", "pinging", "delivered", "acked", "retrying", "failed"]
  const resolutionKinds: { kind: Resolution["kind"]; who: string; note: string }[] = [
    { kind: "Done", who: "Justin", note: "Justin picked an option or replied. Frozen; wake ping sent." },
    { kind: "Resolved", who: "Agent", note: "Finished without your intervention (e.g., Shawn merged the PR)." },
    { kind: "Dismissed", who: "Justin", note: "Justin chose to ignore it and gave a reason. Sent to the agent." },
    { kind: "Acknowledged", who: "Justin", note: "FYI card opened — auto-cleared with an audit entry." },
    { kind: "Withdrawn", who: "Agent", note: "Pushing agent withdrew the card because it's no longer relevant." },
  ]

  return (
    <Page crumbs={[{ label: "Component library" }]}>
      <PageTitle
        title="Component library"
        description={`Everything agents can compose cards from (schema v${SCHEMA_VERSION}), plus ticket options, completion stages, delivery states, and dashboard cards.`}
      />

      <Tabs defaultValue="blocks" className="space-y-6">
        <TabsList>
          <TabsTrigger value="blocks">Block vocabulary ({BLOCK_SAMPLES.length})</TabsTrigger>
          <TabsTrigger value="options">Ticket options & exits</TabsTrigger>
          <TabsTrigger value="stages">Completion & delivery</TabsTrigger>
          <TabsTrigger value="dashboards">Dashboard & graphs</TabsTrigger>
        </TabsList>

        {/* 1. Typed block vocabulary */}
        <TabsContent value="blocks" className="space-y-4">
          <p className="max-w-2xl text-sm text-muted-foreground">
            Agents push cards composed from these typed blocks. Unknown block types are rejected at push time with a clear error; the renderer owns all styling. Toggle <strong>JSON</strong> on any block to inspect the wire format.
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            {BLOCK_SAMPLES.map((s) => (
              <BlockShowcase key={s.name} {...s} />
            ))}
          </div>
        </TabsContent>

        {/* 2. Ticket options & exits */}
        <TabsContent value="options" className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="py-5 shadow-none">
              <CardHeader className="px-5">
                <CardTitle className="text-sm">List layout (card detail)</CardTitle>
                <CardDescription className="text-xs">
                  Keyboard shortcuts 1–9, recommended highlight, confirm dialog, destructive guard, and optional/required note.
                </CardDescription>
              </CardHeader>
              <CardContent className="px-5">
                <OptionButtons card={SAMPLE_OPTION_CARD} layout="list" />
              </CardContent>
            </Card>

            <div className="space-y-6">
              <Card className="py-5 shadow-none">
                <CardHeader className="px-5">
                  <CardTitle className="text-sm">Inline layout (expanded inbox row)</CardTitle>
                  <CardDescription className="text-xs">Compact one-tap buttons for deciding without leaving the inbox list.</CardDescription>
                </CardHeader>
                <CardContent className="px-5">
                  <OptionButtons card={SAMPLE_OPTION_CARD} layout="inline" />
                </CardContent>
              </Card>

              <Card className="py-5 shadow-none">
                <CardHeader className="px-5">
                  <CardTitle className="text-sm">Card exits & controls</CardTitle>
                  <CardDescription className="text-xs">
                    Snooze (presets + date picker), Dismiss (always asks why), and Status check / Recalculate.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap items-center gap-2 px-5">
                  <SnoozeMenu card={SAMPLE_OPTION_CARD} />
                  <DismissButton card={SAMPLE_OPTION_CARD} variant="outline" />
                  <StatusCheckButton card={SAMPLE_OPTION_CARD} variant="outline" />
                </CardContent>
              </Card>
            </div>
          </div>

          <Card className="py-5 shadow-none">
            <CardHeader className="px-5">
              <CardTitle className="text-sm">Card kinds & urgency tokens</CardTitle>
              <CardDescription className="text-xs">Approval is not a separate kind — it's a decision card whose options include Approve (with or without Confirm).</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3 px-5">
              <KindBadge kind="decision" />
              <KindBadge kind="attention" />
              <KindBadge kind="fyi" />
              <KindBadge kind="dashboard" />
              <span className="text-muted-foreground">·</span>
              <UrgencyBadge urgency="now" />
              <UrgencyBadge urgency="today" />
              <UrgencyBadge urgency="whenever" />
              <span className="text-muted-foreground">·</span>
              <Badge variant="outline" className="gap-1 border-warning/40 text-warning">
                <HourglassIcon className="size-3" />
                Stale (&gt;7d)
              </Badge>
              <Badge variant="outline" className="gap-1 text-muted-foreground">
                <EyeIcon className="size-3" />
                Auto-clears on open
              </Badge>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. Completion stages & delivery */}
        <TabsContent value="stages" className="space-y-6">
          <section>
            <SectionHeading
              title="Decision delivery pipeline"
              description="Every decision, reply, or dismissal moves through explicit delivery states — never silently lost."
            />
            <Card className="py-5 shadow-none">
              <CardContent className="space-y-5 px-5">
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
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
              title="Card resolutions (closed & frozen)"
              description="Once closed, cards cannot be mutated. Materially new information creates a new card linked via Relates to."
            />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="gap-2 py-4 shadow-none">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <SparklesIcon className="size-4 text-primary" />
                    Same dedupe_key updates in place
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 text-xs leading-relaxed text-muted-foreground">
                  Pushing again with the same <code className="font-mono">dedupe_key</code> refreshes the summary/blocks and shows a one-line change note (<span className="text-primary">Updated 12m ago — CI went green</span>) instead of spawning a duplicate card.
                </CardContent>
              </Card>
              <Card className="gap-2 py-4 shadow-none">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="text-sm">Cross-agent suggestions</CardTitle>
                </CardHeader>
                <CardContent className="px-4 text-xs leading-relaxed text-muted-foreground">
                  If Cosmo or Nanobot pushes to a card owned by Muse, the update lands as a suggestion in the card's chat thread. Only the owning agent can mutate or close the card.
                </CardContent>
              </Card>
            </div>
          </section>
        </TabsContent>

        {/* 4. Dashboard & graphs */}
        <TabsContent value="dashboards" className="space-y-4">
          <p className="max-w-2xl text-sm text-muted-foreground">
            Dashboard cards carry metrics, checklists, progress bars, and charts that your agents keep current. They persist until dismissed (which tells the agent to stop tracking that metric), and go stale after 7 days without an update.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {dashboards.map((c) => (
              <DashboardCard key={c.id} card={c} />
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </Page>
  )
}
