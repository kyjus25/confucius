import * as React from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { HistoryIcon, RotateCwIcon } from "lucide-react"
import { isClosed, useStore } from "@/lib/store"
import type { AgentId, Card, Resolution } from "@/lib/types"
import { AGENTS } from "@/lib/agents"
import { clock, dayLabel } from "@/lib/format"
import { Page, PageTitle, SectionHeading } from "@/components/page"
import { AgentAvatar, AgentChip, DeliveryBadge, KindBadge, ResolutionBadge } from "@/components/card/meta"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"

export const Route = createFileRoute("/history")({
  component: HistoryPage,
})

function HistoryPage() {
  const { cards, retryDelivery } = useStore()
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
        description="Append-only audit trail of every closed card — Done (you answered), Resolved (agent closed it), Dismissed (with reason), Acknowledged (FYI), and Withdrawn."
      >
        <Select value={agent} onValueChange={setAgent}>
          <SelectTrigger size="sm" className="w-40">
            <SelectValue placeholder="All agents" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All agents</SelectItem>
            {Object.values(AGENTS).map((a) => (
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
          className="flex-wrap"
        >
          <ToggleGroupItem value="all">All ({counts.all})</ToggleGroupItem>
          <ToggleGroupItem value="Done">Done ({counts.Done})</ToggleGroupItem>
          <ToggleGroupItem value="Resolved">Resolved ({counts.Resolved})</ToggleGroupItem>
          <ToggleGroupItem value="Dismissed">Dismissed ({counts.Dismissed})</ToggleGroupItem>
          <ToggleGroupItem value="Acknowledged">Acknowledged ({counts.Acknowledged})</ToggleGroupItem>
          <ToggleGroupItem value="Withdrawn">Withdrawn ({counts.Withdrawn})</ToggleGroupItem>
        </ToggleGroup>
      </div>

      {grouped.length === 0 ? (
        <Empty className="my-12 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HistoryIcon />
            </EmptyMedia>
            <EmptyTitle>No closed cards match</EmptyTitle>
            <EmptyDescription>Try switching the filter back to All.</EmptyDescription>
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
                    <div key={c.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {c.resolution && <ResolutionBadge kind={c.resolution.kind} />}
                          <KindBadge kind={c.kind} />
                          <AgentChip id={c.source_agent} />
                          <span className="text-xs text-muted-foreground tabular">{clock(c.resolution?.at ?? c.updated_at)}</span>
                        </div>
                        <Link
                          to="/cards/$cardId"
                          params={{ cardId: c.id }}
                          className="block text-sm font-medium hover:underline underline-offset-4"
                        >
                          {c.title}
                        </Link>
                        {c.resolution && <p className="text-xs text-muted-foreground">{c.resolution.detail}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {c.decision && <DeliveryBadge status={c.decision.delivery} attempts={c.decision.attempts} />}
                        {needsRetry && (
                          <Button size="xs" variant="outline" onClick={() => retryDelivery(c.id)}>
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
