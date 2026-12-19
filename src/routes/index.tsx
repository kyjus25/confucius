import { createFileRoute, Link } from "@tanstack/react-router"
import * as React from "react"
import { ArrowRightIcon, BellOffIcon, CheckCircle2Icon, HourglassIcon, InboxIcon, ZapIcon } from "lucide-react"
import { groupInbox } from "@/lib/selectors"
import { useMe, useTickets } from "@/lib/queries"
import { relative, ticketDateMs } from "@/lib/format"
import { Page, SectionHeading } from "@/components/page"
import { Sunrise } from "@/components/sunrise"
import { TicketRow } from "@/components/ticket/ticket-row"
import { DashboardCard } from "@/components/ticket/dashboard-card"
import { TicketDrawer } from "@/components/ticket/ticket-drawer"
import { DashboardCardSkeleton, TicketRowsSkeleton } from "@/components/skeletons"
import { Skeleton } from "@/components/ui/skeleton"
import { Card, CardAction, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"

export const Route = createFileRoute("/")({ component: Home })

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"
}

function Home() {
  const { data: tickets = [], isPending } = useTickets()
  const { data: me } = useMe()
  const [drawerId, setDrawerId] = React.useState<string | null>(null)
  const g = groupInbox(tickets)
  const today = new Date().toDateString()
  const closedToday = tickets.filter((c) => c.resolution && new Date(c.resolution.at).toDateString() === today && c.kind !== "dashboard")
  const respondedToday = tickets.filter(
    (c) => c.kind !== "dashboard" && c.responses.some((r) => new Date(r.at).toDateString() === today),
  ).length
  const remaining = g.total
  const progress = (closedToday.length + g.responded.length) / Math.max(1, closedToday.length + g.responded.length + remaining)
  const open = tickets.filter((c) => c.status === "open" && c.kind !== "dashboard")
  const oldest = [...open].sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at))[0]
  const urgent = open.filter((c) => c.urgency === "now")
  const openDecisions = open.filter((c) => c.kind !== "fyi").length
  const openSub =
    [g.today.length ? `${g.today.length} today` : null, g.stale.length ? `${g.stale.length} stale` : null]
      .filter(Boolean)
      .join(", ") || (openDecisions ? "Nothing due today" : "All clear")
  const needs = [...g.today, ...g.review].filter((c) => c.kind !== "fyi").slice(0, 4)
  const dash = tickets.filter((c) => c.kind === "dashboard" && c.status === "open")
  // The "Your day" card is whichever dashboard card the agent keeps
  // under dedupe_key "today" (or tags "life"); no hardcoded ids.
  const life = dash.find((c) => c.dedupe_key === "today" || c.tags.includes("life"))
  // Dated cards first, nearest date first; undated cards last.
  const otherDash = dash.filter((c) => c !== life).sort((a, b) => {
    const da = ticketDateMs(a), db = ticketDateMs(b)
    if (da === null && db === null) return +new Date(b.updated_at) - +new Date(a.updated_at)
    if (da === null) return 1
    if (db === null) return -1
    return da - db
  })
  const pending = tickets.filter((c) => c.decision && ["retrying", "failed"].includes(c.decision.delivery))

  return (
    <Page crumbs={[{ label: "Home" }]}>
      {/* Hero */}
      <section className="relative mb-6 overflow-hidden rounded-2xl border bg-card">
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-full sm:left-1/4 sm:[mask-image:linear-gradient(to_right,transparent,black_32%)]">
          <Sunrise progress={progress} />
        </div>
        <div className="relative space-y-4 p-6 sm:p-8">
          <p className="text-sm text-muted-foreground">
            {new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}
          </p>
          <h1 className="max-w-md text-3xl leading-[1.1] font-semibold tracking-tight sm:text-4xl">
            {greeting()}{me?.firstName ? `, ${me.firstName}` : ""}.
          </h1>
          <div className="max-w-sm text-[0.95rem] leading-[22px] text-muted-foreground">
            {isPending ? (
              <Skeleton className="h-[22px] w-44 max-w-full" />
            ) : remaining === 0 ? (
              <>Nothing waiting.</>
            ) : (
              <>
                <span className="font-medium text-foreground">{remaining} to review</span>, {closedToday.length} cleared.
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button asChild>
              <Link to="/inbox">
                <InboxIcon />
                Open inbox
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {urgent.length > 0 && (
        <Alert className="mb-6 border-destructive/45 bg-destructive/[0.05] [&>svg]:text-destructive">
          <ZapIcon />
          <AlertTitle>{urgent.length === 1 ? "One ticket can't wait" : `${urgent.length} tickets can't wait`}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-x-3">
            {urgent.map((c) => (
              <button key={c.id} onClick={() => setDrawerId(c.id)} className="text-left font-medium text-foreground underline-offset-4 hover:underline">
                {c.title}
              </button>
            ))}
          </AlertDescription>
        </Alert>
      )}

      {/* Stats */}
      <section className="mb-10 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 lg:grid-cols-4 *:data-[slot=ticket]:gap-2 *:data-[slot=ticket]:py-4 *:data-[slot=ticket]:shadow-none">
        <Card>
          <CardHeader className="px-4">
            <CardDescription>Open decisions</CardDescription>
            <CardTitle className="tabular text-3xl font-semibold">{isPending ? <Skeleton className="h-9 w-14" /> : openDecisions}</CardTitle>
            {!isPending && (
              <CardAction>
                <Badge variant="outline" className="border-destructive/40 bg-destructive/10 text-destructive">
                  <ZapIcon /> {urgent.length} urgent
                </Badge>
              </CardAction>
            )}
          </CardHeader>
          <CardFooter className="px-4 text-xs text-muted-foreground">{isPending ? <Skeleton className="h-4 w-20" /> : openSub}</CardFooter>
        </Card>
        <Card>
          <CardHeader className="px-4">
            <CardDescription>Waiting longest</CardDescription>
            <CardTitle className="tabular text-3xl font-semibold">{isPending ? <Skeleton className="h-9 w-14" /> : oldest ? relative(oldest.created_at).replace(" ago", "") : "-"}</CardTitle>
            <CardAction>
              <HourglassIcon className="size-4 text-warning" />
            </CardAction>
          </CardHeader>
          <CardFooter className="px-4 text-xs text-muted-foreground">
            {isPending ? (
              <Skeleton className="h-4 w-28" />
            ) : oldest ? (
              <button onClick={() => setDrawerId(oldest.id)} className="line-clamp-1 text-left hover:text-foreground hover:underline">
                {oldest.title}
              </button>
            ) : (
              "Nothing waiting"
            )}
          </CardFooter>
        </Card>
        <Card>
          <CardHeader className="px-4">
            <CardDescription>Answered today</CardDescription>
            <CardTitle className="tabular text-3xl font-semibold">{isPending ? <Skeleton className="h-9 w-14" /> : respondedToday}</CardTitle>
            <CardAction>
              <CheckCircle2Icon className="size-4 text-success" />
            </CardAction>
          </CardHeader>
          <CardFooter className="px-4 text-xs text-muted-foreground">
            {isPending ? <Skeleton className="h-4 w-20" /> : pending.length ? <span className="text-warning">{pending.length} delivery pending</span> : "All delivered"}
          </CardFooter>
        </Card>
        <Card>
          <CardHeader className="px-4">
            <CardDescription>Snoozed</CardDescription>
            <CardTitle className="tabular text-3xl font-semibold">{isPending ? <Skeleton className="h-9 w-14" /> : g.snoozed.length}</CardTitle>
            <CardAction>
              <BellOffIcon className="size-4 text-muted-foreground" />
            </CardAction>
          </CardHeader>
          <CardFooter className="px-4 text-xs text-muted-foreground">
            {isPending ? <Skeleton className="h-4 w-20" /> : g.snoozed[0]?.snoozed_until ? `Next back ${relative(g.snoozed[0].snoozed_until)}` : "None"}
          </CardFooter>
        </Card>
      </section>

      {/* Needs decision + life */}
      <section className="mb-10 grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          <SectionHeading
            title="Needs your decision"
            count={isPending ? undefined : needs.length}
            action={
              <Button asChild variant="link" size="sm" className="h-auto p-0 text-muted-foreground">
                <Link to="/inbox">
                  All{isPending ? "" : ` ${g.total}`} in inbox <ArrowRightIcon />
                </Link>
              </Button>
            }
          />
          {isPending ? (
            <TicketRowsSkeleton count={4} />
          ) : (
            <div className="space-y-2">
              {needs.length === 0 && (
                <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                  Nothing needs your decision. Agents push tickets here when they do.
                </p>
              )}
              {needs.map((c) => (
                <TicketRow key={c.id} ticket={c} onToggle={() => setDrawerId(c.id)} />
              ))}
            </div>
          )}
        </div>
        {isPending ? (
          <div>
            <SectionHeading title="Your day" />
            <DashboardCardSkeleton lines={5} />
          </div>
        ) : (
          life && (
            <div>
              <SectionHeading title="Your day" />
              <DashboardCard ticket={life} onOpen={() => setDrawerId(life.id)} />
            </div>
          )
        )}
      </section>

      {/* Dashboard */}
      <section>
        <SectionHeading title="Dashboard" />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          {isPending ? (
            <>
              <DashboardCardSkeleton />
              <DashboardCardSkeleton lines={4} />
              <DashboardCardSkeleton lines={4} />
              <DashboardCardSkeleton />
            </>
          ) : otherDash.length === 0 ? (
            <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground md:col-span-2">
              No dashboard cards yet. Agents keep standing summaries here by pushing kind "dashboard" tickets.
            </p>
          ) : (
            otherDash.map((c) => <DashboardCard key={c.id} ticket={c} onOpen={() => setDrawerId(c.id)} />)
          )}
        </div>
      </section>

      <TicketDrawer ticket={tickets.find((c) => c.id === drawerId) ?? null} onClose={() => setDrawerId(null)} />
    </Page>
  )
}
