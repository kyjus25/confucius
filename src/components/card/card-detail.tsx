import * as React from "react"
import { Link } from "@tanstack/react-router"
import {
  BellOffIcon,
  CalendarIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  HistoryIcon,
  HourglassIcon,
  Link2Icon,
  LockIcon,
  Maximize2Icon,
  MessageCircleIcon,
  PaperclipIcon,
  RotateCwIcon,
  ShieldCheckIcon,
  SparklesIcon,
  TimerOffIcon,
  XIcon,
  ZapIcon,
} from "lucide-react"
import { toast } from "@/lib/toast"
import { useAcknowledge, useCards, useRetryDelivery, useSubmitBlock, useUnsnooze } from "@/lib/queries"
import type { Card } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { dateTime, eventLabel, isStale, parseDeadline, relative } from "@/lib/format"
import { expiredLabel, expiryRelative, formatExpiryDate, isExpired } from "@/lib/expiry"
import { prepareCardDetail } from "@/lib/card-summary"
import { isCardBlocked, isTerminalStatus } from "@/lib/relations"
import { cn } from "@/lib/utils"
import { AccordionBlock, Blocks } from "@/components/blocks/blocks"
import { Markdown, MarkdownLite } from "@/components/blocks/markdown-lite"
import { ChangeNote } from "@/components/card/change-note"
import {
  AgentAvatar,
  AgentChip,
  BlockedChip,
  DeadlineChip,
  DeliveryBadge,
  EventChip,
  ExpiredChip,
  IntentBadge,
  ResolutionBadge,
  StatusBadge,
  Tag,
} from "@/components/card/meta"
import { CardRelationsSection } from "@/components/card/card-relations"
import {
  DismissButton,
  EarlierRounds,
  OptionButtons,
  RespondedPanel,
  SnoozeMenu,
  StatusCheckButton,
} from "@/components/card/actions"
import { AttachmentChip, CardChat } from "@/components/card/card-chat"
import { LinkIcon } from "@/components/card/link-icon"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"

function CardInspectorSections({
  card,
  allCards,
  onNavigate,
  onOpenCard,
}: {
  card: Card
  allCards?: readonly Card[]
  onNavigate?: () => void
  onOpenCard?: (cardId: string) => void
}) {
  const hasEvents = (card.events?.length ?? 0) > 0
  const hasRelations = (card.relations?.length ?? 0) > 0
  const hasAttachments = card.attachments.length > 0
  const hasLinks = card.links.length > 0 || card.relates_to.length > 0

  return (
    <div className="space-y-5 text-sm">
      {/* Core metadata */}
      <dl className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <div className="space-y-1">
          <dt className="text-xs text-muted-foreground">Owning agent</dt>
          <dd className="flex items-center gap-2">
            <AgentAvatar id={card.source_agent} className="size-6 text-[10px]" />
            <div className="min-w-0">
              <p className="truncate text-sm leading-tight font-medium">{agentName(card.source_agent)}</p>
              <p className="truncate font-mono text-[11px] text-muted-foreground">{card.dedupe_key}</p>
            </div>
          </dd>
        </div>

        <div className="space-y-1">
          <dt className="text-xs text-muted-foreground">Opened</dt>
          <dd className="text-sm font-medium tabular">
            {dateTime(card.created_at)}
            <span className="block text-xs font-normal text-muted-foreground">{relative(card.created_at)}</span>
          </dd>
        </div>

        {card.expires_at && (
          <div className="space-y-1">
            <dt className="text-xs text-muted-foreground">{isExpired(card) ? "Expired" : "Expires"}</dt>
            <dd className="text-sm font-medium tabular">
              {formatExpiryDate(card.expires_at)}
              {expiryRelative(card.expires_at) && (
                <span className="block text-xs font-normal text-muted-foreground">
                  {expiryRelative(card.expires_at)}
                </span>
              )}
            </dd>
          </div>
        )}

        {card.waiting_on && (
          <div className="min-w-0 space-y-1 sm:col-span-2">
            <dt className="text-xs text-muted-foreground">Waiting on this</dt>
            <dd className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{card.waiting_on}</dd>
          </div>
        )}

        {card.decision && (
          <div className="min-w-0 space-y-1 sm:col-span-2">
            <dt className="text-xs text-muted-foreground">
              Delivery{card.responses.length > 0 ? ` · round ${card.responses.length}` : ""}
            </dt>
            <dd className="flex flex-wrap items-center justify-between gap-2">
              <DeliveryBadge status={card.decision.delivery} attempts={card.decision.attempts} />
              <span className="min-w-0 font-mono text-[11px] text-muted-foreground [overflow-wrap:anywhere]">{card.decision.id}</span>
            </dd>
          </div>
        )}

        {card.tags.length > 0 && (
          <div className="space-y-1.5 sm:col-span-2">
            <dt className="text-xs text-muted-foreground">Tags</dt>
            <dd className="flex flex-wrap gap-1.5">
              {card.tags.map((t) => (
                <Link key={t} to="/inbox" search={{ tag: t }} onClick={onNavigate}>
                  <Tag>{t}</Tag>
                </Link>
              ))}
            </dd>
          </div>
        )}
      </dl>

      {/* Card relations (blocked_by / blocks / related + chain) */}
      {hasRelations && (
        <>
          <Separator />
          <CardRelationsSection
            card={card}
            allCards={allCards}
            onOpenCard={onOpenCard}
            onNavigate={onNavigate}
          />
        </>
      )}

      {/* Linked calendar events */}
      {hasEvents && (
        <>
          <Separator />
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <CalendarIcon className="size-3.5" />
              Events ({card.events.length})
            </h3>
            <ul className="space-y-2">
              {card.events.map((ev) => {
                const end = parseDeadline(ev.end_at ?? ev.start_at).getTime()
                const past = end < Date.now() && !/^\d{4}-\d{2}-\d{2}$/.test(ev.end_at ?? ev.start_at)
                return (
                  <li key={ev.id} className={cn("rounded-lg border bg-muted/20 px-3 py-2", past && "opacity-55")}>
                    <p className="text-sm leading-snug font-medium">{ev.title}</p>
                    <p className="text-xs text-muted-foreground tabular">
                      {eventLabel(ev.start_at, ev.end_at)} · {relative(parseDeadline(ev.start_at).toISOString())}
                    </p>
                  </li>
                )
              })}
            </ul>
          </section>
        </>
      )}

      {/* Provenance */}
      <Separator />
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <ShieldCheckIcon className="size-3.5" />
            Provenance
          </h3>
          {card.provenance.confidence && (
            <Badge variant="outline" className="h-5 text-[10px] capitalize">
              {card.provenance.confidence} confidence
            </Badge>
          )}
        </div>
        <p className="text-xs leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{card.provenance.basis}</p>
        <p className="text-xs text-muted-foreground">Observed {relative(card.provenance.infoAge)}</p>
      </section>

      {/* Attachments */}
      {hasAttachments && (
        <>
          <Separator />
          <section className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <PaperclipIcon className="size-3.5" />
              Attachments ({card.attachments.length})
            </h3>
            <div className="space-y-1.5">
              {card.attachments.map((a) => (
                <AttachmentChip key={a.id} a={a} onDownload={() => toast.success(`Downloaded ${a.name}`)} />
              ))}
            </div>
          </section>
        </>
      )}

      {/* Sources & Relates-to */}
      {hasLinks && (
        <>
          <Separator />
          <div className="space-y-4">
            {card.links.length > 0 && (
              <section className="space-y-1.5">
                <h3 className="text-xs font-semibold text-muted-foreground">Sources</h3>
                <ul className="space-y-0.5">
                  {card.links.map((l) => (
                    <li key={l.label}>
                      <a
                        href={l.href}
                        className="group -mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-muted"
                      >
                        <LinkIcon kind={l.kind} className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="flex-1 truncate font-medium">{l.label}</span>
                        <ExternalLinkIcon className="size-3 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {card.relates_to.length > 0 && (
              <section className="space-y-1.5">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Link2Icon className="size-3.5" />
                  Relates to
                </h3>
                <ul className="space-y-0.5">
                  {card.relates_to.map((l) => (
                    <li key={l.label}>
                      {l.href.startsWith("/cards/") ? (
                        onOpenCard ? (
                          <button
                            type="button"
                            onClick={() => onOpenCard(l.href.replace("/cards/", ""))}
                            className="-mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                          >
                            <LinkIcon kind={l.kind} className="size-3.5 shrink-0 text-primary" />
                            <span className="flex-1 truncate font-medium">{l.label}</span>
                          </button>
                        ) : (
                          <Link
                            to="/cards/$cardId"
                            params={{ cardId: l.href.replace("/cards/", "") }}
                            onClick={onNavigate}
                            className="-mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-muted"
                          >
                            <LinkIcon kind={l.kind} className="size-3.5 shrink-0 text-primary" />
                            <span className="flex-1 truncate font-medium">{l.label}</span>
                          </Link>
                        )
                      ) : (
                        <a
                          href={l.href}
                          className="-mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-muted"
                        >
                          <LinkIcon kind={l.kind} className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="flex-1 truncate font-medium">{l.label}</span>
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </>
      )}

      {/* History & Audit Log */}
      <Separator />
      <section className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <HistoryIcon className="size-3.5" />
          History
        </h3>
        {card.history_summary.length > 0 && (
          <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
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
      </section>

      <p className="pt-1 text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
        Schema v{card.schema_version} · ID <code className="font-mono">{card.id}</code>
      </p>
    </div>
  )
}

export type CardDetailTab = "overview" | "thread" | "details"

export function getCardDetailCounts(card: Card) {
  return {
    thread: card.chat.length,
    details:
      card.attachments.length +
      card.links.length +
      card.relates_to.length +
      (card.relations?.length ?? 0) +
      (card.events?.length ?? 0),
  }
}

interface CardDetailWorkspaceProps {
  card: Card
  allCards?: readonly Card[]
  variant: "page" | "drawer"
  tab: CardDetailTab
  onTabChange: (tab: CardDetailTab) => void
  onNavigate?: () => void
  onOpenCard?: (cardId: string) => void
  stale: boolean
  expired: boolean
  isUrgent: boolean
  isBlocked: boolean
  detail: ReturnType<typeof prepareCardDetail>
  blockContext: React.ComponentProps<typeof Blocks>["context"]
  statusBanners: React.ReactNode
  recommendationBanner: React.ReactNode
  decisionSection: React.ReactNode
}

function CardDetailWorkspace({
  card,
  allCards,
  variant,
  tab,
  onTabChange,
  onNavigate,
  onOpenCard,
  stale,
  expired,
  isUrgent,
  isBlocked,
  detail,
  blockContext,
  statusBanners,
  recommendationBanner,
  decisionSection,
}: CardDetailWorkspaceProps) {
  const isDrawer = variant === "drawer"
  const counts = getCardDetailCounts(card)
  const hasStatusBanners = Boolean(
    card.resolution || card.status === "snoozed" || expired || (stale && card.status === "open"),
  )

  return (
    <>
      {/* Card hero */}
      <header
        className={cn(
          "space-y-3",
          isDrawer ? "px-4 pt-4 pb-3.5 sm:px-6 sm:pt-5 sm:pb-4" : "pb-4 sm:pb-5",
        )}
      >
        {!isDrawer && (
          <div className="flex flex-wrap items-center gap-2">
            <IntentBadge intent={card.intent} />
            <AgentChip id={card.source_agent} />
            <span className="text-xs text-muted-foreground tabular">· {relative(card.created_at)}</span>
            <StatusBadge card={card} className="h-5 text-[11px]" />
          </div>
        )}

        <h1
          className={cn(
            "leading-snug font-semibold tracking-tight text-pretty [overflow-wrap:anywhere]",
            isDrawer ? "text-lg sm:text-[1.35rem]" : "text-xl sm:text-2xl",
          )}
        >
          {card.title}
        </h1>

        {(isUrgent || expired || isBlocked || (card.events?.length ?? 0) > 0 || card.deadline) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {isUrgent && (
              <Badge variant="outline" className="h-5 gap-1 border-destructive/30 bg-destructive/10 px-1.5 text-[11px] font-medium text-destructive">
                <ZapIcon className="size-2.5" />
                Urgent
              </Badge>
            )}
            <ExpiredChip card={card} className="h-5 text-[11px]" />
            {isBlocked && (
              <button
                type="button"
                onClick={() => onTabChange("details")}
                className="cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <BlockedChip card={card} className="h-5 text-[11px]" />
              </button>
            )}
            <EventChip card={card} className="h-5 text-[11px]" />
            <DeadlineChip card={card} className="h-5 text-[11px]" />
          </div>
        )}

        <Markdown body={detail.shortSummary} className="text-sm text-muted-foreground" />

        <ChangeNote card={card} />

        {hasStatusBanners && <div className="space-y-2.5 pt-1">{statusBanners}</div>}
      </header>

      {/* Shared tabbed workspace */}
      <Tabs
        value={tab}
        onValueChange={(v) => onTabChange(v as CardDetailTab)}
        className="gap-0"
      >
        <div
          className={cn(
            "sticky z-10 border-b bg-background/95 backdrop-blur-sm",
            isDrawer ? "top-0 px-4 sm:px-6" : "top-14",
          )}
        >
          <TabsList variant="line" className="h-10 max-w-full gap-4 overflow-x-auto p-0 sm:gap-5">
            <TabsTrigger
              value="overview"
              className="flex-none px-0 text-[13px] group-data-[orientation=horizontal]/tabs:after:bottom-0"
            >
              Overview
            </TabsTrigger>
            <TabsTrigger
              value="thread"
              className="flex-none px-0 text-[13px] group-data-[orientation=horizontal]/tabs:after:bottom-0"
            >
              Thread
              {counts.thread > 0 && (
                <span className="rounded-full bg-muted px-1.5 py-px text-[11px] font-medium text-muted-foreground tabular">
                  {counts.thread}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger
              value="details"
              className="flex-none px-0 text-[13px] group-data-[orientation=horizontal]/tabs:after:bottom-0"
            >
              Details
              {counts.details > 0 && (
                <span className="rounded-full bg-muted px-1.5 py-px text-[11px] font-medium text-muted-foreground tabular">
                  {counts.details}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent
          value="overview"
          className={cn(
            "space-y-5 py-4 sm:space-y-6 sm:py-5",
            isDrawer && "px-4 sm:px-6",
          )}
        >
          {recommendationBanner}

          {detail.primaryBlocks.length > 0 && (
            <section>
              <Blocks blocks={detail.primaryBlocks} context={blockContext} />
            </section>
          )}

          {detail.accordionItems.length > 0 && (
            <section>
              <AccordionBlock items={detail.accordionItems} context={blockContext} />
            </section>
          )}

          {decisionSection}

          {/* Lightweight entry to Thread */}
          <button
            type="button"
            onClick={() => onTabChange("thread")}
            className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border bg-muted/20 px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-muted/45"
          >
            <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
              <MessageCircleIcon className="size-3.5 shrink-0" />
              {counts.thread > 0 ? (
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="font-medium text-foreground">
                    {counts.thread} {counts.thread === 1 ? "message" : "messages"}
                  </span>{" "}
                  in thread with {agentName(card.source_agent)}
                </span>
              ) : (
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  Ask {agentName(card.source_agent)} a question in the thread
                </span>
              )}
            </span>
            <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        </TabsContent>

        <TabsContent value="thread" className={cn("py-4 sm:py-5", isDrawer && "px-4 sm:px-6")}>
          <CardChat card={card} />
        </TabsContent>

        <TabsContent value="details" className={cn("py-4 sm:py-5", isDrawer && "px-4 sm:px-6")}>
          <CardInspectorSections card={card} allCards={allCards} onNavigate={onNavigate} onOpenCard={onOpenCard} />
        </TabsContent>
      </Tabs>
    </>
  )
}

export function CardDetailContent({
  card,
  allCards: allCardsProp,
  variant = "page",
  onClose,
  onOpenCard,
}: {
  card: Card
  allCards?: readonly Card[]
  variant?: "page" | "drawer"
  onClose?: () => void
  onOpenCard?: (cardId: string) => void
}) {
  const acknowledge = useAcknowledge()
  const unsnooze = useUnsnooze()
  const retryDelivery = useRetryDelivery()
  const submitBlock = useSubmitBlock()
  const { data: fetchedCards } = useCards(!allCardsProp && (card.relations?.length ?? 0) > 0)
  const allCards = allCardsProp ?? fetchedCards
  const [tab, setTab] = React.useState<CardDetailTab>("overview")

  // Opening an FYI records Acknowledged automatically (PRD 5.9, 5.13).
  React.useEffect(() => {
    if (card.intent === "know" && card.status === "open") {
      acknowledge.mutate({ id: card.id })
    }
  }, [card.id, card.intent, card.status, acknowledge.mutate])

  const expired = isExpired(card)
  const stale = isStale(card.intent === "track" ? card.updated_at : card.created_at)
  const frozen = card.status !== "open" && card.status !== "snoozed" && card.status !== "responded"
  const isUrgent = card.urgency === "urgent" && card.status === "open"
  const isBlocked = !isTerminalStatus(card.status) && isCardBlocked(card)
  const deliveryPending = card.decision && ["retrying", "failed"].includes(card.decision.delivery)
  const canSnooze = card.status === "open" && card.intent !== "track" && card.intent !== "note" && card.intent !== "know"
  const canDismiss = card.status === "open" && card.intent !== "know"
  const detail = React.useMemo(
    () => prepareCardDetail(card.summary, card.components),
    [card.summary, card.components],
  )

  const blockContext = {
    cardId: card.id,
    sourceAgent: card.source_agent,
    attachments: card.attachments,
    options: card.questions.flatMap((q) => q.options),
    disabled: card.status !== "open",
    frozen,
    blockSubmissions: card.block_submissions,
    onSubmitBlock: (blockId: string, body: { optionId: string } | { answers: Record<string, string> }) =>
      submitBlock.mutateAsync({ id: card.id, blockId, body }),
    confirmPicks: card.questions.length === 1,
    onPickOption: (optionId: string, value?: string) =>
      window.dispatchEvent(
        new CustomEvent("confucius:answer", {
          detail: { id: card.id, optionId, value, confirmed: card.questions.length === 1 },
        }),
      ),
  }

  const statusBanners = (
    <>
      {card.resolution && (
        <Alert className={deliveryPending ? "border-warning/50 bg-warning/8" : "bg-muted/35"}>
          <LockIcon className="size-4" />
          <AlertTitle className="flex flex-wrap items-center gap-2">
            <ResolutionBadge kind={card.resolution.kind} />
            <span>Closed {relative(card.resolution.at)}</span>
            {card.decision && (
              <DeliveryBadge status={card.decision.delivery} attempts={card.decision.attempts} className="ml-auto" />
            )}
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
        <Alert className="bg-muted/35">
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

      {expired && card.expires_at && (
        <Alert className="border-warning/40 bg-warning/8 [&>svg]:text-warning">
          <TimerOffIcon className="size-4" />
          <AlertTitle>{expiredLabel(card.expires_at)}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {(() => {
                const rel = expiryRelative(card.expires_at)
                return rel
                  ? `Decision window lapsed ${rel}. Still open until you act or dismiss.`
                  : "Decision window lapsed. Still open until you act or dismiss."
              })()}
            </span>
            <StatusCheckButton card={card} variant="outline" />
          </AlertDescription>
        </Alert>
      )}

      {!expired && stale && card.status === "open" && (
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
    </>
  )

  const recommendationBanner = card.recommendation ? (
    <div className="flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/[0.04] px-3.5 py-2.5 text-sm leading-relaxed">
      <SparklesIcon className="mt-0.5 size-4 shrink-0 text-primary" />
      <p className="min-w-0 text-muted-foreground">
        <span className="font-medium text-foreground">{agentName(card.source_agent)} recommends: </span>
        <MarkdownLite body={card.recommendation} />
      </p>
    </div>
  ) : null

  const decisionSection = (
    <>
      {(card.status === "responded" || card.status === "done") && <RespondedPanel card={card} />}
      <EarlierRounds card={card} />
      {card.status === "open" && (card.questions.length > 0 || card.intent === "decide") && (
        <section className="space-y-4 rounded-xl border bg-muted/20 p-4 sm:p-5">
          <OptionButtons card={card} layout="list" />
        </section>
      )}
    </>
  )

  const actionsBar = !frozen ? (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 border-t",
        variant === "drawer" ? "shrink-0 bg-muted/20 px-4 py-3 sm:px-5" : "mt-2 pt-4",
      )}
    >
      {canSnooze && <SnoozeMenu card={card} align="start" />}
      <StatusCheckButton card={card} variant="outline" />
      {canDismiss && (
        <div className="ml-auto">
          <DismissButton card={card} variant="ghost" onDone={onClose} />
        </div>
      )}
    </div>
  ) : null

  const workspace = (
    <CardDetailWorkspace
      card={card}
      allCards={allCards}
      variant={variant}
      tab={tab}
      onTabChange={setTab}
      onNavigate={variant === "drawer" ? onClose : undefined}
      onOpenCard={variant === "drawer" ? onOpenCard : undefined}
      stale={stale}
      expired={expired}
      isUrgent={isUrgent}
      isBlocked={isBlocked}
      detail={detail}
      blockContext={blockContext}
      statusBanners={statusBanners}
      recommendationBanner={recommendationBanner}
      decisionSection={decisionSection}
    />
  )

  // Drawer chrome wraps the shared tabbed workspace in a fixed-height scroll shell.
  if (variant === "drawer") {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {/* Sticky top chrome bar (matches Page header height h-14) */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-background/95 px-4 backdrop-blur-sm sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <IntentBadge intent={card.intent} />
            <AgentChip id={card.source_agent} />
            <span className="hidden text-xs text-muted-foreground tabular sm:inline">
              · {relative(card.created_at)}
            </span>
            <StatusBadge card={card} className="h-5 text-[11px]" />
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button asChild variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground">
                  <Link
                    to="/cards/$cardId"
                    params={{ cardId: card.id }}
                    aria-label="Open full page"
                    onClick={onClose}
                  >
                    <Maximize2Icon className="size-4" />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Open full page</TooltipContent>
            </Tooltip>
            <Separator orientation="vertical" className="mx-0.5 h-4" />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={onClose}
                  aria-label="Close drawer"
                  className="text-muted-foreground hover:text-foreground"
                >
                  <XIcon className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Close</TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="min-h-0 flex-1 overflow-y-auto">{workspace}</div>

        {/* Sticky action footer */}
        {actionsBar}
      </div>
    )
  }

  // Full page (/cards/$cardId): route provides Page breadcrumb chrome; body uses the same workspace.
  return (
    <div className="mx-auto w-full max-w-3xl min-w-0">
      {workspace}
      {actionsBar}
    </div>
  )
}
