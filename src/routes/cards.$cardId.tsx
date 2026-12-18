import * as React from "react"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import {
  ArrowLeftIcon,
  BellOffIcon,
  ExternalLinkIcon,
  HistoryIcon,
  HourglassIcon,
  Link2Icon,
  LockIcon,
  PaperclipIcon,
  RefreshCwIcon,
  RotateCwIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from "lucide-react"
import { toast } from "sonner"
import { useStore } from "@/lib/store"
import type { Urgency } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { dateTime, isStale, relative } from "@/lib/format"
import { Page } from "@/components/page"
import { Blocks, MarkdownLite } from "@/components/blocks/blocks"
import { ChangeNote } from "@/components/card/card-row"
import { AgentAvatar, AgentChip, DeliveryBadge, KindBadge, ResolutionBadge, Tag, UrgencyBadge } from "@/components/card/meta"
import { DismissButton, OptionButtons, SnoozeMenu, StatusCheckButton } from "@/components/card/actions"
import { AttachmentChip, CardChat } from "@/components/card/card-chat"
import { LinkIcon } from "@/components/card/link-icon"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"

export const Route = createFileRoute("/cards/$cardId")({
  component: CardDetailPage,
})

function CardDetailPage() {
  const { cardId } = Route.useParams()
  const navigate = useNavigate()
  const { get, acknowledge, setUrgency, unsnooze, retryDelivery } = useStore()
  const card = get(cardId)

  // Opening an FYI records Acknowledged automatically (PRD 5.9, 5.13).
  React.useEffect(() => {
    if (card && card.kind === "fyi" && card.status === "open") {
      acknowledge(card.id)
    }
  }, [card?.id, card?.kind, card?.status, acknowledge])

  if (!card) {
    return (
      <Page crumbs={[{ label: "Inbox", to: "/inbox" }, { label: "Not found" }]}>
        <Empty className="my-12 border">
          <EmptyHeader>
            <EmptyTitle>Card not found</EmptyTitle>
            <EmptyDescription>This card ID doesn't exist in the current workspace.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild variant="outline" size="sm">
              <Link to="/inbox">
                <ArrowLeftIcon />
                Back to inbox
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
      </Page>
    )
  }

  const stale = isStale(card.kind === "dashboard" ? card.updated_at : card.created_at)
  const frozen = card.status !== "open" && card.status !== "snoozed"
  const deliveryPending = card.decision && ["retrying", "failed"].includes(card.decision.delivery)

  const backTo = card.kind === "dashboard" ? { label: "Home", to: "/" } : frozen ? { label: "History", to: "/history" } : { label: "Inbox", to: "/inbox" }

  return (
    <Page
      crumbs={[backTo, { label: card.title }]}
      actions={
        <div className="flex items-center gap-1.5">
          {card.status === "open" && card.kind !== "dashboard" && card.kind !== "fyi" && (
            <>
              <SnoozeMenu card={card} />
              <DismissButton card={card} variant="outline" onDone={() => navigate({ to: "/inbox" })} />
            </>
          )}
          {card.status === "open" && card.kind === "dashboard" && (
            <DismissButton card={card} variant="outline" onDone={() => navigate({ to: "/" })} />
          )}
          {!frozen && <StatusCheckButton card={card} variant="outline" />}
        </div>
      }
    >
      {/* Status / resolution banners */}
      {card.resolution && (
        <Alert className={deliveryPending ? "mb-6 border-warning/50 bg-warning/8" : "mb-6 bg-muted/40"}>
          <LockIcon className="size-4" />
          <AlertTitle className="flex flex-wrap items-center gap-2">
            <ResolutionBadge kind={card.resolution.kind} />
            <span>Closed {relative(card.resolution.at)}</span>
            {card.decision && <DeliveryBadge status={card.decision.delivery} attempts={card.decision.attempts} className="ml-auto" />}
          </AlertTitle>
          <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-3">
            <span>
              {card.resolution.detail} Closed cards are frozen — materially new info arrives as a new linked card.
            </span>
            {deliveryPending && (
              <Button size="xs" variant="outline" onClick={() => retryDelivery(card.id)}>
                <RotateCwIcon />
                Retry wake ping
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {card.status === "snoozed" && (
        <Alert className="mb-6 bg-muted/40">
          <BellOffIcon className="size-4" />
          <AlertTitle>Snoozed</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>Returns automatically {card.snoozed_until ? relative(card.snoozed_until) : "later"}.</span>
            <Button size="xs" variant="outline" onClick={() => unsnooze(card.id)}>
              Bring back now
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {stale && card.status === "open" && (
        <Alert className="mb-6 border-warning/40 bg-warning/8 [&>svg]:text-warning">
          <HourglassIcon className="size-4" />
          <AlertTitle>This card is over a week old</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {card.kind === "dashboard"
                ? `Last updated ${relative(card.updated_at)}. Ask ${agentName(card.source_agent)} to recalculate if you still want this metric.`
                : `Created ${relative(card.created_at)}. It may have resolved without ${agentName(card.source_agent)} knowing.`}
            </span>
            <StatusCheckButton card={card} variant="outline" />
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* Main column */}
        <div className="min-w-0 space-y-6">
          {/* Header */}
          <header className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <KindBadge kind={card.kind} />
              {card.kind !== "dashboard" && card.kind !== "fyi" && <UrgencyBadge urgency={card.urgency} />}
              <AgentChip id={card.source_agent} />
              <span className="text-xs text-muted-foreground tabular">· opened {relative(card.created_at)}</span>
            </div>
            <h1 className="text-2xl leading-tight font-semibold tracking-tight sm:text-[1.75rem]">{card.title}</h1>
            <p className="text-[0.95rem] leading-relaxed text-muted-foreground">
              <MarkdownLite body={card.summary} />
            </p>
            <ChangeNote card={card} />
          </header>

          {/* Typed component blocks */}
          {card.components.length > 0 && (
            <Card className="py-5 shadow-none">
              <CardContent className="px-5">
                <Blocks blocks={card.components} />
              </CardContent>
            </Card>
          )}

          {/* Decision question, recommendation & options */}
          {card.status === "open" && card.options.length > 0 && (
            <Card className="border-primary/25 bg-primary/[0.02] py-5 shadow-none">
              <CardHeader className="px-5 pb-2">
                <div className="text-xs font-medium text-primary">Question</div>
                <CardTitle className="text-base">{card.question ?? card.title}</CardTitle>
                {card.recommendation && (
                  <CardDescription className="flex items-start gap-2 pt-1 text-sm text-muted-foreground">
                    <SparklesIcon className="mt-0.5 size-4 shrink-0 text-primary" />
                    <span>
                      <span className="font-medium text-foreground">{agentName(card.source_agent)} recommends: </span>
                      {card.recommendation}
                    </span>
                  </CardDescription>
                )}
              </CardHeader>
              <CardContent className="space-y-2.5 px-5">
                <Separator className="bg-primary/10" />
                <p className="pt-1 text-xs font-medium text-muted-foreground">
                  Your answer · wakes {agentName(card.source_agent)} immediately
                </p>
                <OptionButtons card={card} layout="list" />
              </CardContent>
            </Card>
          )}

          <Separator />

          {/* Card chat (PRD 5.6, 5.10, 5.13) */}
          <section className="space-y-3">
            <div>
              <h2 className="text-sm font-semibold">Card thread with {agentName(card.source_agent)}</h2>
              <p className="text-xs text-muted-foreground">
                Ask follow-up questions or tell {agentName(card.source_agent)} what to post back to the source thread. If new info turns up, the card updates in place.
              </p>
            </div>
            <CardChat card={card} />
          </section>
        </div>

        {/* Right rail: provenance, links, relates-to, history */}
        <aside className="space-y-4">
          {/* Controls & metadata */}
          <Card className="gap-4 py-4 shadow-none">
            <CardContent className="space-y-4 px-4 text-sm">
              {card.waiting_on && (
                <div>
                  <p className="text-xs text-muted-foreground">Waiting on this</p>
                  <p className="mt-0.5 font-medium">{card.waiting_on}</p>
                </div>
              )}

              {!frozen && card.kind !== "dashboard" && card.kind !== "fyi" && (
                <div className="space-y-1.5">
                  <p className="text-xs text-muted-foreground">Urgency</p>
                  <Select value={card.urgency} onValueChange={(v) => setUrgency(card.id, v as Urgency)}>
                    <SelectTrigger size="sm" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="now">Now (pushes to phone)</SelectItem>
                      <SelectItem value="today">Today</SelectItem>
                      <SelectItem value="whenever">Whenever</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div>
                <p className="text-xs text-muted-foreground">Owning agent</p>
                <div className="mt-1 flex items-center gap-2">
                  <AgentAvatar id={card.source_agent} />
                  <div>
                    <p className="text-sm leading-tight font-medium">{agentName(card.source_agent)}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">{card.dedupe_key}</p>
                  </div>
                </div>
              </div>

              {card.decision && (
                <div>
                  <p className="text-xs text-muted-foreground">Decision delivery</p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <DeliveryBadge status={card.decision.delivery} attempts={card.decision.attempts} />
                    <span className="font-mono text-[11px] text-muted-foreground">{card.decision.id}</span>
                  </div>
                </div>
              )}

              {card.tags.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs text-muted-foreground">Tags</p>
                  <div className="flex flex-wrap gap-1.5">
                    {card.tags.map((t) => (
                      <Link key={t} to="/inbox" search={{ tag: t }}>
                        <Tag>{t}</Tag>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Provenance (PRD 5.12) */}
          <Card className="gap-3 py-4 shadow-none">
            <CardHeader className="px-4 pb-0">
              <CardTitle className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <ShieldCheckIcon className="size-3.5" />
                Provenance
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 px-4 text-xs">
              <p className="leading-relaxed text-foreground/90">{card.provenance.basis}</p>
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Source info observed {relative(card.provenance.infoAge)}</span>
                {card.provenance.confidence && (
                  <Badge variant="outline" className="h-5 text-[10px] capitalize">
                    {card.provenance.confidence} confidence
                  </Badge>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Attachments */}
          {card.attachments.length > 0 && (
            <Card className="gap-3 py-4 shadow-none">
              <CardHeader className="px-4 pb-0">
                <CardTitle className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <PaperclipIcon className="size-3.5" />
                  Attachments ({card.attachments.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 px-4">
                {card.attachments.map((a) => (
                  <AttachmentChip key={a.id} a={a} onDownload={() => toast.success(`Downloaded ${a.name}`)} />
                ))}
              </CardContent>
            </Card>
          )}

          {/* Sources & Relates-to (PRD 5.13, 5.16) */}
          {(card.links.length > 0 || card.relates_to.length > 0) && (
            <Card className="gap-3 py-4 shadow-none">
              <CardContent className="space-y-4 px-4">
                {card.links.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-muted-foreground">Sources</p>
                    <ul className="space-y-1">
                      {card.links.map((l) => (
                        <li key={l.label}>
                          <a href={l.href} className="group flex items-center gap-2 rounded-md px-2 py-1.5 -mx-2 text-xs hover:bg-muted">
                            <LinkIcon kind={l.kind} className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className="flex-1 truncate font-medium">{l.label}</span>
                            <ExternalLinkIcon className="size-3 text-muted-foreground opacity-0 group-hover:opacity-100" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {card.relates_to.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      <Link2Icon className="size-3.5" />
                      Relates to
                    </p>
                    <ul className="space-y-1">
                      {card.relates_to.map((l) => (
                        <li key={l.label}>
                          {l.href.startsWith("/cards/") ? (
                            <Link
                              to="/cards/$cardId"
                              params={{ cardId: l.href.replace("/cards/", "") }}
                              className="flex items-center gap-2 rounded-md px-2 py-1.5 -mx-2 text-xs hover:bg-muted"
                            >
                              <LinkIcon kind={l.kind} className="size-3.5 shrink-0 text-primary" />
                              <span className="flex-1 truncate font-medium">{l.label}</span>
                            </Link>
                          ) : (
                            <a href={l.href} className="flex items-center gap-2 rounded-md px-2 py-1.5 -mx-2 text-xs hover:bg-muted">
                              <LinkIcon kind={l.kind} className="size-3.5 shrink-0 text-muted-foreground" />
                              <span className="flex-1 truncate font-medium">{l.label}</span>
                            </a>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Edit summary + append-only history (PRD 5.1, 5.16) */}
          <Card className="gap-2 py-4 shadow-none">
            <CardHeader className="px-4 pb-0">
              <CardTitle className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <HistoryIcon className="size-3.5" />
                History
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4">
              {card.history_summary.length > 0 && (
                <ul className="mb-3 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                  {card.history_summary.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              )}
              <Accordion type="single" collapsible defaultValue="log">
                <AccordionItem value="log" className="border-none">
                  <AccordionTrigger className="py-1.5 text-xs text-muted-foreground hover:no-underline">
                    Audit log ({card.history.length})
                  </AccordionTrigger>
                  <AccordionContent className="pt-2 pb-0">
                    <ol className="relative space-y-3 pl-4 before:absolute before:top-1 before:bottom-1 before:left-[4px] before:w-px before:bg-border">
                      {[...card.history].reverse().map((h, i) => (
                        <li key={i} className="relative text-xs">
                          <span className="absolute top-1 -left-4 size-[9px] rounded-full border-2 border-card bg-muted-foreground/40" />
                          <p className="font-medium text-foreground/90">{h.note}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {agentName(h.who)} · <span className="tabular">{dateTime(h.at)}</span>
                          </p>
                        </li>
                      ))}
                    </ol>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </CardContent>
          </Card>

          <p className="px-1 text-[11px] text-muted-foreground">
            Schema v{card.schema_version} · ID <code className="font-mono">{card.id}</code>
          </p>
        </aside>
      </div>
    </Page>
  )
}
