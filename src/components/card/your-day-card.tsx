import { CalendarIcon, ChevronRightIcon, ClockIcon, HourglassIcon } from "lucide-react"
import { agentName } from "@/lib/agents"
import type { YourDayModel } from "@/lib/dashboard"
import { clock, parseDeadline } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Card as UiCard, CardContent, CardTitle } from "@/components/ui/card"
import { DashboardCard } from "./dashboard-card"
import { preloadCardDrawer } from "./card-drawer"
import { UrgencyDot } from "./meta"

function formatTodayEventTime(startAt: string, endAt?: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(startAt)) return "All day"
  const start = clock(startAt)
  if (!endAt || /^\d{4}-\d{2}-\d{2}$/.test(endAt)) return start
  const s = parseDeadline(startAt)
  const e = parseDeadline(endAt)
  if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime()) && s.toDateString() === e.toDateString()) {
    return `${start} to ${clock(endAt)}`
  }
  return start
}

function formatDueClock(deadline: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return "Due today"
  return `Due ${clock(deadline)}`
}

function formatStaleDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString([], { month: "short", day: "numeric" })
}

export function YourDayCard({
  model,
  onOpenCard,
  now = Date.now(),
  className,
}: {
  model: YourDayModel
  onOpenCard: (cardId: string) => void
  now?: number
  className?: string
}) {
  if (model.mode === "card") {
    return (
      <DashboardCard
        card={model.card}
        onOpen={() => onOpenCard(model.card.id)}
        className={cn("h-auto flex-auto", className)}
      />
    )
  }

  const { events, dueToday, decisionsToday, staleTodayCard } = model
  const visibleDecisions = decisionsToday.slice(0, 4)
  const isEmpty = events.length === 0 && dueToday.length === 0 && visibleDecisions.length === 0
  const dateHeading = new Date(now).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })

  const counts = [
    events.length ? `${events.length} ${events.length === 1 ? "event" : "events"}` : null,
    dueToday.length ? `${dueToday.length} due` : null,
    decisionsToday.length ? `${decisionsToday.length} ${decisionsToday.length === 1 ? "decision" : "decisions"}` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  return (
    <UiCard
      data-your-day="summary"
      className={cn("flex min-w-0 flex-auto flex-col gap-0 overflow-hidden py-0 shadow-none", className)}
    >
      <div className="flex items-baseline justify-between gap-2 border-b border-border/50 px-4 py-3.5 sm:px-5">
        <CardTitle suppressHydrationWarning className="text-sm font-semibold tracking-tight">{dateHeading}</CardTitle>
        {counts && <span className="text-xs text-muted-foreground tabular">{counts}</span>}
      </div>

      <CardContent className="flex min-w-0 flex-1 flex-col gap-4 px-4 py-4 sm:px-5">
        {isEmpty ? (
          <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
            <p className="text-sm font-medium text-foreground/85">Nothing is due today.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Events, deadlines, and urgent items for today appear here.
            </p>
          </div>
        ) : (
          <>
            {events.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Schedule</p>
                <ul className="divide-y divide-border/50 overflow-hidden rounded-lg border">
                  {events.map(({ event, card }) => (
                    <li key={event.id}>
                      <button
                        type="button"
                        onClick={() => onOpenCard(card.id)}
                        onMouseEnter={preloadCardDrawer}
                        onFocus={preloadCardDrawer}
                        className="flex w-full min-w-0 items-start gap-2.5 px-3 py-2 text-left transition-colors hover:bg-muted/40"
                      >
                        <CalendarIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium leading-snug">{event.title}</p>
                          <p suppressHydrationWarning className="text-xs text-muted-foreground tabular">
                            {formatTodayEventTime(event.start_at, event.end_at)}
                          </p>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {dueToday.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Due today</p>
                <ul className="divide-y divide-border/50 overflow-hidden rounded-lg border">
                  {dueToday.map((card) => (
                    <li key={card.id}>
                      <button
                        type="button"
                        onClick={() => onOpenCard(card.id)}
                        onMouseEnter={preloadCardDrawer}
                        onFocus={preloadCardDrawer}
                        className="flex w-full min-w-0 items-start gap-2.5 px-3 py-2 text-left transition-colors hover:bg-muted/40"
                      >
                        <ClockIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium leading-snug">{card.short_title || card.title}</p>
                          {card.deadline && (
                            <p suppressHydrationWarning className="text-xs text-muted-foreground tabular">{formatDueClock(card.deadline)}</p>
                          )}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {visibleDecisions.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Needs attention</p>
                <ul className="divide-y divide-border/50 overflow-hidden rounded-lg border">
                  {visibleDecisions.map((card) => (
                    <li key={card.id}>
                      <button
                        type="button"
                        onClick={() => onOpenCard(card.id)}
                        onMouseEnter={preloadCardDrawer}
                        onFocus={preloadCardDrawer}
                        className="flex w-full min-w-0 items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-muted/40"
                      >
                        <UrgencyDot urgency={card.urgency} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium leading-snug">{card.short_title || card.title}</p>
                          <p className="text-xs text-muted-foreground">{agentName(card.source_agent)}</p>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </CardContent>

      {staleTodayCard && (
        <button
          type="button"
          onClick={() => onOpenCard(staleTodayCard.id)}
          onMouseEnter={preloadCardDrawer}
          onFocus={preloadCardDrawer}
          className="mt-auto flex w-full items-center justify-between gap-2 border-t border-border/50 bg-muted/25 px-4 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground sm:px-5"
        >
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
            <HourglassIcon className="size-3 shrink-0 text-warning" />
            <span suppressHydrationWarning className="truncate">
              Stale &quot;{staleTodayCard.title}&quot; card from {formatStaleDate(staleTodayCard.updated_at)}
            </span>
          </span>
          <ChevronRightIcon className="size-3.5 shrink-0" />
        </button>
      )}
    </UiCard>
  )
}
