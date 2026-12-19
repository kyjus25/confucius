import * as React from "react"
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router"
import { addDays, set } from "date-fns"
import {
  BellOffIcon,
  BotIcon,
  CalendarIcon,
  CheckCircle2Icon,
  Columns3Icon,
  FilterIcon,
  HourglassIcon,
  ListIcon,
  SparklesIcon,
  TagIcon,
  XIcon,
} from "lucide-react"
import { groupInbox } from "@/lib/selectors"
import { useAgents, useCards, useCheckStatus, useSnooze, useUnsnooze } from "@/lib/queries"
import type { AgentId, Card, CardIntent, Urgency } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { relative } from "@/lib/format"
import { Page, PageTitle, SectionHeading } from "@/components/page"
import { CardRow } from "@/components/card/card-row"
import { CardDrawer } from "@/components/card/card-drawer"
import { BoardCardSkeleton, CardRowsSkeleton } from "@/components/skeletons"
import { AgentAvatar, intentMeta, StatusBadge, Tag, UrgencyDot } from "@/components/card/meta"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

type InboxSearch = {
  agent?: AgentId
  tag?: string
  intent?: CardIntent
  // Status filter; "done" is every terminal status (board Done column).
  status?: "done"
}

export const Route = createFileRoute("/inbox")({
  validateSearch: (search: Record<string, unknown>): InboxSearch => ({
    agent: typeof search.agent === "string" ? (search.agent as AgentId) : undefined,
    tag: typeof search.tag === "string" ? search.tag : undefined,
    intent: typeof search.intent === "string" ? (search.intent as CardIntent) : undefined,
    status: search.status === "done" ? "done" : undefined,
  }),
  component: InboxPage,
})

function InboxPage() {
  const { data: cards = [], isPending } = useCards()
  const { data: agents = [] } = useAgents()
  const snooze = useSnooze()
  const unsnooze = useUnsnooze()
  const statusCheck = useCheckStatus()
  const search = Route.useSearch()
  const navigate = useNavigate()
  // Sidebar section links use the hash (today/review/stale/fyi/responded/snoozed).
  // List view scrolls to the section; board view filters columns by it.
  const hash = useRouterState({ select: (s) => s.location.hash.replace(/^#/, "") })

  const [drawerId, setDrawerId] = React.useState<string | null>(null)
  const [activeId, setActiveId] = React.useState<string | null>(null)
  // Starts as "list" so the first client render matches SSR; the
  // stored choice applies after mount.
  const [view, setView] = React.useState<"list" | "board">("list")
  const viewHydrated = React.useRef(false)

  React.useEffect(() => {
    try {
      if (window.localStorage.getItem("confucius:inbox-view") === "board") {
        setView("board")
      }
    } catch {
      // Storage unavailable. Default view stands.
    }
    viewHydrated.current = true
  }, [])

  React.useEffect(() => {
    if (!viewHydrated.current) return
    try {
      window.localStorage.setItem("confucius:inbox-view", view)
    } catch {
      // Storage unavailable. View choice just will not persist.
    }
  }, [view])

  const setFilter = (patch: Partial<InboxSearch>) => {
    navigate({
      to: "/inbox",
      search: (prev) => {
        const next = { ...prev, ...patch }
        if (!next.agent) delete next.agent
        if (!next.tag) delete next.tag
        if (!next.intent) delete next.intent
        if (!next.status) delete next.status
        return next
      },
      hash: true,
      replace: true,
    })
  }

  const clearSection = () => {
    navigate({ to: "/inbox", search: (prev) => prev, hash: "", replace: true })
  }

  const clearAllFilters = () => {
    navigate({ to: "/inbox", search: {}, hash: "", replace: true })
  }

  const allTags = React.useMemo(() => {
    const s = new Set<string>()
    cards.forEach((c) => {
      if (c.intent !== "track" && c.intent !== "note" && (c.status === "open" || c.status === "snoozed" || c.status === "responded")) {
        c.tags.forEach((t) => s.add(t))
      }
    })
    return [...s].sort()
  }, [cards])

  const filtered = React.useMemo(() => {
    return cards.filter((c) => {
      if (search.agent && c.source_agent !== search.agent) return false
      if (search.tag && !c.tags.includes(search.tag)) return false
      if (search.intent && c.intent !== search.intent) return false
      if (search.status === "done" && !["done", "resolved", "dismissed", "acknowledged", "withdrawn"].includes(c.status)) return false
      return true
    })
  }, [cards, search.agent, search.tag, search.intent, search.status])

  const g = groupInbox(filtered)
  const { today, review, stale, fyi, responded } = g

  const sections: Record<string, { label: string; cards: Card[] }> = {
    today: { label: "Today", cards: today },
    review: { label: "Needs review", cards: review },
    stale: { label: "Stale", cards: stale },
    know: { label: "Know", cards: fyi },
    responded: { label: "Responded", cards: responded },
    snoozed: { label: "Snoozed", cards: g.snoozed },
    done: { label: "Done", cards: g.done },
  }
  const section = sections[hash]
  const sectionIds = section ? new Set(section.cards.map((c) => c.id)) : null

  const boardColumns = React.useMemo(() => {
    const rank: Record<Urgency, number> = { urgent: 0, today: 1, normal: 2 }
    const sorted = filtered
      .filter((c) => c.intent !== "track" && c.intent !== "note" && (!sectionIds || sectionIds.has(c.id)))
      .sort((a, b) => rank[a.urgency] - rank[b.urgency] || +new Date(b.updated_at) - +new Date(a.updated_at))
    return [
      { id: "needs-review", title: "Needs review", cards: sorted.filter((c) => c.status === "open") },
      { id: "responded", title: "Responded", cards: sorted.filter((c) => c.status === "responded") },
      { id: "snoozed", title: "Snoozed", cards: sorted.filter((c) => c.status === "snoozed") },
      {
        id: "done",
        title: "Done",
        cards: sorted.filter((c) => ["done", "resolved", "dismissed", "acknowledged", "withdrawn"].includes(c.status)),
      },
    ]
    // sectionIds is rebuilt each render; filtered + hash capture its inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, hash])

  const flatIds = React.useMemo(
    () =>
      view === "board"
        ? boardColumns.flatMap((col) => col.cards.map((c) => c.id))
        : [...today, ...review, ...stale, ...fyi, ...responded, ...g.snoozed, ...(search.status === "done" ? g.done : [])].map((c) => c.id),
    [view, boardColumns, today, review, stale, fyi, responded, g.snoozed, g.done, search.status],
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
      } else if ((e.key === "e" || e.key === "o" || e.key === "Enter") && activeId) {
        if (e.key === "Enter" && t.closest("button, a")) return
        e.preventDefault()
        setDrawerId(activeId)
      } else if (e.key === "s" && activeId) {
        const c = filtered.find((x) => x.id === activeId)
        if (c && c.status === "open" && c.intent !== "know") {
          e.preventDefault()
          const until = set(addDays(new Date(), 1), { hours: 8, minutes: 0 })
          snooze.mutate({ id: c.id, until: until.toISOString(), label: "until tomorrow morning" })
        }
      } else if (e.key === "x" && activeId) {
        const c = filtered.find((x) => x.id === activeId)
        if (c && c.status === "open" && c.intent !== "know") {
          e.preventDefault()
          setDrawerId(c.id)
        }
      } else if (e.key === "r" && activeId) {
        e.preventDefault()
        statusCheck.mutate({ id: activeId })
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [flatIds, activeId, filtered, snooze.mutate, statusCheck.mutate])

  const hasFilters = !!(search.agent || search.tag || search.intent || search.status) || (view === "board" && !!section)
  const totalVisible = today.length + review.length + stale.length + fyi.length

  const renderGroup = (list: Card[]) => (
    <div className="space-y-2">
      {list.map((c) => (
        <CardRow
          key={c.id}
          card={c}
          active={activeId === c.id}
          onFocus={() => setActiveId(c.id)}
          onToggle={() => {
            setActiveId(c.id)
            setDrawerId(c.id)
          }}
        />
      ))}
    </div>
  )

  const boardTitle = (c: Card) => c.short_title ?? (c.title.length > 40 ? `${c.title.slice(0, 39).trimEnd()}…` : c.title)

  const renderBoardCard = (c: Card) => {
    const KindIcon = intentMeta[c.intent].icon
    return (
      <button
        key={c.id}
        onClick={() => { setActiveId(c.id); setDrawerId(c.id) }}
        onFocus={() => setActiveId(c.id)}
        className={
          "block w-full rounded-lg border bg-card px-4 py-3 text-left shadow-xs transition-colors hover:border-primary/40 " +
          (activeId === c.id ? "border-primary/50 ring-1 ring-primary/30" : "")
        }
      >
        <span className="flex items-start gap-2">
          <span className="flex h-5 shrink-0 items-center">
            <UrgencyDot urgency={c.urgency} />
          </span>
          <span className="min-w-0 flex-1 text-sm font-medium leading-5">{boardTitle(c)}</span>
        </span>
        {c.tags.length > 0 && (
          <span className="mt-2 flex flex-wrap gap-1 pl-4">
            {c.tags.slice(0, 2).map((t) => (
              <Tag key={t}>{t}</Tag>
            ))}
          </span>
        )}
        <span className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1.5 pl-4 text-xs text-muted-foreground">
          <AgentAvatar id={c.source_agent} className="size-4 text-[8px]" />
          <span className="shrink-0 whitespace-nowrap">{agentName(c.source_agent)}</span>
          <span className="inline-flex shrink-0 items-center gap-1">
            <CalendarIcon className="size-3" />
            {relative(c.created_at)}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {c.status !== "open" && c.status !== "responded" && c.status !== "snoozed" && <StatusBadge card={c} />}
            <KindIcon className={"size-3.5 " + intentMeta[c.intent].cls} aria-label={intentMeta[c.intent].label} />
          </span>
        </span>
        {c.status === "snoozed" && (
          <span className="mt-1 block pl-4 text-xs text-muted-foreground">
            Returns {c.snoozed_until ? relative(c.snoozed_until) : "later"}
          </span>
        )}
      </button>
    )
  }

  const renderBoard = () => (
    <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 sm:snap-none">
      {boardColumns.map((col) => (
        <section key={col.id} className="w-[85%] max-w-80 shrink-0 snap-start rounded-xl border bg-muted/25 p-2 sm:w-auto sm:max-w-none sm:min-w-64 sm:flex-1">
          <h2 className="flex items-center gap-2 px-2 py-1 text-sm font-semibold">
            {col.title}
            <span className="min-w-5 rounded-full bg-muted px-1.5 py-px text-center text-xs font-medium text-muted-foreground tabular">
              {isPending ? "\u00a0" : col.cards.length}
            </span>
          </h2>
          <div className="space-y-2">
            {isPending ? (
              col.id === "needs-review" ? (
                <>
                  <BoardCardSkeleton />
                  <BoardCardSkeleton />
                  <BoardCardSkeleton />
                </>
              ) : null
            ) : col.cards.length === 0 ? (
              <p className="rounded-lg border border-dashed py-6 text-center text-xs text-muted-foreground">Empty</p>
            ) : (
              col.cards.map(renderBoardCard)
            )}
          </div>
        </section>
      ))}
    </div>
  )

  return (
    <Page crumbs={[{ label: "Inbox" }]}>
      <PageTitle
        title="Inbox"
        description={
          isPending
            ? "\u00a0"
            : search.status === "done"
              ? `${g.done.length} done`
              : totalVisible === 0
                ? "0 to review"
                : `${totalVisible} to review`
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            value={view}
            onValueChange={(v) => {
              if (v === "list" || v === "board") setView(v)
            }}
            variant="outline"
            size="sm"
            aria-label="View"
          >
            <ToggleGroupItem value="list" aria-label="List view" title="List">
              <ListIcon />
            </ToggleGroupItem>
            <ToggleGroupItem value="board" aria-label="Board view" title="Board">
              <Columns3Icon />
            </ToggleGroupItem>
          </ToggleGroup>

          <ToggleGroup
            type="single"
            value={search.status === "done" ? "done" : (search.intent ?? "all")}
            onValueChange={(v) =>
              v === "done"
                ? setFilter({ status: "done", intent: undefined })
                : setFilter({ status: undefined, intent: v === "all" || !v ? undefined : (v as CardIntent) })
            }
            variant="outline"
            size="sm"
          >
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            <ToggleGroupItem value="decide">Decide</ToggleGroupItem>
            <ToggleGroupItem value="act">Act</ToggleGroupItem>
            <ToggleGroupItem value="know">Know</ToggleGroupItem>
            <ToggleGroupItem value="done">Done</ToggleGroupItem>
          </ToggleGroup>

          <Select value={search.agent ?? "all"} onValueChange={(v) => setFilter({ agent: v === "all" ? undefined : (v as AgentId) })}>
            <SelectTrigger size="sm" className="w-36">
              <BotIcon className="size-3.5 text-muted-foreground" />
              <SelectValue placeholder="All agents" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All agents</SelectItem>
              {agents.map((a) => (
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
              <TagIcon className="size-3.5 text-muted-foreground" />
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
          {view === "board" && section && (
            <Badge variant="secondary" className="gap-1">
              {section.label}
              <button onClick={clearSection} aria-label="Clear section">
                <XIcon className="size-3" />
              </button>
            </Badge>
          )}
          {search.intent && (
            <Badge variant="secondary" className="gap-1">
              {search.intent}
              <button onClick={() => setFilter({ intent: undefined })} aria-label="Clear intent">
                <XIcon className="size-3" />
              </button>
            </Badge>
          )}
          {search.status === "done" && (
            <Badge variant="secondary" className="gap-1">
              Done
              <button onClick={() => setFilter({ status: undefined })} aria-label="Clear status">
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
          <Button variant="ghost" size="xs" onClick={clearAllFilters}>
            Clear all
          </Button>
        </div>
      )}

      {isPending && view === "list" ? (
        <CardRowsSkeleton count={5} />
      ) : isPending && view === "board" ? (
        renderBoard()
      ) : (view === "board"
        ? boardColumns.every((col) => col.cards.length === 0)
        : search.status === "done"
          ? g.done.length === 0
          : totalVisible === 0 && g.snoozed.length === 0 && responded.length === 0) ? (
        <Empty className="my-12 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              {hasFilters ? <FilterIcon /> : <CheckCircle2Icon className="text-success" />}
            </EmptyMedia>
            <EmptyTitle>
              {search.status === "done" && !search.agent && !search.tag ? "Nothing done yet" : hasFilters ? "No cards match those filters" : "Inbox zero"}
            </EmptyTitle>
            <EmptyDescription>
              {hasFilters ? "Clear a filter." : "Nothing waiting."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {hasFilters && (
              <Button variant="outline" size="sm" onClick={clearAllFilters}>
                Clear filters
              </Button>
            )}
          </EmptyContent>
        </Empty>
      ) : view === "board" ? (
        renderBoard()
      ) : (
        <div className="space-y-10">
          {today.length > 0 && (
            <section>
              <SectionHeading id="today" title="Today" count={today.length} />
              {renderGroup(today)}
            </section>
          )}

          {review.length > 0 && (
            <section>
              <SectionHeading id="review" title="Needs review" count={review.length} />
              {renderGroup(review)}
            </section>
          )}

          {stale.length > 0 && (
            <section>
              <SectionHeading
                id="stale"
                title="Stale"
                count={stale.length}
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
                id="know"
                title="Know"
                count={fyi.length}
              />
              {renderGroup(fyi)}
            </section>
          )}

          {responded.length > 0 && (
            <section>
              <SectionHeading
                id="responded"
                title="Responded"
                count={responded.length}
              />
              {renderGroup(responded)}
            </section>
          )}

          {search.status === "done" && g.done.length > 0 && (
            <section>
              <SectionHeading id="done" title="Done" count={g.done.length} />
              {renderGroup(g.done)}
            </section>
          )}

          {g.snoozed.length > 0 && (
            <section>
              <SectionHeading
                id="snoozed"
                title="Snoozed"
                count={g.snoozed.length}
              />
              <div className="space-y-2">
                {g.snoozed.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-muted/25 px-4 py-3">
                    <BellOffIcon className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <button
                        onClick={() => { setActiveId(c.id); setDrawerId(c.id) }}
                        className="text-left text-sm font-medium hover:underline underline-offset-4"
                      >
                        {c.title}
                      </button>
                      <p className="text-xs text-muted-foreground">
                        {agentName(c.source_agent)} · returns {c.snoozed_until ? relative(c.snoozed_until) : "later"}
                      </p>
                    </div>
                    <Button size="xs" variant="outline" onClick={() => unsnooze.mutate({ id: c.id })}>
                      <SparklesIcon />
                      Bring back
                    </Button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
      <CardDrawer
        card={cards.find((c) => c.id === drawerId) ?? null}
        onClose={() => setDrawerId(null)}
      />
    </Page>
  )
}
