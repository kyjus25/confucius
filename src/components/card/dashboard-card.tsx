import * as React from "react"
import { Link } from "@tanstack/react-router"
import { ChevronRightIcon, ClockIcon, HourglassIcon, MoreHorizontalIcon, ZapIcon } from "lucide-react"
import { cardFileAttachments } from "@/lib/card-attachments"
import type { Card, ContentBlock, Tone } from "@/lib/types"
import { clock, parseDeadline, relative, isStale } from "@/lib/format"
import { partitionDashboardFace } from "@/lib/card-summary"
import { resolveDashboardLayout, type ResolvedDashboardLayout } from "@/lib/dashboard"
import { useCheckStatus, useRespond, useSubmitBlock } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { Blocks, LazyChartBlock, MarkdownLite, type BlockContext } from "@/components/blocks/blocks"
import { Card as UiCard, CardContent, CardDescription, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DismissDialog, preloadDialogs } from "./lazy-dialogs"
import { preloadCardDrawer } from "./card-drawer"
import { AgentAvatar, BlockedChip, DeadlineChip, EventChip, ExpiredChip } from "./meta"
import { CardQueuedBadge } from "@/components/offline-banner"

const loadCardMenu = () => import("./dashboard-card-menu")
const DashboardCardMenu = React.lazy(() => loadCardMenu().then((m) => ({ default: m.DashboardCardMenu })))

export function preloadDashboardCardMenu() {
  void loadCardMenu()
}

// Pixel-identical stand-in for DashboardCardMenu's 3-dot trigger.
// Rendered before first open AND as the Suspense fallback while the
// menu chunk loads so the trigger never disappears or shifts.
export function DashboardCardMenuTrigger({
  busy = false,
  onActivate,
}: {
  busy?: boolean
  onActivate?: () => void
}) {
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      className="text-muted-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground"
      aria-label="Card actions"
      aria-haspopup="menu"
      aria-expanded={busy}
      aria-busy={busy || undefined}
      data-state={busy ? "open" : "closed"}
      onMouseEnter={preloadDashboardCardMenu}
      onFocus={preloadDashboardCardMenu}
      onPointerDown={preloadDashboardCardMenu}
      onTouchStart={preloadDashboardCardMenu}
      onClick={onActivate}
    >
      <MoreHorizontalIcon />
    </Button>
  )
}

const TIMELINE_FACE_LIMIT = 4
const AGENDA_FACE_LIMIT = 4

const statToneText: Record<Tone, string> = {
  ok: "text-success",
  warn: "text-warning",
  bad: "text-destructive",
  neutral: "text-muted-foreground",
}

const statToneDot: Record<Tone, string> = {
  ok: "bg-success",
  warn: "bg-warning",
  bad: "bg-destructive",
  neutral: "bg-muted-foreground/45",
}

const statTonePill: Record<Tone, string> = {
  ok: "border-success/30 bg-success/10 text-success",
  warn: "border-warning/35 bg-warning/10 text-warning",
  bad: "border-destructive/30 bg-destructive/10 text-destructive",
  neutral: "border-border bg-muted/60 text-muted-foreground",
}

const agendaStatusDot: Record<"confirmed" | "tentative" | "conflict", string> = {
  confirmed: "bg-success",
  tentative: "bg-warning",
  conflict: "bg-destructive",
}

interface StatItem {
  label: string
  value: string
  delta?: string
  tone: Tone
  note?: string
  sparkline?: number[]
}

function safeTone(tone: unknown): Tone {
  return tone === "ok" || tone === "warn" || tone === "bad" || tone === "neutral" ? tone : "neutral"
}

function collectStatItems(blocks: readonly ContentBlock[]): StatItem[] {
  const out: StatItem[] = []
  for (const b of blocks) {
    if (b.type === "metric") {
      out.push({
        label: b.label,
        value: b.value,
        delta: b.delta,
        tone: safeTone(b.tone),
        note: b.note,
      })
    } else if (b.type === "stat_row" && Array.isArray(b.stats)) {
      for (const s of b.stats) {
        if (!s || typeof s !== "object") continue
        out.push({
          label: String(s.label ?? ""),
          value: String(s.value ?? ""),
          delta: typeof s.delta === "string" ? s.delta : undefined,
          tone: safeTone(s.tone),
          sparkline: Array.isArray(s.sparkline) ? s.sparkline : undefined,
        })
      }
    }
  }
  return out
}

function MiniSparkline({ data, tone }: { data: number[]; tone: Tone }) {
  const safe = data.filter((n): n is number => typeof n === "number" && Number.isFinite(n))
  if (safe.length < 2) return null
  const min = Math.min(...safe)
  const max = Math.max(...safe)
  const w = 68
  const h = 22
  const pts = safe.map((d, i) => `${(i / (safe.length - 1)) * w},${h - ((d - min) / (max - min || 1)) * h}`).join(" ")
  return (
    <svg viewBox={`-2 -2 ${w + 4} ${h + 4}`} className={cn("h-5 w-14 shrink-0 overflow-visible sm:w-16", statToneText[tone])} aria-hidden>
      <polygon points={`${pts} ${w},${h} 0,${h}`} fill="currentColor" opacity={0.14} stroke="none" />
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function StatWidgetBody({
  stats,
  supportingBlocks,
  context,
}: {
  stats: StatItem[]
  supportingBlocks: ContentBlock[]
  context: BlockContext
}) {
  if (stats.length === 1) {
    const s = stats[0]
    return (
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{s.label}</p>
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="tabular text-3xl leading-none font-semibold tracking-tight sm:text-4xl [overflow-wrap:anywhere]">
              {s.value}
            </span>
            {s.delta && (
              <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium tabular", statTonePill[s.tone])}>
                {s.delta}
              </span>
            )}
            {s.sparkline && s.sparkline.length > 1 && <MiniSparkline data={s.sparkline} tone={s.tone} />}
          </div>
          {s.note && <p className="text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere]">{s.note}</p>}
        </div>
        {supportingBlocks.length > 0 && <Blocks blocks={supportingBlocks} className="gap-3" context={context} />}
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3.5">
      <div
        className={cn(
          "grid min-w-0 grid-cols-1 gap-3",
          stats.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3",
        )}
      >
        {stats.map((s, i) => (
          <div key={`${i}-${s.label}`} className="flex min-w-0 flex-col gap-1 rounded-lg bg-muted/35 px-3 py-2.5">
            <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{s.label}</span>
            <div className="flex min-w-0 items-baseline justify-between gap-2">
              <span className="tabular text-2xl leading-none font-semibold tracking-tight [overflow-wrap:anywhere]">
                {s.value}
              </span>
              {s.sparkline && s.sparkline.length > 1 && <MiniSparkline data={s.sparkline} tone={s.tone} />}
            </div>
            {s.delta && <span className={cn("tabular text-xs font-medium [overflow-wrap:anywhere]", statToneText[s.tone])}>{s.delta}</span>}
            {s.note && <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">{s.note}</p>}
          </div>
        ))}
      </div>
      {supportingBlocks.length > 0 && <Blocks blocks={supportingBlocks} className="gap-3" context={context} />}
    </div>
  )
}

function ChartWidgetBody({
  chart,
  stats,
  span,
  supportingBlocks,
  context,
}: {
  chart: Extract<ContentBlock, { type: "chart" }>
  stats: StatItem[]
  span: ResolvedDashboardLayout["span"]
  supportingBlocks: ContentBlock[]
  context: BlockContext
}) {
  const heightClass = span === "full" ? "min-h-56 sm:min-h-64" : "min-h-52"
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3.5">
      {stats.length > 0 && (
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(min(8.5rem,100%),1fr))] sm:gap-3">
          {stats.slice(0, 4).map((s, i) => (
            <div key={`${i}-${s.label}`} className="flex min-w-0 items-baseline justify-between gap-2 rounded-lg bg-muted/35 px-3 py-2 sm:flex-col sm:items-start sm:gap-0.5">
              <span className="text-[11px] font-medium text-muted-foreground [overflow-wrap:anywhere]">{s.label}</span>
              <div className="flex items-baseline gap-2">
                <span className="tabular text-lg leading-tight font-semibold tracking-tight sm:text-xl">{s.value}</span>
                {s.delta && <span className={cn("tabular text-xs font-medium", statToneText[s.tone])}>{s.delta}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <LazyChartBlock {...chart} className={heightClass} />
      </div>
      {supportingBlocks.length > 0 && <Blocks blocks={supportingBlocks} className="gap-3" context={context} />}
    </div>
  )
}

function formatTimelineTime(at: string): string {
  const d = parseDeadline(at)
  if (Number.isNaN(d.getTime())) return at
  const diffDays = Math.abs(Date.now() - d.getTime()) / (24 * 60 * 60 * 1000)
  if (diffDays <= 6) return relative(at)
  return d.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
  })
}

function CompactTimelineBody({
  events,
  supportingBlocks,
  context,
}: {
  events: Extract<ContentBlock, { type: "timeline" }>["events"]
  supportingBlocks: ContentBlock[]
  context: BlockContext
}) {
  const visible = events.slice(0, TIMELINE_FACE_LIMIT)
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3.5">
      <ol className="relative space-y-3 pl-5 before:absolute before:top-1.5 before:bottom-1.5 before:left-[5px] before:w-px before:bg-border">
        {visible.map((e, i) => {
          const tone = safeTone(e.tone)
          const dotClass = e.tone ? statToneDot[tone] : i === 0 ? "bg-primary" : "bg-muted-foreground/35"
          return (
            <li key={`${i}-${e.title}`} className="relative min-w-0">
              <span className={cn("absolute top-1.5 -left-5 size-[11px] rounded-full border-2 border-card", dotClass)} />
              <div className="flex flex-wrap items-baseline justify-between gap-x-2.5 gap-y-0.5">
                <p className="min-w-0 text-sm leading-snug font-medium [overflow-wrap:anywhere]">{e.title}</p>
                {e.at && (
                  <time suppressHydrationWarning className="shrink-0 text-xs text-muted-foreground tabular">
                    {formatTimelineTime(e.at)}
                  </time>
                )}
              </div>
              {e.detail && <p className="line-clamp-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{e.detail}</p>}
            </li>
          )
        })}
      </ol>
      {supportingBlocks.length > 0 && <Blocks blocks={supportingBlocks} className="gap-3" context={context} />}
    </div>
  )
}

function formatAgendaWhen(at: string, end?: string): string {
  const d = parseDeadline(at)
  if (Number.isNaN(d.getTime())) return at
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(at)
  const day = d.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
  })
  if (dateOnly) return day
  const startClock = clock(at)
  if (!end) return `${day} · ${startClock}`
  const endDate = parseDeadline(end)
  if (Number.isNaN(endDate.getTime()) || endDate.toDateString() !== d.toDateString()) return `${day} · ${startClock}`
  return `${day} · ${startClock} to ${clock(end)}`
}

function CompactAgendaBody({
  items,
  supportingBlocks,
  context,
}: {
  items: Extract<ContentBlock, { type: "agenda" }>["items"]
  supportingBlocks: ContentBlock[]
  context: BlockContext
}) {
  const sorted = [...items].sort((a, b) => parseDeadline(a.at).getTime() - parseDeadline(b.at).getTime())
  const now = Date.now()
  const upcoming = sorted.filter((it) => {
    const t = parseDeadline(it.end ?? it.at).getTime()
    return Number.isNaN(t) || t >= now - 60 * 60 * 1000
  })
  const visible = (upcoming.length > 0 ? upcoming : sorted).slice(0, AGENDA_FACE_LIMIT)

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3.5">
      <ol className="relative space-y-3 pl-5 before:absolute before:top-1.5 before:bottom-1.5 before:left-[5px] before:w-px before:bg-border">
        {visible.map((item, i) => {
          const status = item.status === "tentative" || item.status === "conflict" ? item.status : "confirmed"
          return (
            <li key={`${i}-${item.title}`} className="relative min-w-0">
              <span className={cn("absolute top-1.5 -left-5 size-[11px] rounded-full border-2 border-card", agendaStatusDot[status])} />
              <div className="flex flex-wrap items-baseline justify-between gap-x-2.5 gap-y-0.5">
                <p className="min-w-0 text-sm leading-snug font-medium [overflow-wrap:anywhere]">{item.title}</p>
                <time suppressHydrationWarning className="shrink-0 text-xs text-muted-foreground tabular">
                  {formatAgendaWhen(item.at, item.end)}
                </time>
              </div>
              {item.location && (
                <p className="line-clamp-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{item.location}</p>
              )}
            </li>
          )
        })}
      </ol>
      {supportingBlocks.length > 0 && <Blocks blocks={supportingBlocks} className="gap-3" context={context} />}
    </div>
  )
}

export function DashboardCard({
  card,
  className,
  onOpen,
  layout,
}: {
  card: Card
  className?: string
  onOpen?: () => void
  layout?: ResolvedDashboardLayout
}) {
  const statusCheck = useCheckStatus()
  const respond = useRespond()
  const submitBlock = useSubmitBlock()
  const frozen = card.status !== "open" && card.status !== "snoozed" && card.status !== "responded"
  const [dismissing, setDismissing] = React.useState(false)
  const [menu, setMenu] = React.useState<{ mounted: boolean; open: boolean }>({ mounted: false, open: false })
  const stale = isStale(card.updated_at)

  const resolved = React.useMemo(() => layout ?? resolveDashboardLayout(card), [layout, card])
  const face = React.useMemo(
    () => partitionDashboardFace(card.summary, card.components),
    [card.summary, card.components],
  )

  const blockContext: BlockContext = {
    cardId: card.id,
    sourceAgent: card.source_agent,
    attachments: cardFileAttachments(card),
    options: card.questions.flatMap((q) => q.options),
    disabled: card.status !== "open",
    frozen,
    blockSubmissions: card.block_submissions,
    onSubmitBlock: (blockId, body) => submitBlock.mutateAsync({ id: card.id, blockId, body }),
    onPickOption: (optionId, value) => {
      const q = card.questions.find((qq) => qq.options.some((o) => o.id === optionId))
      const o = q?.options.find((oo) => oo.id === optionId)
      if (q && o && card.questions.length === 1)
        respond.mutate({ id: card.id, answers: [{ questionId: q.id, prompt: q.prompt, optionId: o.id, optionLabel: o.label, value }] })
    },
  }

  // Decide specialized widget rendering and compute any extra clipped items for the footer detail count.
  const chartBlock =
    resolved.widget === "chart"
      ? face.faceBlocks.find((b): b is Extract<ContentBlock, { type: "chart" }> => b.type === "chart")
      : undefined
  const timelineBlock =
    resolved.widget === "timeline"
      ? face.faceBlocks.find((b): b is Extract<ContentBlock, { type: "timeline" }> => b.type === "timeline")
      : undefined
  const agendaBlock =
    resolved.widget === "agenda"
      ? face.faceBlocks.find((b): b is Extract<ContentBlock, { type: "agenda" }> => b.type === "agenda")
      : undefined
  const statItems =
    resolved.widget === "stat" || resolved.widget === "chart" ? collectStatItems(face.faceBlocks) : []

  let extraHidden = 0
  let widgetBody: React.ReactNode = null

  if (resolved.widget === "chart" && chartBlock) {
    const rest = face.faceBlocks.filter((b) => b !== chartBlock && b.type !== "stat_row" && b.type !== "metric")
    const supporting = rest.slice(0, 1)
    extraHidden += Math.max(0, rest.length - supporting.length)
    widgetBody = (
      <ChartWidgetBody
        chart={chartBlock}
        stats={statItems}
        span={resolved.span}
        supportingBlocks={supporting}
        context={blockContext}
      />
    )
  } else if (resolved.widget === "stat" && statItems.length > 0) {
    const rest = face.faceBlocks.filter((b) => b.type !== "stat_row" && b.type !== "metric")
    const supporting = rest.slice(0, 2)
    extraHidden += Math.max(0, rest.length - supporting.length)
    widgetBody = <StatWidgetBody stats={statItems} supportingBlocks={supporting} context={blockContext} />
  } else if (resolved.widget === "timeline" && timelineBlock && Array.isArray(timelineBlock.events) && timelineBlock.events.length > 0) {
    const rest = face.faceBlocks.filter((b) => b !== timelineBlock)
    const supporting = rest.slice(0, 1)
    extraHidden += Math.max(0, rest.length - supporting.length)
    if (timelineBlock.events.length > TIMELINE_FACE_LIMIT) extraHidden += 1
    widgetBody = <CompactTimelineBody events={timelineBlock.events} supportingBlocks={supporting} context={blockContext} />
  } else if (resolved.widget === "agenda" && agendaBlock && Array.isArray(agendaBlock.items) && agendaBlock.items.length > 0) {
    const rest = face.faceBlocks.filter((b) => b !== agendaBlock)
    const supporting = rest.slice(0, 1)
    extraHidden += Math.max(0, rest.length - supporting.length)
    if (agendaBlock.items.length > AGENDA_FACE_LIMIT) extraHidden += 1
    widgetBody = <CompactAgendaBody items={agendaBlock.items} supportingBlocks={supporting} context={blockContext} />
  } else if (face.faceBlocks.length > 0) {
    widgetBody = <Blocks blocks={face.faceBlocks} className="min-h-0 flex-1 gap-3.5 sm:gap-4" context={blockContext} />
  }

  const hasBody = widgetBody !== null
  const hiddenDetailCount = face.hiddenDetailCount + extraHidden
  const showChangeNote = Boolean(card.change_note && !stale)
  const showFooter = showChangeNote || hiddenDetailCount > 0

  return (
    <UiCard
      data-widget={resolved.widget}
      data-span={resolved.span}
      onMouseEnter={() => {
        preloadCardDrawer()
        preloadDialogs()
      }}
      onPointerDown={() => {
        preloadCardDrawer()
      }}
      onTouchStart={() => {
        preloadCardDrawer()
      }}
      className={cn(
        "h-full min-w-0 gap-0 overflow-hidden py-0 shadow-none transition-colors",
        onOpen && "cursor-pointer hover:border-foreground/20",
        className,
      )}
      onClick={
        onOpen
          ? (e) => {
              if ((e.target as HTMLElement).closest("button, a, input, select, textarea, [role='button'], [data-no-drawer]")) return
              onOpen()
            }
          : undefined
      }
    >
      <div
        className={cn(
          "space-y-2 px-4 pt-3.5 pb-3 sm:px-5 sm:pt-4 sm:pb-3.5",
          (hasBody || showFooter) && "border-b border-border/50",
        )}
      >
        {/* Row 1: Title + top-right avatar/menu (never collides on narrow viewports) */}
        <div className="flex items-start justify-between gap-2.5">
          <CardTitle className="min-w-0 flex-1 text-[15px] leading-snug font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-sm">
            {onOpen ? (
              <button
                type="button"
                onClick={onOpen}
                className="line-clamp-2 text-left hover:underline underline-offset-4"
              >
                {card.title}
              </button>
            ) : (
              <Link
                to="/cards/$cardId"
                params={{ cardId: card.id }}
                className="line-clamp-2 hover:underline underline-offset-4"
              >
                {card.title}
              </Link>
            )}
          </CardTitle>
          <div className="-mt-0.5 -mr-1.5 flex shrink-0 items-center gap-1">
            <AgentAvatar id={card.source_agent} className="size-5 text-[9px]" />
            {menu.mounted ? (
              <React.Suspense
                fallback={
                  <DashboardCardMenuTrigger
                    busy={menu.open}
                    onActivate={() => setMenu((prev) => ({ ...prev, open: !prev.open }))}
                  />
                }
              >
                <DashboardCardMenu
                  card={card}
                  onOpen={onOpen}
                  onRecalculate={() => statusCheck.mutate({ id: card.id, isDash: true })}
                  onDismiss={() => setDismissing(true)}
                  open={menu.open}
                  onOpenChange={(open) => setMenu((prev) => ({ ...prev, open }))}
                />
              </React.Suspense>
            ) : (
              <DashboardCardMenuTrigger onActivate={() => setMenu({ mounted: true, open: true })} />
            )}
          </div>
        </div>

        {/* Row 2: Tidy chips row (full width, wraps cleanly) */}
        <div className="flex flex-wrap items-center gap-1.5">
          {card.urgency === "urgent" && (
            <Badge variant="outline" className="h-5 gap-1 border-destructive/35 bg-destructive/10 px-1.5 text-[11px] font-medium text-destructive">
              <ZapIcon className="size-2.5" />
              Urgent
            </Badge>
          )}
          {stale ? (
            <button
              type="button"
              onClick={() => statusCheck.mutate({ id: card.id, isDash: true })}
              className="inline-flex h-5 items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 text-[11px] font-medium text-warning hover:bg-warning/15"
            >
              <HourglassIcon className="size-3" />
              Stale · {relative(card.updated_at).replace(" ago", "")}
            </button>
          ) : (
            <Badge variant="secondary" className="h-5 gap-1 px-2 text-[11px] font-normal text-muted-foreground">
              <ClockIcon className="size-3" />
              {relative(card.updated_at)}
            </Badge>
          )}
          <ExpiredChip card={card} className="h-5 px-1.5 text-[11px]" />
          <BlockedChip card={card} className="h-5 px-1.5 text-[11px]" />
          <EventChip card={card} className="h-5 px-1.5 text-[11px]" />
          <DeadlineChip card={card} className="h-5 px-1.5 text-[11px]" />
          <CardQueuedBadge cardId={card.id} />
        </div>

        {/* Row 3: Short display summary (clamped to 2 lines max) */}
        {face.shortSummary && (
          <CardDescription className="line-clamp-2 text-[13px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">
            <MarkdownLite body={face.shortSummary} />
          </CardDescription>
        )}
      </div>

      {hasBody && (
        <CardContent className="flex min-h-0 min-w-0 flex-1 flex-col px-4 py-3.5 sm:px-5 sm:py-4">
          {widgetBody}
        </CardContent>
      )}

      {showFooter && (
        <div
          className={cn(
            "mt-auto flex items-center justify-between gap-2.5 bg-muted/25 px-4 py-2 text-xs text-muted-foreground sm:px-5 sm:py-2.5",
            hasBody && "border-t border-border/50",
          )}
        >
          {showChangeNote ? (
            <p className="min-w-0 flex-1 truncate">
              <span className="font-medium text-foreground/80">Latest:</span> {card.change_note}
            </p>
          ) : (
            <span />
          )}
          {hiddenDetailCount > 0 &&
            (onOpen ? (
              <button
                type="button"
                onClick={onOpen}
                className="inline-flex shrink-0 items-center gap-0.5 font-medium text-foreground/75 transition-colors hover:text-foreground"
              >
                <span>
                  {hiddenDetailCount} {hiddenDetailCount === 1 ? "detail" : "details"}
                </span>
                <ChevronRightIcon className="size-3.5" />
              </button>
            ) : (
              <Link
                to="/cards/$cardId"
                params={{ cardId: card.id }}
                className="inline-flex shrink-0 items-center gap-0.5 font-medium text-foreground/75 transition-colors hover:text-foreground"
              >
                <span>
                  {hiddenDetailCount} {hiddenDetailCount === 1 ? "detail" : "details"}
                </span>
                <ChevronRightIcon className="size-3.5" />
              </Link>
            ))}
        </div>
      )}

      <DismissDialog card={card} open={dismissing} onOpenChange={setDismissing} />
    </UiCard>
  )
}
