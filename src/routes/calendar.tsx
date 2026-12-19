import * as React from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { format, isSameDay } from "date-fns"
import { AlarmClockIcon, ArrowUpRightIcon, BellOffIcon, CalendarIcon, SparklesIcon } from "lucide-react"
import { useCalendarEvents, useTickets } from "@/lib/queries"
import type { CalendarEvent, Ticket } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { clock, dayLabel, eventLabel, parseDeadline, relative } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Page, PageTitle, SectionHeading } from "@/components/page"
import { AgentAvatar } from "@/components/ticket/meta"
import { Calendar } from "@/components/ui/calendar"
import { Card as UiCard, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ListRowsSkeleton } from "@/components/skeletons"

export const Route = createFileRoute("/calendar")({
  component: CalendarPage,
})

type CalKind = "deadline" | "event" | "snoozed"

interface CalItem {
  id: string
  at: string
  date: Date
  kind: CalKind
  title: string
  detail?: string
  ticket?: Ticket
  sourceAgent?: string
}

const kindStyle: Record<CalKind, { label: string; icon: typeof CalendarIcon; badge: string }> = {
  deadline: { label: "Deadline", icon: AlarmClockIcon, badge: "border-destructive/30 bg-destructive/10 text-destructive" },
  event: { label: "Event", icon: SparklesIcon, badge: "border-primary/30 bg-primary/10 text-primary" },
  snoozed: { label: "Returns", icon: BellOffIcon, badge: "border-info/30 bg-info/10 text-info" },
}

export function extractCalendarItems(tickets: Ticket[], calendarEvents?: CalendarEvent[]): CalItem[] {
  const items: CalItem[] = []
  const byId = new Map(tickets.map((t) => [t.id, t]))
  // Linked calendar events (own resource). Fall back to the copies
  // embedded in ticket payloads until the events query lands.
  const events = calendarEvents ?? tickets.flatMap((t) => t.events ?? [])
  for (const ev of events) {
    const ticket = ev.reference_id ? byId.get(ev.reference_id) : undefined
    if (ev.reference_id && !ticket) continue
    if (ticket && ["done", "dismissed", "resolved", "withdrawn", "acknowledged"].includes(ticket.status)) continue
    const date = parseDeadline(ev.start_at)
    if (Number.isNaN(date.getTime())) continue
    const range = eventLabel(ev.start_at, ev.end_at)
    items.push({
      id: `event-${ev.id}`,
      at: ev.start_at,
      date,
      kind: "event",
      title: ev.title,
      detail: !ticket || ev.title === ticket.title ? range : `${range} · ${ticket.title}`,
      ticket,
      sourceAgent: ev.source_agent ?? ticket?.source_agent,
    })
  }
  for (const c of tickets) {
    if (c.deadline && !["done", "dismissed", "resolved", "withdrawn", "acknowledged"].includes(c.status)) {
      const date = parseDeadline(c.deadline)
      if (!Number.isNaN(date.getTime())) {
        items.push({
          id: `${c.id}-deadline`,
          at: c.deadline,
          date,
          kind: "deadline",
          title: c.title,
          detail: c.waiting_on ?? "Ticket due",
          ticket: c,
        })
      }
    }
    if (c.expires_at && c.status === "open") {
      items.push({
        id: `${c.id}-exp`,
        at: c.expires_at,
        date: new Date(c.expires_at),
        kind: "deadline",
        title: c.title,
        detail: c.waiting_on ?? "Decision expires",
        ticket: c,
      })
    }
    if (c.status === "snoozed" && c.snoozed_until) {
      items.push({
        id: `${c.id}-snz`,
        at: c.snoozed_until,
        date: new Date(c.snoozed_until),
        kind: "snoozed",
        title: c.title,
        detail: "Snoozed ticket returns to inbox",
        ticket: c,
      })
    }
    for (const b of c.components) {
      if (b.type === "timeline") {
        b.events.forEach((ev, idx) => {
          const d = new Date(ev.at)
          if (!Number.isNaN(d.getTime())) {
            items.push({
              id: `${c.id}-ev-${idx}`,
              at: ev.at,
              date: d,
              kind: "event",
              title: ev.title,
              detail: ev.detail ?? c.title,
              ticket: c,
            })
          }
        })
      }
    }
  }
  return items.sort((a, b) => a.date.getTime() - b.date.getTime())
}

function CalendarPage() {
  const { data: tickets = [], isPending } = useTickets()
  const { data: calendarEvents } = useCalendarEvents()
  const [selected, setSelected] = React.useState<Date | undefined>(undefined)
  const [filter, setFilter] = React.useState<string>("all")

  const allItems = React.useMemo(() => extractCalendarItems(tickets, calendarEvents), [tickets, calendarEvents])

  const filtered = React.useMemo(() => {
    return allItems
      .filter((it) => (filter === "all" ? true : it.kind === filter))
      .filter((it) => (selected ? isSameDay(it.date, selected) : true))
  }, [allItems, filter, selected])

  const markedDates = React.useMemo(() => allItems.map((i) => i.date), [allItems])

  const grouped = React.useMemo(() => {
    const map = new Map<string, CalItem[]>()
    for (const it of filtered) {
      const k = dayLabel(it.date.toISOString())
      const list = map.get(k) ?? []
      list.push(it)
      map.set(k, list)
    }
    return [...map.entries()]
  }, [filtered])

  return (
    <Page crumbs={[{ label: "Calendar" }]}>
      <PageTitle
        title="Calendar"
      >
        <ToggleGroup type="single" value={filter} onValueChange={(v) => setFilter(v || "all")} variant="outline" size="sm">
          <ToggleGroupItem value="all">All ({isPending ? "\u00a0" : allItems.length})</ToggleGroupItem>
          <ToggleGroupItem value="deadline">Deadlines</ToggleGroupItem>
          <ToggleGroupItem value="event">Events</ToggleGroupItem>
          <ToggleGroupItem value="snoozed">Snoozed</ToggleGroupItem>
        </ToggleGroup>
      </PageTitle>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[auto_minmax(0,1fr)]">
        <div className="space-y-3">
          <UiCard className="w-fit py-3 shadow-none">
            <CardContent className="px-3">
              <Calendar
                mode="single"
                selected={selected}
                onSelect={setSelected}
                modifiers={{ hasItem: markedDates }}
                modifiersClassNames={{
                  hasItem: "relative after:absolute after:bottom-1 after:left-1/2 after:size-1 after:-translate-x-1/2 after:rounded-full after:bg-primary",
                }}
              />
            </CardContent>
          </UiCard>
          {selected && (
            <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-xs">
              <span>Showing {format(selected, "EEE, MMM d")}</span>
              <Button size="xs" variant="ghost" onClick={() => setSelected(undefined)}>
                Show all dates
              </Button>
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-6">
          {isPending ? (
            <ListRowsSkeleton count={4} />
          ) : grouped.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CalendarIcon />
                </EmptyMedia>
                <EmptyTitle>{selected ? `Nothing on ${format(selected, "MMM d")}` : "No dated items"}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            grouped.map(([day, list]) => (
              <section key={day}>
                <SectionHeading title={day} count={list.length} />
                <div className="divide-y overflow-hidden rounded-xl border bg-card">
                  {list.map((it) => {
                    const meta = kindStyle[it.kind]
                    return (
                      <div
                        key={it.id}
                        className="group relative flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-muted/40"
                      >
                        {it.ticket && (
                          <Link to="/tickets/$ticketId" params={{ ticketId: it.ticket.id }} className="absolute inset-0" aria-label={it.title} />
                        )}
                        <div className="w-16 shrink-0 pt-0.5 text-xs font-medium text-muted-foreground tabular">{/^\d{4}-\d{2}-\d{2}$/.test(it.at) ? "All day" : clock(it.at)}</div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline" className={cn("h-5 gap-1 text-[11px] font-normal", meta.badge)}>
                              <meta.icon className="size-3" />
                              {meta.label}
                            </Badge>
                            {(it.ticket?.source_agent ?? it.sourceAgent) && (
                              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                                <AgentAvatar id={(it.ticket?.source_agent ?? it.sourceAgent)!} className="size-5 text-[9px]" />
                                {agentName((it.ticket?.source_agent ?? it.sourceAgent)!)}
                              </span>
                            )}
                            <span className="text-xs text-muted-foreground tabular">{relative(it.date.toISOString())}</span>
                          </div>
                          <p className="text-sm font-medium text-foreground group-hover:text-primary">{it.title}</p>
                          {it.detail && <p className="text-xs text-muted-foreground">{it.detail}</p>}
                        </div>
                        {it.ticket && <ArrowUpRightIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />}
                      </div>
                    )
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </Page>
  )
}
