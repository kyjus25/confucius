import * as React from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { KeyRoundIcon, RadioIcon, RefreshCwIcon, RotateCwIcon, SendIcon, ShieldIcon } from "lucide-react"
import { useStore } from "@/lib/store"
import { AGENTS, agentName } from "@/lib/agents"
import { relative } from "@/lib/format"
import { SCHEMA_VERSION } from "@/lib/types"
import { Page, PageTitle, SectionHeading } from "@/components/page"
import { AgentAvatar, DeliveryBadge } from "@/components/card/meta"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export const Route = createFileRoute("/agents")({
  component: AgentsPage,
})

function AgentsPage() {
  const { cards, retryDelivery, simulatePush, simulateUpdateInPlace } = useStore()

  const decisions = React.useMemo(
    () =>
      cards
        .filter((c) => c.decision)
        .sort((a, b) => +new Date(b.decision!.at) - +new Date(a.decision!.at)),
    [cards],
  )

  const pushSampleCard = () => {
    const now = new Date().toISOString()
    simulatePush({
      id: `c-sim-${Math.random().toString(36).slice(2, 6)}`,
      schema_version: SCHEMA_VERSION,
      created_at: now,
      updated_at: now,
      source_agent: "dex",
      kind: "decision",
      title: "Ship Confucius v0 to the Pi tonight?",
      summary: "The SQLite schema and HTTP push endpoint pass locally. Ready to deploy the container behind Tailscale.",
      recommendation: "Deploy tonight. It's single-container and touches nothing else on the Pi.",
      waiting_on: "Muse deploy script",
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
            { key: "Host", value: "pi-01 (tailnet)" },
            { key: "URL", value: "confucius.justinwhite.dev" },
            { key: "Storage", value: "SQLite WAL · /data/confucius.db" },
          ],
        },
      ],
      options: [
        { id: "ship", label: "Deploy now", recommended: true },
        { id: "wait", label: "Wait for weekend" },
      ],
      provenance: { basis: "Local test run on macbook", infoAge: now, confidence: "high" },
      history: [{ at: now, who: "dex", kind: "created", note: "Pushed via simulated agent call" }],
      history_summary: ["Simulated push from Agents & delivery"],
      chat: [],
      attachments: [],
    })
  }

  return (
    <Page crumbs={[{ label: "Agents & delivery" }]}>
      <PageTitle
        title="Agents & delivery"
        description="Agents push cards with scoped API keys. Decisions, replies, and dismissals wake the owning agent with at-least-once delivery."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              simulateUpdateInPlace("c-pr75", "Ember commented on #412 — agrees with Cosmo", {
                summary:
                  "The rerun Shawn asked for finished. 45 of 46 Cherry tests pass; `auth/refresh-token` fails the same way it did Tuesday. Ember just chimed in and agrees with Cosmo.",
              })
            }
          >
            <RefreshCwIcon />
            Simulate update-in-place
          </Button>
          <Button size="sm" onClick={pushSampleCard}>
            <SendIcon />
            Simulate agent push
          </Button>
        </div>
      </PageTitle>

      {/* Delivery queue */}
      <section className="mb-10">
        <SectionHeading
          title="Wake ping & decision delivery"
          count={decisions.length}
          description="Decided-but-undelivered is an explicit state — idempotency key is card ID + decision ID."
        />
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="h-9 text-xs">Card</TableHead>
                <TableHead className="h-9 text-xs">Agent</TableHead>
                <TableHead className="h-9 text-xs">Decision</TableHead>
                <TableHead className="hidden h-9 text-xs xl:table-cell">Idempotency key</TableHead>
                <TableHead className="h-9 text-xs">Delivery</TableHead>
                <TableHead className="h-9 text-right text-xs">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {decisions.map((c) => {
                const d = c.decision!
                const needsRetry = d.delivery === "retrying" || d.delivery === "failed"
                return (
                  <TableRow key={d.id}>
                    <TableCell className="max-w-[14rem] sm:max-w-xs">
                      <Link to="/cards/$cardId" params={{ cardId: c.id }} className="block truncate font-medium hover:underline underline-offset-4">
                        {c.title}
                      </Link>
                      <span className="text-xs text-muted-foreground">{relative(d.at)}</span>
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5 text-xs">
                        <AgentAvatar id={c.source_agent} className="size-5 text-[9px]" />
                        {agentName(c.source_agent)}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs">
                      <span className="font-medium">{d.optionLabel ?? "Dismissed"}</span>
                      {d.note && <span className="block max-w-44 truncate text-muted-foreground">“{d.note}”</span>}
                    </TableCell>
                    <TableCell className="hidden font-mono text-[11px] text-muted-foreground xl:table-cell">
                      {c.id}:{d.id}
                    </TableCell>
                    <TableCell>
                      <DeliveryBadge status={d.delivery} attempts={d.attempts} />
                    </TableCell>
                    <TableCell className="text-right">
                      {needsRetry ? (
                        <Button size="xs" variant="outline" onClick={() => retryDelivery(c.id)}>
                          <RotateCwIcon />
                          Retry
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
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
          count={Object.values(AGENTS).length}
          description="Per-agent API keys (hashed at rest). Cross-agent updates land as suggestions in the card thread — only the owning agent mutates."
        />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Object.values(AGENTS).map((a) => {
            const openCount = cards.filter((c) => c.source_agent === a.id && c.status === "open" && c.kind !== "dashboard").length
            const dashCount = cards.filter((c) => c.source_agent === a.id && c.kind === "dashboard" && c.status === "open").length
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
                        View cards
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
