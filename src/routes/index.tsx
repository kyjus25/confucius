import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import * as React from "react"
import { ArrowRightIcon, BellOffIcon, CheckCircle2Icon, HourglassIcon, InboxIcon, ZapIcon } from "lucide-react"
import { groupInbox, isExpired, isOpen } from "@/lib/selectors"
import { useMe, useCards } from "@/lib/queries"
import { relative } from "@/lib/format"
import { buildYourDay, groupDashboardSections, selectDashboardCards, type DashboardTab } from "@/lib/dashboard"
import { Page, SectionHeading } from "@/components/page"
import { Sunrise } from "@/components/sunrise"
import { CardList, CardRow } from "@/components/card/card-row"
import { DashboardSection } from "@/components/card/dashboard-section"
import { YourDayCard } from "@/components/card/your-day-card"
import { preloadCardDrawer, useCardDrawer } from "@/components/card/card-drawer"
import { DashboardCardSkeleton, CardRowsSkeleton } from "@/components/skeletons"
import { Skeleton } from "@/components/ui/skeleton"
import { Card, CardAction, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"

type HomeSearch = {
  tab?: string
}

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): HomeSearch => ({
    tab: typeof search.tab === "string" && search.tab.trim() ? search.tab.trim() : undefined,
  }),
  component: Home,
})

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"
}

function Home() {
  const { data: cards = [], isPending } = useCards()
  const { data: me } = useMe()
  const { openCard } = useCardDrawer()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const g = groupInbox(cards)
  const today = new Date().toDateString()
  const closedToday = cards.filter((c) => c.resolution && new Date(c.resolution.at).toDateString() === today && c.intent !== "track" && c.intent !== "note")
  const respondedToday = cards.filter(
    (c) => c.intent !== "track" && c.intent !== "note" && c.responses.some((r) => new Date(r.at).toDateString() === today),
  ).length
  const remaining = g.total
  const progress = (closedToday.length + g.responded.length) / Math.max(1, closedToday.length + g.responded.length + remaining)
  const open = cards.filter((c) => isOpen(c) && c.intent !== "track" && c.intent !== "note")
  const activeOpen = open.filter((c) => !isExpired(c))
  const oldest = [...activeOpen].sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at))[0]
  const urgent = activeOpen.filter((c) => c.urgency === "urgent")
  const openDecisions = g.today.length + g.review.length + g.stale.length
  const openSub =
    [
      g.today.length ? `${g.today.length} today` : null,
      g.stale.length ? `${g.stale.length} stale` : null,
      g.expired.length ? `${g.expired.length} expired` : null,
    ]
      .filter(Boolean)
      .join(", ") || (openDecisions ? "Nothing due today" : "All clear")
  const needs = [...g.today, ...g.review].filter((c) => c.intent !== "know").slice(0, 5)
  const yourDay = buildYourDay(cards)
  const otherDash = selectDashboardCards(cards)
  const dashboardTabs = React.useMemo(() => groupDashboardSections(otherDash), [otherDash])
  const pending = cards.filter((c) => c.decision && ["retrying", "failed"].includes(c.decision.delivery))

  // If the URL points at a section that disappeared (e.g. closed via SSE), clear ?tab to the first tab.
  React.useEffect(() => {
    if (isPending || !search.tab) return
    const target = search.tab.toLowerCase()
    const exists =
      dashboardTabs.hasSections &&
      dashboardTabs.tabs.some(
        (t) => t.id === target || t.label.toLowerCase() === target,
      )
    if (!exists) {
      void navigate({
        to: "/",
        search: {},
        replace: true,
        resetScroll: false,
      })
    }
  }, [isPending, search.tab, dashboardTabs, navigate])

  const handleSelectDashboardTab = React.useCallback(
    (tab: DashboardTab) => {
      void navigate({
        to: "/",
        search: tab.id === dashboardTabs.defaultTabId ? {} : { tab: tab.label },
        replace: true,
        resetScroll: false,
      })
    },
    [navigate, dashboardTabs.defaultTabId],
  )

  return (
    <Page crumbs={[{ label: "Home" }]}>
      {/* Hero */}
      <section className="relative mb-6 overflow-hidden rounded-2xl border bg-card">
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-full sm:left-1/4 sm:[mask-image:linear-gradient(to_right,transparent,black_32%)]">
          <Sunrise progress={progress} />
        </div>
        <div className="relative space-y-3.5 p-6 sm:p-8">
          <p className="text-xs font-medium text-muted-foreground">
            {new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}
          </p>
          <h1 className="max-w-md text-3xl leading-[1.1] font-semibold tracking-tight sm:text-4xl">
            {greeting()}{me?.firstName ? `, ${me.firstName}` : ""}.
          </h1>
          <div className="max-w-sm text-sm leading-6 text-muted-foreground">
            {isPending ? (
              <Skeleton className="h-5 w-44 max-w-full" />
            ) : remaining === 0 ? (
              <>All caught up, nothing waiting.</>
            ) : (
              <>
                <span className="font-medium text-foreground">{remaining} to review</span>, {closedToday.length} cleared today.
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button asChild size="sm">
              <Link to="/inbox" search={{}}>
                <InboxIcon />
                Open inbox
              </Link>
            </Button>
            {!isPending && g.today.length > 0 && (
              <Button asChild size="sm" variant="outline" className="bg-background/80 backdrop-blur-xs">
                <Link to="/inbox" search={{ view: "today" }}>
                  Review today ({g.today.length})
                </Link>
              </Button>
            )}
          </div>
        </div>
      </section>

      {/* Urgent callout */}
      {urgent.length > 0 && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-destructive/30 bg-card px-4 py-3"
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <ZapIcon className="size-3.5" />
          </span>
          <div className="min-w-0 flex-1 text-sm">
            <span className="font-medium text-destructive">
              {urgent.length === 1 ? "Urgent: " : `${urgent.length} urgent: `}
            </span>
            <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
              {urgent.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => openCard(c.id)}
                  onMouseEnter={preloadCardDrawer}
                  onFocus={preloadCardDrawer}
                  onPointerDown={preloadCardDrawer}
                  onTouchStart={preloadCardDrawer}
                  className="text-left font-medium text-foreground underline-offset-4 hover:underline"
                >
                  {c.title}
                </button>
              ))}
            </span>
          </div>
        </div>
      )}

      {/* Stats */}
      <section className="mb-6 grid grid-cols-1 gap-2 sm:mb-8 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4 *:data-[slot=card]:gap-2 *:data-[slot=card]:py-4 *:data-[slot=card]:shadow-none max-sm:*:data-[slot=card]:grid max-sm:*:data-[slot=card]:grid-cols-[minmax(0,1fr)_auto_auto] max-sm:*:data-[slot=card]:items-center max-sm:*:data-[slot=card]:gap-x-2 max-sm:*:data-[slot=card]:gap-y-0.5 max-sm:*:data-[slot=card]:px-3.5 max-sm:*:data-[slot=card]:py-2.5">
        <Card className="transition-colors hover:border-foreground/20">
          <CardHeader className="px-4 max-sm:contents">
            <CardDescription className="text-xs max-sm:col-start-1 max-sm:row-start-1 max-sm:min-w-0 max-sm:font-medium max-sm:text-foreground">
              Open decisions
            </CardDescription>
            <CardTitle className="tabular text-xl font-semibold max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-1 max-sm:self-center max-sm:justify-self-end sm:text-3xl">
              {isPending ? <Skeleton className="h-6 w-10 sm:h-8 sm:w-12" /> : (
                <Link to="/inbox" search={{}} className="hover:text-primary transition-colors">
                  {openDecisions}
                </Link>
              )}
            </CardTitle>
            {!isPending && urgent.length > 0 && (
              <CardAction className="max-sm:self-center">
                <Badge variant="outline" className="h-5 border-destructive/35 bg-destructive/10 px-1.5 text-[11px] text-destructive">
                  <ZapIcon className="size-2.5" /> {urgent.length} urgent
                </Badge>
              </CardAction>
            )}
          </CardHeader>
          <CardFooter className="px-4 text-xs text-muted-foreground max-sm:col-start-1 max-sm:row-start-2 max-sm:min-w-0 max-sm:px-0">
            {isPending ? <Skeleton className="h-4 w-20" /> : openSub}
          </CardFooter>
        </Card>

        <Card className="transition-colors hover:border-foreground/20">
          <CardHeader className="px-4 max-sm:contents">
            <CardDescription className="text-xs max-sm:col-start-1 max-sm:row-start-1 max-sm:min-w-0 max-sm:font-medium max-sm:text-foreground">
              Waiting longest
            </CardDescription>
            <CardTitle className="tabular text-xl font-semibold max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-1 max-sm:self-center max-sm:justify-self-end sm:text-3xl">
              {isPending ? <Skeleton className="h-6 w-10 sm:h-8 sm:w-12" /> : oldest ? relative(oldest.created_at).replace(" ago", "") : "-"}
            </CardTitle>
            <CardAction className="max-sm:self-center">
              <HourglassIcon className="size-4 text-warning" />
            </CardAction>
          </CardHeader>
          <CardFooter className="px-4 text-xs text-muted-foreground max-sm:col-start-1 max-sm:row-start-2 max-sm:min-w-0 max-sm:px-0">
            {isPending ? (
              <Skeleton className="h-4 w-28" />
            ) : oldest ? (
              <button
                type="button"
                onClick={() => openCard(oldest.id)}
                onMouseEnter={preloadCardDrawer}
                onFocus={preloadCardDrawer}
                onPointerDown={preloadCardDrawer}
                onTouchStart={preloadCardDrawer}
                className="line-clamp-1 min-w-0 text-left hover:text-foreground hover:underline underline-offset-4"
              >
                {oldest.title}
              </button>
            ) : (
              "Nothing waiting"
            )}
          </CardFooter>
        </Card>

        <Card className="transition-colors hover:border-foreground/20">
          <CardHeader className="px-4 max-sm:contents">
            <CardDescription className="text-xs max-sm:col-start-1 max-sm:row-start-1 max-sm:min-w-0 max-sm:font-medium max-sm:text-foreground">
              Answered today
            </CardDescription>
            <CardTitle className="tabular text-xl font-semibold max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-1 max-sm:self-center max-sm:justify-self-end sm:text-3xl">
              {isPending ? <Skeleton className="h-6 w-10 sm:h-8 sm:w-12" /> : (
                <Link to="/history" className="hover:text-primary transition-colors">
                  {respondedToday}
                </Link>
              )}
            </CardTitle>
            <CardAction className="max-sm:self-center">
              <CheckCircle2Icon className="size-4 text-success" />
            </CardAction>
          </CardHeader>
          <CardFooter className="px-4 text-xs text-muted-foreground max-sm:col-start-1 max-sm:row-start-2 max-sm:min-w-0 max-sm:px-0">
            {isPending ? <Skeleton className="h-4 w-20" /> : pending.length ? <span className="text-warning">{pending.length} delivery pending</span> : "All delivered"}
          </CardFooter>
        </Card>

        <Card className="transition-colors hover:border-foreground/20">
          <CardHeader className="px-4 max-sm:contents">
            <CardDescription className="text-xs max-sm:col-start-1 max-sm:row-start-1 max-sm:min-w-0 max-sm:font-medium max-sm:text-foreground">
              Snoozed
            </CardDescription>
            <CardTitle className="tabular text-xl font-semibold max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-1 max-sm:self-center max-sm:justify-self-end sm:text-3xl">
              {isPending ? <Skeleton className="h-6 w-10 sm:h-8 sm:w-12" /> : (
                <Link to="/inbox" search={{ view: "snoozed" }} className="hover:text-primary transition-colors">
                  {g.snoozed.length}
                </Link>
              )}
            </CardTitle>
            <CardAction className="max-sm:self-center">
              <BellOffIcon className="size-4 text-muted-foreground" />
            </CardAction>
          </CardHeader>
          <CardFooter className="px-4 text-xs text-muted-foreground max-sm:col-start-1 max-sm:row-start-2 max-sm:min-w-0 max-sm:px-0">
            {isPending ? <Skeleton className="h-4 w-20" /> : g.snoozed[0]?.snoozed_until ? `Next back ${relative(g.snoozed[0].snoozed_until)}` : "None"}
          </CardFooter>
        </Card>
      </section>

      {/* Needs decision + life */}
      <section className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          <SectionHeading
            title="Needs your decision"
            count={isPending ? undefined : needs.length}
            action={
              <Button asChild variant="ghost" size="xs" className="text-muted-foreground hover:text-foreground">
                <Link to="/inbox" search={{}}>
                  View all{isPending ? "" : ` ${g.total}`}
                  <ArrowRightIcon />
                </Link>
              </Button>
            }
          />
          {isPending ? (
            <CardRowsSkeleton count={4} />
          ) : needs.length === 0 ? (
            <p className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
              Nothing needs your decision. Agents push cards here when they do.
            </p>
          ) : (
            <CardList>
              {needs.map((c) => (
                <CardRow key={c.id} card={c} onToggle={() => openCard(c.id)} />
              ))}
            </CardList>
          )}
        </div>
        <div className="flex min-w-0 flex-col">
          <SectionHeading title="Your day" />
          {isPending ? (
            <DashboardCardSkeleton className="h-auto flex-auto" lines={5} />
          ) : (
            <YourDayCard model={yourDay} onOpenCard={openCard} />
          )}
        </div>
      </section>

      {/* Dashboard */}
      <DashboardSection
        cards={otherDash}
        model={dashboardTabs}
        isPending={isPending}
        selectedTab={search.tab}
        onSelectTab={handleSelectDashboardTab}
        onOpenCard={openCard}
      />
    </Page>
  )
}
