import * as React from "react"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { addDays, set } from "date-fns"
import {
  BellOffIcon,
  CheckCircle2Icon,
  EyeIcon,
  FilterIcon,
  HourglassIcon,
  RotateCcwIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react"
import { groupInbox, useStore } from "@/lib/store"
import type { AgentId, Card, CardKind } from "@/lib/types"
import { AGENTS, agentName } from "@/lib/agents"
import { relative } from "@/lib/format"
import { Page, PageTitle, SectionHeading } from "@/components/page"
import { CardRow } from "@/components/card/card-row"
import { AgentAvatar } from "@/components/card/meta"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

type InboxSearch = {
  agent?: AgentId
  tag?: string
  kind?: CardKind
}

export const Route = createFileRoute("/inbox")({
  validateSearch: (search: Record<string, unknown>): InboxSearch => ({
    agent: typeof search.agent === "string" ? (search.agent as AgentId) : undefined,
    tag: typeof search.tag === "string" ? search.tag : undefined,
    kind: typeof search.kind === "string" ? (search.kind as CardKind) : undefined,
  }),
  component: InboxPage,
})

function InboxPage() {
  const { cards, snooze, unsnooze, statusCheck, reset } = useStore()
  const search = Route.useSearch()
  const navigate = useNavigate()

  const [expanded, setExpanded] = React.useState<string | null>(null)
  const [activeId, setActiveId] = React.useState<string | null>(null)

  const setFilter = (patch: Partial<InboxSearch>) => {
    navigate({
      to: "/inbox",
      search: (prev) => {
        const next = { ...prev, ...patch }
        if (!next.agent) delete next.agent
        if (!next.tag) delete next.tag
        if (!next.kind) delete next.kind
        return next
      },
      replace: true,
    })
  }

  const allTags = React.useMemo(() => {
    const s = new Set<string>()
    cards.forEach((c) => {
      if (c.kind !== "dashboard" && (c.status === "open" || c.status === "snoozed")) {
        c.tags.forEach((t) => s.add(t))
      }
    })
    return [...s].sort()
  }, [cards])

  const filtered = React.useMemo(() => {
    return cards.filter((c) => {
      if (search.agent && c.source_agent !== search.agent) return false
      if (search.tag && !c.tags.includes(search.tag)) return false
      if (search.kind && c.kind !== search.kind) return false
      return true
    })
  }, [cards, search.agent, search.tag, search.kind])

  const g = groupInbox(filtered)
  const { today, review, stale, fyi } = g

  const flatIds = React.useMemo(
    () => [...today, ...review, ...stale, ...fyi, ...g.snoozed].map((c) => c.id),
    [today, review, stale, fyi, g.snoozed],
  )

  React.useEffect(() => {
    if (activeId && !flatIds.includes(activeId)) {
      setActiveId(flatIds[0] ?? null)
    } else if (!activeId && flatIds.length > 0) {
      setActiveId(flatIds[0])
    }
  }, [flatIds, activeId])

  // Keyboard navigation: j/k, e, o, 1-9, s, x, r
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest("input, textarea, select, [contenteditable], [role='dialog']")) return
      if (e.metaKey || e.ctrlKey || e.altKey) return

      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault()
        setActiveId((cur) => {
          const i = cur ? flatIds.indexOf(cur) : -1
          return flatIds[Math.min(flatIds.length - 1, i + 1)] ?? cur
        })
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault()
        setActiveId((cur) => {
          const i = cur ? flatIds.indexOf(cur) : 1
          return flatIds[Math.max(0, i - 1)] ?? cur
        })
      } else if (e.key === "e" && activeId) {
        e.preventDefault()
        setExpanded((cur) => (cur === activeId ? null : activeId))
      } else if ((e.key === "o" || e.key === "Enter") && activeId) {
        if (e.key === "Enter" && t.closest("button, a")) return
        e.preventDefault()
        navigate({ to: "/cards/$cardId", params: { cardId: activeId } })
      } else if (e.key === "s" && activeId) {
        const c = filtered.find((x) => x.id === activeId)
        if (c && c.status === "open" && c.kind !== "fyi") {
          e.preventDefault()
          const until = set(addDays(new Date(), 1), { hours: 8, minutes: 0 })
          snooze(c.id, until.toISOString(), "until tomorrow morning")
        }
      } else if (e.key === "x" && activeId) {
        const c = filtered.find((x) => x.id === activeId)
        if (c && c.status === "open" && c.kind !== "fyi") {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent("confucius:dismiss", { detail: c.id }))
        }
      } else if (e.key === "r" && activeId) {
        e.preventDefault()
        statusCheck(activeId)
      } else if (/^[1-9]$/.test(e.key) && activeId && expanded === activeId) {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent("confucius:pick", { detail: { id: activeId, index: Number(e.key) - 1 } }))
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [flatIds, activeId, expanded, filtered, navigate, snooze, statusCheck])

  const hasFilters = !!(search.agent || search.tag || search.kind)
  const totalVisible = today.length + review.length + stale.length + fyi.length

  const renderGroup = (list: Card[]) => (
    <div className="space-y-2">
      {list.map((c) => (
        <CardRow
          key={c.id}
          card={c}
          active={activeId === c.id}
          expanded={expanded === c.id}
          onFocus={() => setActiveId(c.id)}
          onToggle={() => {
            setActiveId(c.id)
            setExpanded((cur) => (cur === c.id ? null : c.id))
          }}
        />
      ))}
    </div>
  )

  return (
    <Page crumbs={[{ label: "Inbox" }]}>
      <PageTitle
        title="Inbox"
        description={
          totalVisible === 0
            ? "Zero cards left to review."
            : `${totalVisible} open ${totalVisible === 1 ? "card" : "cards"} — sorted by urgency, then time. Cards stay until you decide, snooze, or dismiss.`
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            value={search.kind ?? "all"}
            onValueChange={(v) => setFilter({ kind: v === "all" || !v ? undefined : (v as CardKind) })}
            variant="outline"
            size="sm"
          >
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            <ToggleGroupItem value="decision">Decisions</ToggleGroupItem>
            <ToggleGroupItem value="attention">Attention</ToggleGroupItem>
            <ToggleGroupItem value="fyi">FYI</ToggleGroupItem>
          </ToggleGroup>

          <Select value={search.agent ?? "all"} onValueChange={(v) => setFilter({ agent: v === "all" ? undefined : (v as AgentId) })}>
            <SelectTrigger size="sm" className="w-36">
              <SelectValue placeholder="All agents" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All agents</SelectItem>
              {Object.values(AGENTS).map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  <span className="inline-flex items-center gap-2">
                    <AgentAvatar id={a.id} className="size-5 text-[9px]" />
                    {a.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={search.tag ?? "all"} onValueChange={(v) => setFilter({ tag: v === "all" ? undefined : v })}>
            <SelectTrigger size="sm" className="w-36">
              <FilterIcon className="size-3.5 text-muted-foreground" />
              <SelectValue placeholder="All tags" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All tags</SelectItem>
              {allTags.map((t) => (
                <SelectItem key={t} value={t}>
                  #{t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </PageTitle>

      {hasFilters && (
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Filtered by</span>
          {search.kind && (
            <Badge variant="secondary" className="gap-1">
              {search.kind}
              <button onClick={() => setFilter({ kind: undefined })} aria-label="Clear kind">
                <XIcon className="size-3" />
              </button>
            </Badge>
          )}
          {search.agent && (
            <Badge variant="secondary" className="gap-1">
              {agentName(search.agent)}
              <button onClick={() => setFilter({ agent: undefined })} aria-label="Clear agent">
                <XIcon className="size-3" />
              </button>
            </Badge>
          )}
          {search.tag && (
            <Badge variant="secondary" className="gap-1">
              #{search.tag}
              <button onClick={() => setFilter({ tag: undefined })} aria-label="Clear tag">
                <XIcon className="size-3" />
              </button>
            </Badge>
          )}
          <Button variant="ghost" size="xs" onClick={() => setFilter({ agent: undefined, tag: undefined, kind: undefined })}>
            Clear all
          </Button>
        </div>
      )}

      {totalVisible === 0 && g.snoozed.length === 0 ? (
        <Empty className="my-12 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              {hasFilters ? <FilterIcon /> : <CheckCircle2Icon className="text-success" />}
            </EmptyMedia>
            <EmptyTitle>{hasFilters ? "No cards match those filters" : "Inbox zero"}</EmptyTitle>
            <EmptyDescription>
              {hasFilters
                ? "Try clearing a filter to see the rest of your open cards."
                : "Every open decision has been answered, snoozed, or dismissed. Agents will push new cards when something needs you."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {hasFilters ? (
              <Button variant="outline" size="sm" onClick={() => setFilter({ agent: undefined, tag: undefined, kind: undefined })}>
                Clear filters
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={reset}>
                <RotateCcwIcon />
                Restore mock cards
              </Button>
            )}
          </EmptyContent>
        </Empty>
      ) : (
        <div className="space-y-10">
          {today.length > 0 && (
            <section>
              <SectionHeading id="today" title="Today" count={today.length} description="Urgent or time-sensitive items waiting on your call." />
              {renderGroup(today)}
            </section>
          )}

          {review.length > 0 && (
            <section>
              <SectionHeading id="review" title="Needs review" count={review.length} description="Open decisions and attention items with no hard deadline." />
              {renderGroup(review)}
            </section>
          )}

          {stale.length > 0 && (
            <section>
              <SectionHeading
                id="stale"
                title="Stale"
                count={stale.length}
                description="Over a week old — might already be resolved without the agent knowing. Ask to check status or prune."
                action={
                  <Badge variant="outline" className="gap-1 border-warning/40 text-warning">
                    <HourglassIcon className="size-3" />
                    &gt; 7 days
                  </Badge>
                }
              />
              {renderGroup(stale)}
            </section>
          )}

          {fyi.length > 0 && (
            <section>
              <SectionHeading
                id="fyi"
                title="FYI"
                count={fyi.length}
                description="No decision needed. Opening an FYI records an acknowledgement and clears it."
                action={
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <EyeIcon className="size-3.5" />
                    Auto-clears on open
                  </span>
                }
              />
              {renderGroup(fyi)}
            </section>
          )}

          {g.snoozed.length > 0 && (
            <section>
              <SectionHeading
                id="snoozed"
                title="Snoozed"
                count={g.snoozed.length}
                description="Deferred — these return to your inbox automatically when due."
              />
              <div className="space-y-2">
                {g.snoozed.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-muted/25 px-4 py-3 sm:px-5">
                    <BellOffIcon className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <button
                        onClick={() => navigate({ to: "/cards/$cardId", params: { cardId: c.id } })}
                        className="text-left text-sm font-medium hover:underline underline-offset-4"
                      >
                        {c.title}
                      </button>
                      <p className="text-xs text-muted-foreground">
                        {agentName(c.source_agent)} · returns {c.snoozed_until ? relative(c.snoozed_until) : "later"}
                      </p>
                    </div>
                    <Button size="xs" variant="outline" onClick={() => unsnooze(c.id)}>
                      <SparklesIcon />
                      Bring back now
                    </Button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </Page>
  )
}
