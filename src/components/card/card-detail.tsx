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
import type { Card } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { dateTime, eventLabel, isStale, parseDeadline, relative } from "@/lib/format"
import { Blocks } from "@/components/blocks/blocks"
import { MarkdownLite } from "@/components/blocks/markdown-lite"
import { ChangeNote } from "@/components/card/change-note"
import { AgentAvatar, AgentChip, DeadlineChip, DeliveryBadge, EventChip, IntentBadge, ResolutionBadge, Tag } from "@/components/card/meta"
import { DismissButton, EarlierRounds, OptionButtons, RespondedPanel, SnoozeMenu, StatusCheckButton } from "@/components/card/actions"
import { AttachmentChip, CardChat } from "@/components/card/card-chat"
import { LinkIcon } from "@/components/card/link-icon"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card as UiCard, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"

export function CardDetailContent({
  card,
  variant = "page",
  onClose,
}: {
  card: Card
  variant?: "page" | "drawer"
  onClose?: () => void
}) {
  const acknowledge = useAcknowledge()
  const unsnooze = useUnsnooze()
  const retryDelivery = useRetryDelivery()

  // Opening an FYI records Acknowledged automatically (PRD 5.9, 5.13).
  React.useEffect(() => {
    if (card.intent === "know" && card.status === "open") {
      acknowledge.mutate({ id: card.id })
    }
  }, [card.id, card.intent, card.status, acknowledge.mutate])

  const stale = isStale(card.intent === "track" ? card.updated_at : card.created_at)
  const frozen = card.status !== "open" && card.status !== "snoozed" && card.status !== "responded"
  const deliveryPending = card.decision && ["retrying", "failed"].includes(card.decision.delivery)

  return (
    <div>
<div className={variant === "drawer" ? "grid grid-cols-[minmax(0,1fr)] gap-8" : "grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]"}>
  {/* Main column */}
  <div className="min-w-0 space-y-6">
    {/* Header */}
    <header className="space-y-3">
      <div className={variant === "drawer" ? "flex flex-wrap items-center gap-2 pr-8" : "flex flex-wrap items-center gap-2"}>
        <IntentBadge intent={card.intent} />
        <AgentChip id={card.source_agent} />
        <EventChip card={card} />
        <DeadlineChip card={card} />
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular">
          <CalendarIcon className="size-3" />
          opened {relative(card.created_at)}
        </span>
      </div>
      <h1 className="text-2xl leading-tight font-semibold tracking-tight sm:text-[1.75rem]">{card.title}</h1>
      {(variant === "drawer" || !frozen) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {card.status === "open" && card.intent !== "track" && card.intent !== "note" && card.intent !== "know" && (
            <>
              <SnoozeMenu card={card} />
              <DismissButton card={card} variant="outline" onDone={onClose} />
            </>
          )}
          {card.status === "open" && (card.intent === "track" || card.intent === "note") && (
            <DismissButton card={card} variant="outline" onDone={onClose} />
          )}
          {!frozen && <StatusCheckButton card={card} variant="outline" />}
          {variant === "drawer" && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button asChild variant="outline" size="icon" className="ml-auto">
                  <Link
                    to="/cards/$cardId"
                    params={{ cardId: card.id }}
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
        <MarkdownLite body={card.summary} />
      </p>
      <ChangeNote card={card} />
    </header>

    {/* Status / resolution banners */}
    {card.resolution && (
      <Alert className={deliveryPending ? "border-warning/50 bg-warning/8" : "bg-muted/40"}>
        <LockIcon className="size-4" />
        <AlertTitle className="flex flex-wrap items-center gap-2">
          <ResolutionBadge kind={card.resolution.kind} />
          <span>Closed {relative(card.resolution.at)}</span>
          {card.decision && <DeliveryBadge status={card.decision.delivery} attempts={card.decision.attempts} className="ml-auto" />}
        </AlertTitle>
        <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <span>{card.resolution.detail}</span>
          {deliveryPending && (
            <Button size="xs" variant="outline" onClick={() => retryDelivery.mutate({ id: card.id })}>
              <RotateCwIcon />
              Retry
            </Button>
          )}
        </AlertDescription>
      </Alert>
    )}
    
    {card.status === "snoozed" && (
      <Alert className="bg-muted/40">
        <BellOffIcon className="size-4" />
        <AlertTitle>Snoozed</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>Returns {card.snoozed_until ? relative(card.snoozed_until) : "later"}.</span>
          <Button size="xs" variant="outline" onClick={() => unsnooze.mutate({ id: card.id })}>
            Bring back now
          </Button>
        </AlertDescription>
      </Alert>
    )}
    
    {stale && card.status === "open" && (
      <Alert className="border-warning/40 bg-warning/8 [&>svg]:text-warning">
        <HourglassIcon className="size-4" />
        <AlertTitle>Stale</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>
            {card.intent === "track" ? `Updated ${relative(card.updated_at)}.` : `Created ${relative(card.created_at)}.`}
          </span>
          <StatusCheckButton card={card} variant="outline" />
        </AlertDescription>
      </Alert>
    )}

    {/* Typed component blocks */}
    {card.components.length > 0 && (
      <UiCard className="py-5 shadow-none">
        <CardContent className="px-4">
          <Blocks
            blocks={card.components}
            context={{
              cardId: card.id,
              sourceAgent: card.source_agent,
              attachments: card.attachments,
              options: card.questions.flatMap((q) => q.options),
              disabled: card.status !== "open",
              confirmPicks: card.questions.length === 1,
              onPickOption: (optionId, value) =>
                window.dispatchEvent(
                new CustomEvent("confucius:answer", { detail: { id: card.id, optionId, value, confirmed: card.questions.length === 1 } }),
              ),
            }}
          />
        </CardContent>
      </UiCard>
    )}

    {/* Decision question, recommendation & options */}
    {(card.status === "responded" || card.status === "done") && <RespondedPanel card={card} />}

    <EarlierRounds card={card} />

    {card.status === "open" && (card.questions.length > 0 || card.intent === "decide") && (
      <UiCard className="gap-3 border-primary/25 bg-primary/[0.02] py-4 shadow-none">
        <CardHeader className="px-4 pb-0">
          <div className="text-xs font-medium text-primary">{card.questions.length > 1 ? `Questions · ${card.questions.length}` : "Question"}</div>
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
        <CardContent className="space-y-2.5 px-4">
          <Separator className="bg-primary/10" />
          <p className="text-xs font-medium text-muted-foreground">
            {card.questions.length > 1 ? "Your answers" : "Your answer"}
          </p>
          <OptionButtons card={card} layout="list" />
        </CardContent>
      </UiCard>
    )}

    <Separator />

    {/* Card chat (PRD 5.6, 5.10, 5.13) */}
    <section className="space-y-3">
      <h2 className="text-sm font-semibold">Thread</h2>
      <CardChat card={card} />
    </section>
  </div>

  {/* Right rail: provenance, links, relates-to, history */}
  <aside className="space-y-4">
    {/* Controls & metadata */}
    <UiCard className="gap-4 py-4 shadow-none">
      <CardContent className="space-y-4 px-4 text-sm">
        {card.waiting_on && (
          <div>
            <p className="text-xs text-muted-foreground">Waiting on this</p>
            <p className="mt-0.5 font-medium">{card.waiting_on}</p>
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
            <p className="text-xs text-muted-foreground">Delivery{card.responses.length > 0 ? ` · round ${card.responses.length}` : ""}</p>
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
    </UiCard>

    {/* Linked calendar events (own resource, many per card) */}
    {(card.events?.length ?? 0) > 0 && (
      <UiCard className="gap-3 py-4 shadow-none">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <CalendarIcon className="size-3.5" />
            Events ({card.events.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4">
          <ul className="space-y-2.5">
            {card.events.map((ev) => {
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
      </UiCard>
    )}

    {/* Provenance (PRD 5.12) */}
    <UiCard className="gap-3 py-4 shadow-none">
      <CardHeader className="px-4 pb-0">
        <CardTitle className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <ShieldCheckIcon className="size-3.5" />
          Provenance
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 px-4 text-xs">
        <p className="leading-relaxed text-foreground/90">{card.provenance.basis}</p>
        <div className="flex items-center justify-between text-muted-foreground">
          <span>Observed {relative(card.provenance.infoAge)}</span>
          {card.provenance.confidence && (
            <Badge variant="outline" className="h-5 text-[10px] capitalize">
              {card.provenance.confidence} confidence
            </Badge>
          )}
        </div>
      </CardContent>
    </UiCard>

    {/* Attachments */}
    {card.attachments.length > 0 && (
      <UiCard className="gap-3 py-4 shadow-none">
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
      </UiCard>
    )}

    {/* Sources & Relates-to (PRD 5.13, 5.16) */}
    {(card.links.length > 0 || card.relates_to.length > 0) && (
      <UiCard className="gap-3 py-4 shadow-none">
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
      </UiCard>
    )}

    {/* Edit summary + append-only history (PRD 5.1, 5.16) */}
    <UiCard className="gap-2 py-4 shadow-none">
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
    </UiCard>

    <p className="px-1 text-[11px] text-muted-foreground">
      Schema v{card.schema_version} · ID <code className="font-mono">{card.id}</code>
    </p>
  </aside>
</div>
    </div>
  )
}
