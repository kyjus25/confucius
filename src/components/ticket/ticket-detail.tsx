import * as React from "react"
import { Link } from "@tanstack/react-router"
import {
  BellOffIcon,
  CalendarIcon,
  ExternalLinkIcon,
  HistoryIcon,
  HourglassIcon,
  Link2Icon,
  LockIcon,
  Maximize2Icon,
  PaperclipIcon,
  RotateCwIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from "lucide-react"
import { toast } from "@/lib/toast"
import { useAcknowledge, useRetryDelivery, useUnsnooze } from "@/lib/queries"
import type { Ticket } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { dateTime, eventLabel, isStale, parseDeadline, relative } from "@/lib/format"
import { Blocks } from "@/components/blocks/blocks"
import { MarkdownLite } from "@/components/blocks/markdown-lite"
import { ChangeNote } from "@/components/ticket/change-note"
import { AgentAvatar, AgentChip, DeadlineChip, DeliveryBadge, EventChip, KindBadge, ResolutionBadge, Tag } from "@/components/ticket/meta"
import { DismissButton, EarlierRounds, OptionButtons, RespondedPanel, SnoozeMenu, StatusCheckButton } from "@/components/ticket/actions"
import { AttachmentChip, TicketChat } from "@/components/ticket/ticket-chat"
import { LinkIcon } from "@/components/ticket/link-icon"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"

export function TicketDetailContent({
  ticket,
  variant = "page",
  onClose,
}: {
  ticket: Ticket
  variant?: "page" | "drawer"
  onClose?: () => void
}) {
  const acknowledge = useAcknowledge()
  const unsnooze = useUnsnooze()
  const retryDelivery = useRetryDelivery()

  // Opening an FYI records Acknowledged automatically (PRD 5.9, 5.13).
  React.useEffect(() => {
    if (ticket.kind === "fyi" && ticket.status === "open") {
      acknowledge.mutate({ id: ticket.id })
    }
  }, [ticket.id, ticket.kind, ticket.status, acknowledge.mutate])

  const stale = isStale(ticket.kind === "dashboard" ? ticket.updated_at : ticket.created_at)
  const frozen = ticket.status !== "open" && ticket.status !== "snoozed" && ticket.status !== "responded"
  const deliveryPending = ticket.decision && ["retrying", "failed"].includes(ticket.decision.delivery)

  return (
    <div>
<div className={variant === "drawer" ? "grid grid-cols-[minmax(0,1fr)] gap-8" : "grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]"}>
  {/* Main column */}
  <div className="min-w-0 space-y-6">
    {/* Header */}
    <header className="space-y-3">
      <div className={variant === "drawer" ? "flex flex-wrap items-center gap-2 pr-8" : "flex flex-wrap items-center gap-2"}>
        <KindBadge kind={ticket.kind} />
        <AgentChip id={ticket.source_agent} />
        <EventChip ticket={ticket} />
        <DeadlineChip ticket={ticket} />
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular">
          <CalendarIcon className="size-3" />
          opened {relative(ticket.created_at)}
        </span>
      </div>
      <h1 className="text-2xl leading-tight font-semibold tracking-tight sm:text-[1.75rem]">{ticket.title}</h1>
      {(variant === "drawer" || !frozen) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {ticket.status === "open" && ticket.kind !== "dashboard" && ticket.kind !== "fyi" && (
            <>
              <SnoozeMenu ticket={ticket} />
              <DismissButton ticket={ticket} variant="outline" onDone={onClose} />
            </>
          )}
          {ticket.status === "open" && ticket.kind === "dashboard" && (
            <DismissButton ticket={ticket} variant="outline" onDone={onClose} />
          )}
          {!frozen && <StatusCheckButton ticket={ticket} variant="outline" />}
          {variant === "drawer" && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button asChild variant="outline" size="icon" className="ml-auto">
                  <Link
                    to="/tickets/$ticketId"
                    params={{ ticketId: ticket.id }}
                    aria-label="Open full page"
                    onClick={onClose}
                  >
                    <Maximize2Icon />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Open full page</TooltipContent>
            </Tooltip>
          )}
        </div>
      )}
      <p className="text-[0.95rem] leading-relaxed text-muted-foreground">
        <MarkdownLite body={ticket.summary} />
      </p>
      <ChangeNote ticket={ticket} />
    </header>

    {/* Status / resolution banners */}
    {ticket.resolution && (
      <Alert className={deliveryPending ? "border-warning/50 bg-warning/8" : "bg-muted/40"}>
        <LockIcon className="size-4" />
        <AlertTitle className="flex flex-wrap items-center gap-2">
          <ResolutionBadge kind={ticket.resolution.kind} />
          <span>Closed {relative(ticket.resolution.at)}</span>
          {ticket.decision && <DeliveryBadge status={ticket.decision.delivery} attempts={ticket.decision.attempts} className="ml-auto" />}
        </AlertTitle>
        <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <span>{ticket.resolution.detail}</span>
          {deliveryPending && (
            <Button size="xs" variant="outline" onClick={() => retryDelivery.mutate({ id: ticket.id })}>
              <RotateCwIcon />
              Retry
            </Button>
          )}
        </AlertDescription>
      </Alert>
    )}
    
    {ticket.status === "snoozed" && (
      <Alert className="bg-muted/40">
        <BellOffIcon className="size-4" />
        <AlertTitle>Snoozed</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>Returns {ticket.snoozed_until ? relative(ticket.snoozed_until) : "later"}.</span>
          <Button size="xs" variant="outline" onClick={() => unsnooze.mutate({ id: ticket.id })}>
            Bring back now
          </Button>
        </AlertDescription>
      </Alert>
    )}
    
    {stale && ticket.status === "open" && (
      <Alert className="border-warning/40 bg-warning/8 [&>svg]:text-warning">
        <HourglassIcon className="size-4" />
        <AlertTitle>Stale</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>
            {ticket.kind === "dashboard" ? `Updated ${relative(ticket.updated_at)}.` : `Created ${relative(ticket.created_at)}.`}
          </span>
          <StatusCheckButton ticket={ticket} variant="outline" />
        </AlertDescription>
      </Alert>
    )}

    {/* Typed component blocks */}
    {ticket.components.length > 0 && (
      <Card className="py-5 shadow-none">
        <CardContent className="px-4">
          <Blocks
            blocks={ticket.components}
            context={{
              ticketId: ticket.id,
              sourceAgent: ticket.source_agent,
              attachments: ticket.attachments,
              options: ticket.questions.flatMap((q) => q.options),
              disabled: ticket.status !== "open",
              confirmPicks: ticket.questions.length === 1,
              onPickOption: (optionId, value) =>
                window.dispatchEvent(
                new CustomEvent("confucius:answer", { detail: { id: ticket.id, optionId, value, confirmed: ticket.questions.length === 1 } }),
              ),
            }}
          />
        </CardContent>
      </Card>
    )}

    {/* Decision question, recommendation & options */}
    {(ticket.status === "responded" || ticket.status === "done") && <RespondedPanel ticket={ticket} />}

    <EarlierRounds ticket={ticket} />

    {ticket.status === "open" && (ticket.questions.length > 0 || ticket.kind === "decision") && (
      <Card className="gap-3 border-primary/25 bg-primary/[0.02] py-4 shadow-none">
        <CardHeader className="px-4 pb-0">
          <div className="text-xs font-medium text-primary">{ticket.questions.length > 1 ? `Questions · ${ticket.questions.length}` : "Question"}</div>
          {ticket.recommendation && (
            <CardDescription className="flex items-start gap-2 pt-1 text-sm text-muted-foreground">
              <SparklesIcon className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>
                <span className="font-medium text-foreground">{agentName(ticket.source_agent)} recommends: </span>
                {ticket.recommendation}
              </span>
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="space-y-2.5 px-4">
          <Separator className="bg-primary/10" />
          <p className="text-xs font-medium text-muted-foreground">
            {ticket.questions.length > 1 ? "Your answers" : "Your answer"}
          </p>
          <OptionButtons ticket={ticket} layout="list" />
        </CardContent>
      </Card>
    )}

    <Separator />

    {/* Ticket chat (PRD 5.6, 5.10, 5.13) */}
    <section className="space-y-3">
      <h2 className="text-sm font-semibold">Thread</h2>
      <TicketChat ticket={ticket} />
    </section>
  </div>

  {/* Right rail: provenance, links, relates-to, history */}
  <aside className="space-y-4">
    {/* Controls & metadata */}
    <Card className="gap-4 py-4 shadow-none">
      <CardContent className="space-y-4 px-4 text-sm">
        {ticket.waiting_on && (
          <div>
            <p className="text-xs text-muted-foreground">Waiting on this</p>
            <p className="mt-0.5 font-medium">{ticket.waiting_on}</p>
          </div>
        )}


        <div>
          <p className="text-xs text-muted-foreground">Owning agent</p>
          <div className="mt-1 flex items-center gap-2">
            <AgentAvatar id={ticket.source_agent} />
            <div>
              <p className="text-sm leading-tight font-medium">{agentName(ticket.source_agent)}</p>
              <p className="font-mono text-[11px] text-muted-foreground">{ticket.dedupe_key}</p>
            </div>
          </div>
        </div>

        {ticket.decision && (
          <div>
            <p className="text-xs text-muted-foreground">Delivery{ticket.responses.length > 0 ? ` · round ${ticket.responses.length}` : ""}</p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <DeliveryBadge status={ticket.decision.delivery} attempts={ticket.decision.attempts} />
              <span className="font-mono text-[11px] text-muted-foreground">{ticket.decision.id}</span>
            </div>
          </div>
        )}

        {ticket.tags.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs text-muted-foreground">Tags</p>
            <div className="flex flex-wrap gap-1.5">
              {ticket.tags.map((t) => (
                <Link key={t} to="/inbox" search={{ tag: t }}>
                  <Tag>{t}</Tag>
                </Link>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>

    {/* Linked calendar events (own resource, many per ticket/card) */}
    {(ticket.events?.length ?? 0) > 0 && (
      <Card className="gap-3 py-4 shadow-none">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <CalendarIcon className="size-3.5" />
            Events ({ticket.events.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4">
          <ul className="space-y-2.5">
            {ticket.events.map((ev) => {
              const end = parseDeadline(ev.end_at ?? ev.start_at).getTime()
              const past = end < Date.now() && !/^\d{4}-\d{2}-\d{2}$/.test(ev.end_at ?? ev.start_at)
              return (
                <li key={ev.id} className={past ? "opacity-55" : undefined}>
                  <p className="text-sm leading-snug font-medium">{ev.title}</p>
                  <p className="text-xs text-muted-foreground tabular">
                    {eventLabel(ev.start_at, ev.end_at)} · {relative(parseDeadline(ev.start_at).toISOString())}
                  </p>
                </li>
              )
            })}
          </ul>
        </CardContent>
      </Card>
    )}

    {/* Provenance (PRD 5.12) */}
    <Card className="gap-3 py-4 shadow-none">
      <CardHeader className="px-4 pb-0">
        <CardTitle className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <ShieldCheckIcon className="size-3.5" />
          Provenance
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 px-4 text-xs">
        <p className="leading-relaxed text-foreground/90">{ticket.provenance.basis}</p>
        <div className="flex items-center justify-between text-muted-foreground">
          <span>Observed {relative(ticket.provenance.infoAge)}</span>
          {ticket.provenance.confidence && (
            <Badge variant="outline" className="h-5 text-[10px] capitalize">
              {ticket.provenance.confidence} confidence
            </Badge>
          )}
        </div>
      </CardContent>
    </Card>

    {/* Attachments */}
    {ticket.attachments.length > 0 && (
      <Card className="gap-3 py-4 shadow-none">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <PaperclipIcon className="size-3.5" />
            Attachments ({ticket.attachments.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 px-4">
          {ticket.attachments.map((a) => (
            <AttachmentChip key={a.id} a={a} onDownload={() => toast.success(`Downloaded ${a.name}`)} />
          ))}
        </CardContent>
      </Card>
    )}

    {/* Sources & Relates-to (PRD 5.13, 5.16) */}
    {(ticket.links.length > 0 || ticket.relates_to.length > 0) && (
      <Card className="gap-3 py-4 shadow-none">
        <CardContent className="space-y-4 px-4">
          {ticket.links.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground">Sources</p>
              <ul className="space-y-1">
                {ticket.links.map((l) => (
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

          {ticket.relates_to.length > 0 && (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <Link2Icon className="size-3.5" />
                Relates to
              </p>
              <ul className="space-y-1">
                {ticket.relates_to.map((l) => (
                  <li key={l.label}>
                    {l.href.startsWith("/tickets/") ? (
                      <Link
                        to="/tickets/$ticketId"
                        params={{ ticketId: l.href.replace("/tickets/", "") }}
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
        {ticket.history_summary.length > 0 && (
          <ul className="mb-3 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
            {ticket.history_summary.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        )}
        <Accordion type="single" collapsible defaultValue="log">
          <AccordionItem value="log" className="border-none">
            <AccordionTrigger className="py-1.5 text-xs text-muted-foreground hover:no-underline">
              Audit log ({ticket.history.length})
            </AccordionTrigger>
            <AccordionContent className="pt-2 pb-0">
              <ol className="relative space-y-3 pl-4 before:absolute before:top-1 before:bottom-1 before:left-[4px] before:w-px before:bg-border">
                {[...ticket.history].reverse().map((h, i) => (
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
      Schema v{ticket.schema_version} · ID <code className="font-mono">{ticket.id}</code>
    </p>
  </aside>
</div>
    </div>
  )
}
