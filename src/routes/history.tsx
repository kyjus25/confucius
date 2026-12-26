import * as React from "react"
import { createFileRoute } from "@tanstack/react-router"
import { BotIcon, HistoryIcon, RotateCwIcon } from "lucide-react"
import { isClosed } from "@/lib/selectors"
import { useAgents, useCards, useRetryDelivery } from "@/lib/queries"
import type { AgentId, Card, Resolution } from "@/lib/types"
import { clock, dayLabel } from "@/lib/format"
import { Page, PageTitle, SectionHeading } from "@/components/page"
import { preloadCardDrawer, useCardDrawer } from "@/components/card/card-drawer"
import { AgentAvatar, AgentChip, DeliveryBadge, IntentBadge, ResolutionBadge } from "@/components/card/meta"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ListRowsSkeleton } from "@/components/skeletons"

export const Route = createFileRoute("/history")({
  component: HistoryPage,
})

function HistoryPage() {
  const { data: cards = [], isPending } = useCards()
  const retryDelivery = useRetryDelivery()
  const { data: agents = [] } = useAgents()
  const { openCard } = useCardDrawer()
  const [resolution, setResolution] = React.useState<string>("all")
  const [agent, setAgent] = React.useState<string>("all")

  const closed = React.useMemo(() => {
    return cards
      .filter(isClosed)
      .filter((c) => (resolution === "all" ? true : c.resolution?.kind === resolution))
      .filter((c) => (agent === "all" ? true : c.source_agent === agent))
      .sort((a, b) => +new Date(b.resolution?.at ?? b.updated_at) - +new Date(a.resolution?.at ?? a.updated_at))
  }, [cards, resolution, agent])

  const grouped = React.useMemo(() => {
    const map = new Map<string, Card[]>()
    for (const c of closed) {
      const label = dayLabel(c.resolution?.at ?? c.updated_at)
      const list = map.get(label) ?? []
      list.push(c)
      map.set(label, list)
    }
    return [...map.entries()]
  }, [closed])

  const counts = React.useMemo(() => {
    const all = cards.filter(isClosed)
    const count = (k: Resolution["kind"]) => all.filter((c) => c.resolution?.kind === k).length
    return {
      all: all.length,
      Done: count("Done"),
      Resolved: count("Resolved"),
      Dismissed: count("Dismissed"),
      Acknowledged: count("Acknowledged"),
      Withdrawn: count("Withdrawn"),
    }
  }, [cards])

  return (
    <Page crumbs={[{ label: "History" }]}>
      <PageTitle
        title="History"
      >
        <Select value={agent} onValueChange={setAgent}>
          <SelectTrigger size="sm" className="w-40">
            <BotIcon className="size-3.5 text-muted-foreground" />
            <SelectValue placeholder="All agents" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All agents</SelectItem>
            {agents.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                <span className="inline-flex items-center gap-2">
                  <AgentAvatar id={a.id as AgentId} className="size-5 text-[9px]" />
                  {a.name}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PageTitle>

      <div className="mb-8 flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          value={resolution}
          onValueChange={(v) => setResolution(v || "all")}
          variant="outline"
          size="sm"
          className="max-w-full flex-nowrap overflow-x-auto"
        >
          <ToggleGroupItem value="all">All ({isPending ? "\u00a0" : counts.all})</ToggleGroupItem>
          <ToggleGroupItem value="Done">Done ({isPending ? "\u00a0" : counts.Done})</ToggleGroupItem>
          <ToggleGroupItem value="Resolved">Resolved ({isPending ? "\u00a0" : counts.Resolved})</ToggleGroupItem>
          <ToggleGroupItem value="Dismissed">Dismissed ({isPending ? "\u00a0" : counts.Dismissed})</ToggleGroupItem>
          <ToggleGroupItem value="Acknowledged">Acknowledged ({isPending ? "\u00a0" : counts.Acknowledged})</ToggleGroupItem>
          <ToggleGroupItem value="Withdrawn">Withdrawn ({isPending ? "\u00a0" : counts.Withdrawn})</ToggleGroupItem>
        </ToggleGroup>
      </div>

      {isPending ? (
        <ListRowsSkeleton count={5} />
      ) : grouped.length === 0 ? (
        <Empty className="my-12 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HistoryIcon />
            </EmptyMedia>
            <EmptyTitle>No closed cards match</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-8">
          {grouped.map(([day, list]) => (
            <section key={day}>
              <SectionHeading title={day} count={list.length} />
              <div className="divide-y overflow-hidden rounded-xl border bg-card">
                {list.map((c) => {
                  const needsRetry = c.decision && ["retrying", "failed"].includes(c.decision.delivery)
                  return (
                    <div
                      key={c.id}
                      onMouseEnter={preloadCardDrawer}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("button, a")) return
                        openCard(c.id)
                      }}
                      className="flex cursor-pointer flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-muted/40 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {c.resolution && <ResolutionBadge kind={c.resolution.kind} />}
                          <IntentBadge intent={c.intent} />
                          <AgentChip id={c.source_agent} />
                          <span className="text-xs text-muted-foreground tabular">{clock(c.resolution?.at ?? c.updated_at)}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openCard(c.id)}
                          onMouseEnter={preloadCardDrawer}
                          onFocus={preloadCardDrawer}
                          className="block max-w-full cursor-pointer text-left text-sm font-medium [overflow-wrap:anywhere] underline-offset-4 hover:text-primary hover:underline"
                        >
                          {c.title}
                        </button>
                        {c.resolution && <p className="text-xs text-muted-foreground">{c.resolution.detail}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {c.decision && <DeliveryBadge status={c.decision.delivery} attempts={c.decision.attempts} />}
                        {needsRetry && (
                          <Button size="xs" variant="outline" onClick={() => retryDelivery.mutate({ id: c.id })}>
                            <RotateCwIcon />
                            Retry
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </Page>
  )
}
