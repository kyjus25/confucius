import * as React from "react"
import { Link } from "@tanstack/react-router"
import { ArrowUpRightIcon, ChevronRightIcon, HourglassIcon, MessageCircleIcon, ZapIcon } from "lucide-react"
import type { Card } from "@/lib/types"
import { cn } from "@/lib/utils"
import { relative, isStale } from "@/lib/format"
import { isExpired } from "@/lib/expiry"
import { deriveDisplaySummary, toInlineSummaryText } from "@/lib/card-summary"
import { isCardBlocked, isTerminalStatus } from "@/lib/relations"
import { agentName } from "@/lib/agents"
import { useAcknowledge } from "@/lib/queries"
import { MarkdownLite } from "@/components/blocks/markdown-lite"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { AgentAvatar, BlockedChip, DeadlineChip, EventChip, ExpiredChip, intentMeta, StatusBadge } from "./meta"
import { CardQueuedBadge } from "@/components/offline-banner"
import { useCardOfflineQueue } from "@/lib/offline"
import { preloadCardDrawer } from "./card-drawer"

export { ChangeNote } from "./change-note"

const loadExpanded = () => import("./card-row-expanded")
const CardRowExpandedLazy = React.lazy(() => loadExpanded().then((m) => ({ default: m.CardRowExpanded })))

/** Fetch the drawer and expanded-row chunks ahead of need. */
export function preloadCardRow() {
  preloadCardDrawer()
  void loadExpanded()
}

/** Unified surface for grouped card rows (calm bordered container with hairlines). */
export function CardList({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      role="list"
      className={cn(
        "divide-y divide-border/70 overflow-hidden rounded-xl border bg-card",
        className,
      )}
    >
      {children}
    </div>
  )
}

export function CardRow({
  card,
  active,
  expanded,
  onToggle,
  onFocus,
}: {
  card: Card
  active?: boolean
  expanded?: boolean
  onToggle?: () => void
  onFocus?: () => void
}) {
  const acknowledge = useAcknowledge()
  const { hasQueued, hasConflict } = useCardOfflineQueue(card.id)
  const isFyi = card.intent === "know"
  const isUrgent = card.urgency === "urgent" && card.status === "open"
  const expired = isExpired(card)
  const isBlocked = !isTerminalStatus(card.status) && isCardBlocked(card)
  const stale = !expired && isStale(card.created_at) && card.status === "open" && !isFyi
  const closed = card.status !== "open" && card.status !== "snoozed" && card.status !== "responded"
  const K = intentMeta[card.intent]
  const ref = React.useRef<HTMLDivElement>(null)
  const shortSummary = React.useMemo(() => toInlineSummaryText(deriveDisplaySummary(card.summary).short), [card.summary])
  const hasBadges =
    isUrgent ||
    expired ||
    isBlocked ||
    stale ||
    hasQueued ||
    hasConflict ||
    (card.events?.length ?? 0) > 0 ||
    Boolean(card.deadline) ||
    card.status === "responded" ||
    Boolean(card.resolution) ||
    card.status === "snoozed"

  React.useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [active])

  const [everExpanded, setEverExpanded] = React.useState(!!expanded)
  if (expanded && !everExpanded) setEverExpanded(true)

  const toggle = () => {
    if (isFyi && !expanded) acknowledge.mutate({ id: card.id })
    onToggle?.()
  }

  const iconWell = isUrgent
    ? "border-destructive/25 bg-destructive/10 text-destructive"
    : isFyi
      ? "border-border/70 bg-muted/60 text-muted-foreground"
      : card.intent === "decide"
        ? "border-primary/20 bg-primary/8 text-primary"
        : card.intent === "act"
          ? "border-info/20 bg-info/8 text-info"
          : "border-border/70 bg-muted/60 text-muted-foreground"

  return (
    <Collapsible open={expanded} onOpenChange={toggle} asChild>
      <div
        ref={ref}
        role="listitem"
        onMouseDown={onFocus}
        data-active={active || undefined}
        className={cn(
          "group/row relative transition-colors",
          isUrgent && "before:absolute before:inset-y-2.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-destructive",
          !isUrgent && active && "before:absolute before:inset-y-2.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-primary",
          active ? "bg-accent/45" : "hover:bg-muted/40",
          closed && "opacity-75",
        )}
      >
        <div
          role="button"
          tabIndex={0}
          aria-expanded={expanded}
          onMouseEnter={preloadCardRow}
          onFocus={preloadCardRow}
          onPointerDown={preloadCardRow}
          onTouchStart={preloadCardRow}
          onClick={toggle}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault()
              toggle()
            }
          }}
          className="flex items-start gap-3 px-3.5 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset sm:items-center sm:gap-3.5 sm:px-4 sm:py-3.5"
        >
          {/* Intent icon well */}
          <span
            className={cn(
              "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border sm:mt-0",
              iconWell,
            )}
            aria-label={K.label}
          >
            <K.icon className="size-4" />
          </span>

          {/* Title, inline state pills, and summary */}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="space-y-1">
              <h3
                className={cn(
                  "line-clamp-2 min-w-0 text-sm leading-snug text-pretty [overflow-wrap:anywhere] sm:line-clamp-none",
                  isFyi ? "font-normal text-foreground/85" : "font-medium text-foreground",
                )}
              >
                {card.title}
              </h3>
              {hasBadges && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {isUrgent && (
                    <Badge variant="outline" className="h-5 gap-1 border-destructive/30 bg-destructive/10 px-1.5 text-[11px] font-medium text-destructive">
                      <ZapIcon className="size-2.5" />
                      Urgent
                    </Badge>
                  )}
                  <ExpiredChip card={card} className="h-5 px-1.5 text-[11px]" />
                  <BlockedChip card={card} className="h-5 px-1.5 text-[11px]" />
                  {stale && (
                    <Badge variant="outline" className="h-5 gap-1 border-warning/35 bg-warning/10 px-1.5 text-[11px] font-normal text-warning">
                      <HourglassIcon className="size-2.5" />
                      Stale
                    </Badge>
                  )}
                  <EventChip card={card} className="h-5 px-1.5 text-[11px]" />
                  <DeadlineChip card={card} className="h-5 px-1.5 text-[11px]" />
                  <StatusBadge card={card} className="h-5 px-1.5 text-[11px]" />
                  <CardQueuedBadge cardId={card.id} />
                </div>
              )}
            </div>

            {!isFyi && shortSummary && (
              <p className="line-clamp-2 text-[13px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">
                <MarkdownLite body={shortSummary} />
              </p>
            )}

            {/* Mobile metadata row */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5 text-xs text-muted-foreground md:hidden">
              <span className="inline-flex items-center gap-1.5">
                <AgentAvatar id={card.source_agent} className="size-4 text-[8px]" />
                {agentName(card.source_agent)}
              </span>
              <span className="tabular">{relative(card.created_at)}</span>
              {card.chat.length > 0 && (
                <span className="inline-flex items-center gap-1 tabular">
                  <MessageCircleIcon className="size-3" />
                  {card.chat.length}
                </span>
              )}
            </div>
          </div>

          {/* Desktop right metadata column */}
          <div className="hidden shrink-0 items-center gap-3 md:flex">
            {card.chat.length > 0 && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex items-center gap-1 rounded-md bg-muted/70 px-1.5 py-0.5 text-xs text-muted-foreground tabular">
                    <MessageCircleIcon className="size-3" />
                    {card.chat.length}
                  </span>
                </TooltipTrigger>
                <TooltipContent>{card.chat.length} {card.chat.length === 1 ? "message" : "messages"} in thread</TooltipContent>
              </Tooltip>
            )}

            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <AgentAvatar id={card.source_agent} className="size-5 text-[9px]" />
              <span className="max-w-20 truncate">{agentName(card.source_agent)}</span>
            </span>

            <span className="min-w-14 text-right text-xs text-muted-foreground tabular">
              {relative(card.created_at)}
            </span>
          </div>

          {/* Hover-revealed full-page link + subtle chevron */}
          <div className="flex shrink-0 items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  asChild
                  size="icon-xs"
                  variant="ghost"
                  className="hidden text-muted-foreground opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:text-foreground sm:inline-flex"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Link to="/cards/$cardId" params={{ cardId: card.id }} aria-label="Open full card page">
                    <ArrowUpRightIcon />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Open full page</TooltipContent>
            </Tooltip>
            <span
              aria-hidden
              className="flex size-6 shrink-0 items-center justify-center text-muted-foreground/55 transition-colors group-hover/row:text-foreground"
            >
              <ChevronRightIcon className={cn("size-4 transition-transform group-hover/row:translate-x-0.5", expanded && "rotate-90")} />
            </span>
          </div>
        </div>

        <CollapsibleContent className="data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down overflow-hidden">
          {everExpanded && (
            <React.Suspense
              fallback={
                <div aria-hidden className="space-y-3 border-t px-4 pt-4 pb-4">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-muted-foreground/15" />
                  <div className="h-4 w-1/2 animate-pulse rounded bg-muted-foreground/15" />
                  <div className="h-9 w-40 animate-pulse rounded-lg bg-muted-foreground/15" />
                </div>
              }
            >
              <CardRowExpandedLazy card={card} />
            </React.Suspense>
          )}
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}
