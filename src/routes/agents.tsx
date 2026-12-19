import * as React from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { KeyRoundIcon, RadioIcon, RefreshCwIcon, RotateCwIcon, SendIcon, ShieldIcon } from "lucide-react"
import { useAgents, useTickets, useRetryDelivery, useSimulatePush, useSimulateUpdateInPlace } from "@/lib/queries"
import { agentName } from "@/lib/agents"
import { relative } from "@/lib/format"
import { SCHEMA_VERSION } from "@/lib/types"
import { Page, PageTitle, SectionHeading } from "@/components/page"
import { AgentAvatar, DeliveryBadge } from "@/components/ticket/meta"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { DashboardCardSkeleton } from "@/components/skeletons"
import { Skeleton } from "@/components/ui/skeleton"

export const Route = createFileRoute("/agents")({
  component: AgentsPage,
})

function AgentsPage() {
  const { data: tickets = [], isPending: ticketsPending } = useTickets()
  const { data: agents = [], isPending: agentsPending } = useAgents()
  const retryDelivery = useRetryDelivery()
  const simulatePush = useSimulatePush()
  const simulateUpdateInPlace = useSimulateUpdateInPlace()

  const decisions = React.useMemo(
    () =>
      tickets
        .filter((c) => c.decision)
        .sort((a, b) => +new Date(b.decision!.at) - +new Date(a.decision!.at)),
    [tickets],
  )

  const pushSampleTicket = () => {
    const now = new Date().toISOString()
    simulatePush.mutate({
      id: crypto.randomUUID(),
      schema_version: SCHEMA_VERSION,
      created_at: now,
      updated_at: now,
      source_agent: "sage",
      kind: "decision",
      title: "Ship Confucius v0 to the home server tonight?",
      summary: "The SQLite schema and HTTP push endpoint pass locally. Ready to deploy the container behind the VPN.",
      recommendation: "Deploy tonight. It's single-container and touches nothing else on the home server.",
      waiting_on: "Sage deploy script",
      urgency: "today",
      tags: ["confucius", "infra"],
      status: "open",
      dedupe_key: "confucius-v0-deploy",
      links: [{ label: "PR #1 · initial server", href: "#", kind: "pr" }],
      relates_to: [],
      components: [
        {
          type: "key_value",
          items: [
            { key: "Host", value: "home-01 (private network)" },
            { key: "URL", value: "confucius.example.com" },
            { key: "Storage", value: "SQLite WAL · /data/confucius.db" },
          ],
        },
      ],
      questions: [
        {
          id: "q1",
          prompt: "Ship Confucius v0 to the home server tonight?",
          options: [
            { id: "ship", label: "Deploy now", recommended: true },
            { id: "wait", label: "Wait for weekend" },
          ],
        },
      ],
      responses: [],
      provenance: { basis: "Local test run on laptop", infoAge: now, confidence: "high" },
      history: [{ at: now, who: "sage", kind: "created", note: "Pushed via simulated agent call" }],
      history_summary: ["Simulated push from Agents & delivery"],
      chat: [],
      attachments: [],
    })
  }

  return (
    <Page crumbs={[{ label: "Agents & delivery" }]}>
      <PageTitle
        title="Agents & delivery"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              simulateUpdateInPlace.mutate({ dedupeKey: "df6b56e5-fd0f-487c-bcce-632400ce4c17", changeNote: "Wren commented on #412: agrees with Orin", patch: {
                summary:
                  "The rerun Priya asked for finished. 45 of 46 CI tests pass; `auth/refresh-token` fails the same way it did Tuesday. Wren just chimed in and agrees with Orin.",
              } })
            }
          >
            <RefreshCwIcon />
            Simulate update
          </Button>
          <Button size="sm" onClick={pushSampleTicket}>
            <SendIcon />
            Simulate push
          </Button>
        </div>
      </PageTitle>

      {/* Delivery queue */}
      <section className="mb-10">
        <SectionHeading
          title="Wake ping & decision delivery"
          count={ticketsPending ? undefined : decisions.length}
        />
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="h-9 text-xs">Ticket</TableHead>
                <TableHead className="hidden h-9 text-xs sm:table-cell">Agent</TableHead>
                <TableHead className="h-9 text-xs">Decision</TableHead>
                <TableHead className="hidden h-9 text-xs xl:table-cell">Idempotency key</TableHead>
                <TableHead className="h-9 text-xs">Delivery</TableHead>
                <TableHead className="hidden h-9 text-right text-xs sm:table-cell">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ticketsPending &&
                [0, 1, 2].map((i) => (
                  <TableRow key={i} aria-hidden>
                    <TableCell>
                      <div className="space-y-1.5">
                        <Skeleton className="h-4 w-48 max-w-full" />
                        <Skeleton className="h-3.5 w-16" />
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <Skeleton className="h-4 w-20" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-24" />
                    </TableCell>
                    <TableCell className="hidden xl:table-cell">
                      <Skeleton className="h-4 w-40" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-5 w-20 rounded-full" />
                    </TableCell>
                    <TableCell className="hidden sm:table-cell" />
                  </TableRow>
                ))}
              {decisions.map((c) => {
                const d = c.decision!
                const needsRetry = d.delivery === "retrying" || d.delivery === "failed"
                return (
                  <TableRow key={d.id}>
                    <TableCell className="max-w-[7.5rem] sm:max-w-xs">
                      <Link to="/tickets/$ticketId" params={{ ticketId: c.id }} className="block truncate font-medium hover:underline underline-offset-4">
                        {c.title}
                      </Link>
                      <span className="text-xs text-muted-foreground">{relative(d.at)}</span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <span className="inline-flex items-center gap-1.5 text-xs">
                        <AgentAvatar id={c.source_agent} className="size-5 text-[9px]" />
                        {agentName(c.source_agent)}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-[5.5rem] text-xs sm:max-w-none">
                      <span className="block truncate font-medium sm:inline">{d.optionLabel ?? "Dismissed"}</span>
                      {d.note && <span className="block max-w-44 truncate text-muted-foreground">“{d.note}”</span>}
                    </TableCell>
                    <TableCell className="hidden font-mono text-[11px] text-muted-foreground xl:table-cell">
                      {c.id}:{d.id}
                    </TableCell>
                    <TableCell>
                      <DeliveryBadge status={d.delivery} attempts={d.attempts} className="flex-wrap" />
                      {needsRetry && (
                        <Button size="xs" variant="outline" className="mt-1.5 flex sm:hidden" onClick={() => retryDelivery.mutate({ id: c.id })}>
                          <RotateCwIcon />
                          Retry
                        </Button>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-right sm:table-cell">
                      {needsRetry ? (
                        <Button size="xs" variant="outline" onClick={() => retryDelivery.mutate({ id: c.id })}>
                          <RotateCwIcon />
                          Retry
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">-</span>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      </section>

      {/* Agents roster */}
      <section>
        <SectionHeading
          title="Registered agents"
          count={agentsPending ? undefined : agents.length}
        />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 lg:grid-cols-3">
          {agentsPending && (
            <>
              <DashboardCardSkeleton lines={2} />
              <DashboardCardSkeleton lines={2} />
              <DashboardCardSkeleton lines={2} />
            </>
          )}
          {agents.map((a) => {
            const openCount = tickets.filter((c) => c.source_agent === a.id && c.status === "open" && c.kind !== "dashboard").length
            const dashCount = tickets.filter((c) => c.source_agent === a.id && c.kind === "dashboard" && c.status === "open").length
            return (
              <Card key={a.id} className="gap-4 py-4 shadow-none">
                <CardHeader className="px-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <AgentAvatar id={a.id} className="size-8 text-xs" />
                      <div>
                        <CardTitle className="text-sm">{a.name}</CardTitle>
                        <p className="font-mono text-[11px] text-muted-foreground">{a.id}</p>
                      </div>
                    </div>
                    <Badge variant="outline" className="gap-1.5 text-[11px] font-normal">
                      <span className={a.online ? "size-1.5 rounded-full bg-success" : "size-1.5 rounded-full bg-muted-foreground/40"} />
                      {a.online ? "Online" : `Seen ${relative(a.lastSeen)}`}
                    </Badge>
                  </div>
                  <CardDescription className="pt-1 text-xs">{a.description}</CardDescription>
                </CardHeader>
                <CardContent className="mt-auto space-y-2.5 px-4 text-xs">
                  <div className="flex items-center justify-between rounded-md bg-muted/50 px-2.5 py-1.5 font-mono text-[11px]">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <KeyRoundIcon className="size-3" />
                      {a.keyPrefix}••••
                    </span>
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <ShieldIcon className="size-3" />
                      {a.owner ? `via ${agentName(a.owner)}` : "scoped"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>
                      <strong className="font-medium text-foreground tabular">{openCount}</strong> open ·{" "}
                      <strong className="font-medium text-foreground tabular">{dashCount}</strong> dashboard
                    </span>
                    {openCount > 0 && (
                      <Link to="/inbox" search={{ agent: a.id }} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                        <RadioIcon className="size-3" />
                        View tickets
                      </Link>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      </section>
    </Page>
  )
}
