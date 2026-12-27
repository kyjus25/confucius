import * as React from "react"
import {
  BellOffIcon,
  CalendarIcon,
  CheckCheckIcon,
  CheckCircle2Icon,
  CircleDotIcon,
  EyeIcon,
  HelpCircleIcon,
  HistoryIcon,
  HourglassIcon,
  LightbulbIcon,
  MessageCircleIcon,
  PencilLineIcon,
  PlusCircleIcon,
  RadioIcon,
  RefreshCwIcon,
  TimerOffIcon,
  Undo2Icon,
  XCircleIcon,
  ZapIcon,
} from "lucide-react"
import {
  buildActivity,
  groupActivityByDay,
  type ActivityActor,
  type ActivityItem,
  type KnownActivityKind,
} from "@/lib/activity"
import { agentName, initialsOf } from "@/lib/agents"
import { parseDeadline, relative } from "@/lib/format"
import { useMe } from "@/lib/queries"
import type { Card } from "@/lib/types"
import { cn } from "@/lib/utils"
import { AgentAvatar } from "@/components/card/meta"
import { Button } from "@/components/ui/button"

export const ACTIVITY_DEFAULT_LIMIT = 20

const DAY_MS = 24 * 60 * 60 * 1000

interface KindVisual {
  icon: typeof CircleDotIcon
  nodeClass: string
}

const KIND_VISUALS: Record<KnownActivityKind, KindVisual> = {
  created: {
    icon: PlusCircleIcon,
    nodeClass: "border-primary/35 bg-primary/10 text-primary",
  },
  updated: {
    icon: PencilLineIcon,
    nodeClass: "border-border bg-muted/60 text-muted-foreground",
  },
  responded: {
    icon: CheckCheckIcon,
    nodeClass: "border-success/35 bg-success/10 text-success",
  },
  questions: {
    icon: HelpCircleIcon,
    nodeClass: "border-primary/35 bg-primary/10 text-primary",
  },
  snoozed: {
    icon: BellOffIcon,
    nodeClass: "border-warning/40 bg-warning/10 text-warning",
  },
  dismissed: {
    icon: XCircleIcon,
    nodeClass: "border-border bg-muted/70 text-muted-foreground",
  },
  done: {
    icon: CheckCircle2Icon,
    nodeClass: "border-success/35 bg-success/10 text-success",
  },
  resolved: {
    icon: ZapIcon,
    nodeClass: "border-info/35 bg-info/10 text-info",
  },
  acknowledged: {
    icon: EyeIcon,
    nodeClass: "border-border bg-muted/60 text-muted-foreground",
  },
  status_check: {
    icon: RefreshCwIcon,
    nodeClass: "border-warning/40 bg-warning/10 text-warning",
  },
  delivered: {
    icon: RadioIcon,
    nodeClass: "border-info/35 bg-info/10 text-info",
  },
  withdrawn: {
    icon: Undo2Icon,
    nodeClass: "border-border bg-muted/60 text-muted-foreground",
  },
  stale: {
    icon: HourglassIcon,
    nodeClass: "border-warning/40 bg-warning/10 text-warning",
  },
  expired: {
    icon: TimerOffIcon,
    nodeClass: "border-warning/40 bg-warning/10 text-warning",
  },
  chat: {
    icon: MessageCircleIcon,
    nodeClass: "border-border bg-card text-foreground/80",
  },
  event: {
    icon: CalendarIcon,
    nodeClass: "border-info/35 bg-info/10 text-info",
  },
}

const FALLBACK_VISUAL: KindVisual = {
  icon: CircleDotIcon,
  nodeClass: "border-border bg-muted/50 text-muted-foreground",
}

const SUGGESTION_VISUAL: KindVisual = {
  icon: LightbulbIcon,
  nodeClass: "border-info/35 bg-info/10 text-info",
}

export function getActivityVisual(item: Pick<ActivityItem, "kind" | "suggestion">): KindVisual {
  if (item.kind === "chat" && item.suggestion) return SUGGESTION_VISUAL
  if (Object.prototype.hasOwnProperty.call(KIND_VISUALS, item.kind)) {
    return KIND_VISUALS[item.kind as KnownActivityKind]
  }
  return FALLBACK_VISUAL
}

function formatAbsoluteTime(item: ActivityItem): string {
  if (!Number.isFinite(item.atMs)) return item.at || ""
  const d = new Date(item.atMs)
  if (item.dateOnly) {
    return d.toLocaleDateString([], {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    })
  }
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}

function formatRelativeTime(item: ActivityItem, now: number): string {
  if (!Number.isFinite(item.atMs)) return ""
  if (item.dateOnly) {
    const startOfDay = (ms: number) => {
      const d = new Date(ms)
      d.setHours(0, 0, 0, 0)
      return d.getTime()
    }
    const days = Math.round((startOfDay(item.atMs) - startOfDay(now)) / DAY_MS)
    if (days === 0) return "Today"
    if (days === 1) return "Tomorrow"
    if (days === -1) return "Yesterday"
    return days > 1 ? `in ${days}d` : `${-days}d ago`
  }
  const iso = parseDeadline(item.at).toISOString()
  return relative(iso, now)
}

function ActorAvatar({ actor }: { actor: ActivityActor }) {
  if (actor.role === "system") {
    return (
      <span
        aria-hidden
        className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-muted text-[9px] font-semibold leading-none text-muted-foreground"
      >
        {initialsOf(actor.name)}
      </span>
    )
  }
  return <AgentAvatar id={actor.id} className="size-4 text-[8px]" />
}

function ActivityRow({
  item,
  isLast,
  now,
}: {
  item: ActivityItem
  isLast: boolean
  now: number
}) {
  const visual = getActivityVisual(item)
  const Icon = visual.icon
  const rel = formatRelativeTime(item, now)
  const abs = formatAbsoluteTime(item)
  const isUpcomingEvent = item.kind === "event" && item.upcoming

  return (
    <li className="relative flex min-w-0 gap-3 pb-4 last:pb-0">
      {!isLast && (
        <span
          aria-hidden
          className="absolute top-6 bottom-0 left-[11px] w-px bg-border"
        />
      )}
      <span
        aria-hidden
        className={cn(
          "relative z-10 mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border",
          visual.nodeClass,
        )}
      >
        <Icon className="size-3.5" />
      </span>

      <div
        className={cn(
          "min-w-0 flex-1 space-y-1",
          isUpcomingEvent && "rounded-lg border border-info/25 bg-info/[0.04] px-3 py-2",
        )}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
          <ActorAvatar actor={item.actor} />
          <span className="font-medium text-foreground/90 [overflow-wrap:anywhere]">
            {item.actor.name}
          </span>
          {rel && (
            <>
              <span aria-hidden>·</span>
              <time dateTime={item.at} title={abs} className="tabular">
                {rel}
              </time>
            </>
          )}
        </div>

        <p className="text-[13px] leading-snug font-medium text-foreground [overflow-wrap:anywhere]">
          {item.label}
        </p>

        {item.detail && (
          <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            {item.detail}
          </p>
        )}
      </div>
    </li>
  )
}

export function ActivityTimeline({
  card,
  now,
  defaultLimit = ACTIVITY_DEFAULT_LIMIT,
  showHeading = true,
  className,
}: {
  card: Pick<Card, "source_agent" | "history" | "history_summary" | "responses" | "chat" | "events">
  /** Optional reference timestamp (ms) for deterministic relative times and grouping. */
  now?: number
  defaultLimit?: number
  showHeading?: boolean
  className?: string
}) {
  const { data: me } = useMe()
  const [expanded, setExpanded] = React.useState(false)
  const effectiveNow = now ?? Date.now()

  const resolveActorName = React.useCallback(
    (id: string) => (id === "owner" && me?.name ? me.name : agentName(id)),
    [me?.name],
  )

  const items = React.useMemo(
    () => buildActivity(card, { now: effectiveNow, resolveActorName }),
    [card, effectiveNow, resolveActorName],
  )

  const hasOverflow = items.length > defaultLimit
  const visibleItems = expanded || !hasOverflow ? items : items.slice(0, defaultLimit)
  const groups = React.useMemo(
    () => groupActivityByDay(visibleItems, effectiveNow),
    [visibleItems, effectiveNow],
  )

  const summaryBullets = card.history_summary ?? []

  return (
    <section className={cn("min-w-0 space-y-3", className)} aria-label="Activity">
      {showHeading && (
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <HistoryIcon className="size-3.5" />
          Activity ({items.length})
        </h3>
      )}

      {summaryBullets.length > 0 && (
        <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
          {summaryBullets.map((s, i) => (
            <li key={i} className="[overflow-wrap:anywhere]">
              {s}
            </li>
          ))}
        </ul>
      )}

      {groups.length === 0 ? (
        <p className="text-xs text-muted-foreground">No activity yet.</p>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <div key={group.key} className="min-w-0 space-y-2.5">
              <p
                className={cn(
                  "text-[11px] font-medium tracking-wide uppercase",
                  group.upcoming ? "text-info" : "text-muted-foreground",
                )}
              >
                {group.label}
              </p>
              <ol className="min-w-0">
                {group.items.map((item, idx) => (
                  <ActivityRow
                    key={item.id}
                    item={item}
                    isLast={idx === group.items.length - 1}
                    now={effectiveNow}
                  />
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}

      {hasOverflow && (
        <div className="pt-1">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? `Show latest ${defaultLimit}` : `Show all ${items.length}`}
          </Button>
        </div>
      )}
    </section>
  )
}
