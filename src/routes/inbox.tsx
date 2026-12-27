import * as React from "react"
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router"
import { addDays, set } from "date-fns"
import {
  ArrowLeftIcon,
  BellOffIcon,
  BotIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  Columns3Icon,
  FilterIcon,
  HourglassIcon,
  ListIcon,
  MessageCircleIcon,
  SparklesIcon,
  TagIcon,
  TimerOffIcon,
  XIcon,
  ZapIcon,
} from "lucide-react"
import { groupInbox, inboxViewMeta, isExpired, isInboxView, isOpen, isSnoozeOverdue, type InboxView } from "@/lib/selectors"
import { isCardBlocked, isTerminalStatus } from "@/lib/relations"
import { useAgents, useCards, useCheckStatus, useSnooze, useUnsnooze } from "@/lib/queries"
import type { AgentId, Card, CardIntent, Urgency } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { relative } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Page, PageTitle, SectionHeading } from "@/components/page"
import { CardList, CardRow } from "@/components/card/card-row"
import { preloadCardDrawer, useCardDrawer } from "@/components/card/card-drawer"
import { BoardCardSkeleton, CardRowsSkeleton } from "@/components/skeletons"
import { AgentAvatar, BlockedChip, DeadlineChip, EventChip, ExpiredChip, intentMeta, StatusBadge, Tag, UrgencyDot } from "@/components/card/meta"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

type InboxSearch = {
  view?: InboxView
  agent?: AgentId
  tag?: string
  intent?: CardIntent
  // Legacy support for ?status=done links
  status?: "done"
}

export const Route = createFileRoute("/inbox")({
  validateSearch: (search: Record<string, unknown>): InboxSearch => ({
    view: isInboxView(search.view) ? search.view : undefined,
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
  const hash = useRouterState({ select: (s) => s.location.hash.replace(/^#/, "") })

  const activeView: InboxView | undefined =
    search.view ?? (search.status === "done" ? "done" : isInboxView(hash) ? hash : undefined)

  const { openCard } = useCardDrawer()
  const [activeId, setActiveId] = React.useState<string | null>(null)
  const [expiredOpen, setExpiredOpen] = React.useState(false)
  // Starts as "list" so the first client render matches SSR; the
  // stored choice applies after mount.
  const [layout, setLayout] = React.useState<"list" | "board">("list")
  const layoutHydrated = React.useRef(false)

  React.useEffect(() => {
    try {
      if (window.localStorage.getItem("confucius:inbox-view") === "board") {
        setLayout("board")
      }
    } catch {
      // Storage unavailable. Default view stands.
    }
    layoutHydrated.current = true
  }, [])

  React.useEffect(() => {
    if (!layoutHydrated.current) return
    try {
      window.localStorage.setItem("confucius:inbox-view", layout)
    } catch {
      // Storage unavailable. View choice just will not persist.
    }
  }, [layout])

  const setFilter = (patch: Partial<InboxSearch>) => {
    navigate({
      to: "/inbox",
      search: (prev) => {
        const next: InboxSearch = { ...prev, ...patch }
        if (!next.view) delete next.view
        if (!next.agent) delete next.agent
        if (!next.tag) delete next.tag
        if (!next.intent) delete next.intent
        delete next.status
        return next
      },
      hash: "",
      replace: true,
    })
  }

  const clearView = () => setFilter({ view: undefined })

  const clearAllFilters = () => {
    navigate({ to: "/inbox", search: {}, hash: "", replace: true })
  }

  const allTags = React.useMemo(() => {
    const s = new Set<string>()
    cards.forEach((c) => {
      if (c.intent !== "track" && c.intent !== "note") {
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
      return true
    })
  }, [cards, search.agent, search.tag, search.intent])

  const g = groupInbox(filtered)
  const { today, review, stale, expired, fyi, responded } = g

  const bucketCards: Record<InboxView, Card[]> = {
    today,
    review,
    stale,
    expired,
    know: fyi,
    responded,
    snoozed: g.snoozed,
    done: g.done,
  }

  const activeBucketCards = activeView ? bucketCards[activeView] : null
  const activeBucketIds = React.useMemo(
    () => (activeBucketCards ? new Set(activeBucketCards.map((c) => c.id)) : null),
    [activeBucketCards],
  )

  const boardColumns = React.useMemo(() => {
    const rank: Record<Urgency, number> = { urgent: 0, today: 1, normal: 2 }
    const sorted = filtered
      .filter((c) => c.intent !== "track" && c.intent !== "note" && (!activeBucketIds || activeBucketIds.has(c.id)))
      .sort((a, b) => rank[a.urgency] - rank[b.urgency] || +new Date(b.updated_at) - +new Date(a.updated_at))
    const cols = [
      { id: "needs-review", title: "Needs review", cards: sorted.filter((c) => isOpen(c)) },
      { id: "responded", title: "Responded", cards: sorted.filter((c) => c.status === "responded") },
      { id: "snoozed", title: "Snoozed", cards: sorted.filter((c) => c.status === "snoozed" && !isSnoozeOverdue(c)) },
      {
        id: "done",
        title: "Done",
        cards: sorted.filter((c) => ["done", "resolved", "dismissed", "acknowledged", "withdrawn"].includes(c.status)),
      },
    ]
    return cols
  }, [filtered, activeBucketIds])

  const flatIds = React.useMemo(() => {
    if (layout === "board") {
      return boardColumns.flatMap((col) => col.cards.map((c) => c.id))
    }
    if (activeView) {
      return bucketCards[activeView].map((c) => c.id)
    }
    return [
      ...today,
      ...review,
      ...stale,
      ...(expiredOpen ? expired : []),
      ...fyi,
      ...responded,
      ...g.snoozed,
    ].map((c) => c.id)
  }, [layout, boardColumns, activeView, today, review, stale, expired, expiredOpen, fyi, responded, g.snoozed, g.done])

  React.useEffect(() => {
    if (activeId && !flatIds.includes(activeId)) {
      setActiveId(flatIds[0] ?? null)
    } else if (!activeId && flatIds.length > 0) {
      setActiveId(flatIds[0])
    }
  }, [flatIds, activeId])

  // Keyboard navigation: j/k, e, o, s, x, r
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
        openCard(activeId)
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
          openCard(c.id)
        }
      } else if (e.key === "r" && activeId) {
        e.preventDefault()
        statusCheck.mutate({ id: activeId })
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [flatIds, activeId, filtered, openCard, snooze.mutate, statusCheck.mutate])

  const hasSubFilters = !!(search.agent || search.tag || search.intent)
  const hasAnyFilter = hasSubFilters || !!activeView
  const openCount = today.length + review.length + stale.length + fyi.length
  const headlineCount = activeView ? bucketCards[activeView].length : openCount

  const crumbs = activeView
    ? [{ label: "Inbox", to: "/inbox" }, { label: inboxViewMeta[activeView].label }]
    : search.agent
      ? [{ label: "Inbox", to: "/inbox" }, { label: agentName(search.agent) }]
      : [{ label: "Inbox" }]

  const pageTitle = activeView ? inboxViewMeta[activeView].label : "Inbox"
  const openBreakdown = [
    today.length ? `${today.length} today` : null,
    stale.length ? `${stale.length} stale` : null,
    expired.length ? `${expired.length} expired` : null,
    g.snoozed.length ? `${g.snoozed.length} snoozed` : null,
  ]
    .filter(Boolean)
    .join(" · ")
  const pageDescription = isPending
    ? "\u00a0"
    : activeView
      ? inboxViewMeta[activeView].description
      : openCount === 0
        ? expired.length > 0
          ? openBreakdown
          : "All clear, nothing waiting for review."
        : openBreakdown || `${openCount} open ${openCount === 1 ? "card" : "cards"} waiting for review`

  const renderGroup = (list: Card[]) => (
    <CardList>
      {list.map((c) => (
        <CardRow
          key={c.id}
          card={c}
          active={activeId === c.id}
          onFocus={() => setActiveId(c.id)}
          onToggle={() => {
            setActiveId(c.id)
            openCard(c.id)
          }}
        />
      ))}
    </CardList>
  )

  const renderSnoozedList = (list: Card[]) => (
    <CardList>
      {list.map((c) => (
        <div
          key={c.id}
          data-active={activeId === c.id || undefined}
          className={cn(
            "flex flex-wrap items-center gap-3.5 px-4 py-3.5 transition-colors",
            activeId === c.id ? "bg-accent/45" : "hover:bg-muted/40",
          )}
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60 text-muted-foreground">
            <BellOffIcon className="size-4" />
          </span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setActiveId(c.id)
                openCard(c.id)
              }}
              onMouseEnter={preloadCardDrawer}
              onFocus={preloadCardDrawer}
              className="block max-w-full truncate text-left text-sm font-medium text-foreground hover:underline underline-offset-4"
            >
              {c.title}
            </button>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span>
                {agentName(c.source_agent)} · returns {c.snoozed_until ? relative(c.snoozed_until) : "later"}
              </span>
              <ExpiredChip card={c} className="h-5 px-1.5 text-[11px]" />
            </div>
          </div>
          <Button size="xs" variant="outline" onClick={() => unsnooze.mutate({ id: c.id })}>
            <SparklesIcon />
            Bring back
          </Button>
        </div>
      ))}
    </CardList>
  )

  const boardTitle = (c: Card) => c.short_title ?? (c.title.length > 44 ? `${c.title.slice(0, 43).trimEnd()}…` : c.title)

  const renderBoardCard = (c: Card) => {
    const KindIcon = intentMeta[c.intent].icon
    const isUrgent = c.urgency === "urgent" && c.status === "open"
    const isBlocked = !isTerminalStatus(c.status) && isCardBlocked(c)
    return (
      <button
        key={c.id}
        type="button"
        onClick={() => {
          setActiveId(c.id)
          openCard(c.id)
        }}
        onMouseEnter={preloadCardDrawer}
        onFocus={() => {
          setActiveId(c.id)
          preloadCardDrawer()
        }}
        className={cn(
          "group relative block w-full overflow-hidden rounded-lg border bg-card px-3.5 py-3 text-left transition-all hover:border-foreground/20 hover:shadow-xs",
          isUrgent && "before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-r-full before:bg-destructive",
          activeId === c.id && "border-primary/50 ring-2 ring-primary/15",
        )}
      >
        <span className="flex items-start gap-2">
          <span className="flex h-5 shrink-0 items-center">
            <UrgencyDot urgency={c.urgency} />
          </span>
          <span className="min-w-0 flex-1 text-[13.5px] leading-snug font-medium text-foreground">{boardTitle(c)}</span>
        </span>
        {(c.tags.length > 0 || isUrgent || isExpired(c) || isBlocked || c.deadline || (c.events?.length ?? 0) > 0) && (
          <span className="mt-2 flex flex-wrap items-center gap-1 pl-4">
            {isUrgent && (
              <Badge variant="outline" className="h-4.5 gap-0.5 border-destructive/30 bg-destructive/10 px-1.5 text-[10px] font-medium text-destructive">
                <ZapIcon className="size-2.5" />
                Urgent
              </Badge>
            )}
            <ExpiredChip card={c} className="h-4.5 px-1.5 text-[10px]" />
            <BlockedChip card={c} className="h-4.5 px-1.5 text-[10px]" />
            <EventChip card={c} className="h-4.5 px-1.5 text-[10px]" />
            <DeadlineChip card={c} className="h-4.5 px-1.5 text-[10px]" />
            {c.tags.slice(0, 2).map((t) => (
              <Tag key={t}>{t}</Tag>
            ))}
          </span>
        )}
        <span className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 pl-4 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <AgentAvatar id={c.source_agent} className="size-4 text-[8px]" />
            <span className="whitespace-nowrap">{agentName(c.source_agent)}</span>
          </span>
          <span className="tabular">{relative(c.created_at)}</span>
          {c.chat.length > 0 && (
            <span className="inline-flex items-center gap-0.5 tabular">
              <MessageCircleIcon className="size-3" />
              {c.chat.length}
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {c.status !== "open" && c.status !== "responded" && c.status !== "snoozed" && <StatusBadge card={c} />}
            <KindIcon className={cn("size-3.5", (intentMeta[c.intent] ?? intentMeta.note).cls)} aria-label={(intentMeta[c.intent] ?? intentMeta.note).label} />
          </span>
        </span>
        {c.status === "snoozed" && (
          <span className="mt-1.5 block pl-4 text-[11px] text-muted-foreground">
            Returns {c.snoozed_until ? relative(c.snoozed_until) : "later"}
          </span>
        )}
      </button>
    )
  }

  const renderBoard = () => (
    <div className="flex snap-x snap-mandatory gap-3.5 overflow-x-auto pb-2 sm:snap-none">
      {boardColumns.map((col) => (
        <section
          key={col.id}
          className="w-[85%] max-w-80 shrink-0 snap-start rounded-xl border bg-muted/30 p-2.5 sm:w-auto sm:max-w-none sm:min-w-64 sm:flex-1"
        >
          <h2 className="mb-2 flex items-center justify-between px-1.5 py-0.5 text-[13px] font-semibold text-foreground/90">
            <span>{col.title}</span>
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-background px-1.5 text-[11px] font-medium text-muted-foreground tabular border">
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
              <p className="rounded-lg border border-dashed bg-background/40 py-8 text-center text-xs text-muted-foreground">
                No cards
              </p>
            ) : (
              col.cards.map(renderBoardCard)
            )}
          </div>
        </section>
      ))}
    </div>
  )

  const isEmpty =
    layout === "board"
      ? boardColumns.every((col) => col.cards.length === 0)
      : activeView
        ? bucketCards[activeView].length === 0
        : openCount === 0 && expired.length === 0 && g.snoozed.length === 0 && responded.length === 0

  return (
    <Page crumbs={crumbs}>
      <PageTitle
        title={pageTitle}
        description={pageDescription}
        badge={
          !isPending && (
            <Badge variant="secondary" className="h-6 rounded-full px-2.5 text-xs font-medium tabular">
              {headlineCount}
            </Badge>
          )
        }
      >
        <div className="flex items-center gap-2">
          {activeView && (
            <Button variant="outline" size="sm" onClick={clearView}>
              <ArrowLeftIcon />
              All open
            </Button>
          )}
          <ToggleGroup
            type="single"
            value={layout}
            onValueChange={(v) => {
              if (v === "list" || v === "board") setLayout(v)
            }}
            variant="outline"
            size="sm"
            aria-label="Layout"
          >
            <ToggleGroupItem value="list" aria-label="List view" title="List view">
              <ListIcon />
            </ToggleGroupItem>
            <ToggleGroupItem value="board" aria-label="Board view" title="Board view">
              <Columns3Icon />
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </PageTitle>

      {/* Filter bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        {activeView !== "know" ? (
          <Tabs
            value={search.intent ?? "all"}
            onValueChange={(v) => setFilter({ intent: v === "all" ? undefined : (v as CardIntent) })}
          >
            <TabsList className="h-8">
              <TabsTrigger value="all" className="px-2.5 text-xs">All</TabsTrigger>
              <TabsTrigger value="decide" className="px-2.5 text-xs">Decide</TabsTrigger>
              <TabsTrigger value="act" className="px-2.5 text-xs">Act</TabsTrigger>
              <TabsTrigger value="know" className="px-2.5 text-xs">Know</TabsTrigger>
            </TabsList>
          </Tabs>
        ) : (
          <div />
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Select value={search.agent ?? "all"} onValueChange={(v) => setFilter({ agent: v === "all" ? undefined : (v as AgentId) })}>
            <SelectTrigger size="sm" className="w-36 bg-card">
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
            <SelectTrigger size="sm" className="w-36 bg-card">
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
      </div>

      {/* Active filter strip */}
      {hasAnyFilter && (
        <div className="mb-5 flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
          <span className="text-xs text-muted-foreground">Showing</span>
          {activeView && (
            <Badge variant="secondary" className="gap-1 bg-background border">
              {inboxViewMeta[activeView].label}
              <button onClick={clearView} aria-label="Clear view filter" className="rounded-full p-0.5 hover:bg-muted">
                <XIcon className="size-3" />
              </button>
            </Badge>
          )}
          {search.intent && (
            <Badge variant="secondary" className="gap-1 bg-background border capitalize">
              {search.intent}
              <button onClick={() => setFilter({ intent: undefined })} aria-label="Clear intent filter" className="rounded-full p-0.5 hover:bg-muted">
                <XIcon className="size-3" />
              </button>
            </Badge>
          )}
          {search.agent && (
            <Badge variant="secondary" className="gap-1 bg-background border">
              {agentName(search.agent)}
              <button onClick={() => setFilter({ agent: undefined })} aria-label="Clear agent filter" className="rounded-full p-0.5 hover:bg-muted">
                <XIcon className="size-3" />
              </button>
            </Badge>
          )}
          {search.tag && (
            <Badge variant="secondary" className="gap-1 bg-background border">
              #{search.tag}
              <button onClick={() => setFilter({ tag: undefined })} aria-label="Clear tag filter" className="rounded-full p-0.5 hover:bg-muted">
                <XIcon className="size-3" />
              </button>
            </Badge>
          )}
          <Button variant="ghost" size="xs" onClick={clearAllFilters} className="ml-auto text-muted-foreground hover:text-foreground">
            Show all open
          </Button>
        </div>
      )}

      {isPending && layout === "list" ? (
        <CardRowsSkeleton count={5} />
      ) : isPending && layout === "board" ? (
        renderBoard()
      ) : isEmpty ? (
        <Empty className="my-12 border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              {hasAnyFilter ? <FilterIcon /> : <CheckCircle2Icon className="text-success" />}
            </EmptyMedia>
            <EmptyTitle>
              {activeView === "done" && !hasSubFilters
                ? "Nothing done yet"
                : activeView && !hasSubFilters
                  ? `Nothing in ${inboxViewMeta[activeView].label.toLowerCase()}`
                  : hasAnyFilter
                    ? "No cards match those filters"
                    : "Inbox zero"}
            </EmptyTitle>
            <EmptyDescription>
              {hasAnyFilter ? "Return to all open cards or adjust your filters." : "Nothing waiting for your review."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {hasAnyFilter && (
              <Button variant="outline" size="sm" onClick={clearAllFilters}>
                Show all open
              </Button>
            )}
          </EmptyContent>
        </Empty>
      ) : layout === "board" ? (
        renderBoard()
      ) : activeView ? (
        activeView === "snoozed" ? renderSnoozedList(g.snoozed) : renderGroup(bucketCards[activeView])
      ) : (
        <div className="space-y-8">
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
                  <Badge variant="outline" className="h-5 gap-1 border-warning/40 bg-warning/8 px-2 text-[11px] font-normal text-warning">
                    <HourglassIcon className="size-3" />
                    &gt; 7 days
                  </Badge>
                }
              />
              {renderGroup(stale)}
            </section>
          )}

          {expired.length > 0 && (
            <Collapsible open={expiredOpen} onOpenChange={setExpiredOpen} asChild>
              <section id="expired" className="scroll-mt-20">
                <div className="mb-2.5 flex items-center justify-between gap-3">
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      className="flex min-w-0 items-center gap-2 text-left text-[13px] font-semibold text-foreground/90 outline-none hover:text-foreground focus-visible:underline"
                    >
                      <ChevronRightIcon
                        className={cn(
                          "size-3.5 shrink-0 text-muted-foreground transition-transform",
                          expiredOpen && "rotate-90",
                        )}
                      />
                      <span>Expired</span>
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 text-[11px] font-medium text-muted-foreground tabular">
                        {expired.length}
                      </span>
                    </button>
                  </CollapsibleTrigger>
                  <Badge variant="outline" className="h-5 gap-1 border-warning/40 bg-warning/8 px-2 text-[11px] font-normal text-warning">
                    <TimerOffIcon className="size-3" />
                    Awaiting owner
                  </Badge>
                </div>
                <CollapsibleContent>{renderGroup(expired)}</CollapsibleContent>
              </section>
            </Collapsible>
          )}

          {fyi.length > 0 && (
            <section>
              <SectionHeading id="know" title="Know" count={fyi.length} />
              {renderGroup(fyi)}
            </section>
          )}

          {responded.length > 0 && (
            <section>
              <SectionHeading id="responded" title="Responded" count={responded.length} />
              {renderGroup(responded)}
            </section>
          )}

          {g.snoozed.length > 0 && (
            <section>
              <SectionHeading id="snoozed" title="Snoozed" count={g.snoozed.length} />
              {renderSnoozedList(g.snoozed)}
            </section>
          )}
        </div>
      )}
    </Page>
  )
}
