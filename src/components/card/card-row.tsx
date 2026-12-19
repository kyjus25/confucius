import * as React from "react"
import { Link } from "@tanstack/react-router"
import { ArrowUpRightIcon, ChevronRightIcon, CalendarIcon, HourglassIcon, MessageCircleIcon } from "lucide-react"
import type { Card } from "@/lib/types"
import { cn } from "@/lib/utils"
import { relative, isStale } from "@/lib/format"
import { agentName } from "@/lib/agents"
import { useAcknowledge } from "@/lib/queries"
import { MarkdownLite } from "@/components/blocks/markdown-lite"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { AgentAvatar, DeadlineChip, EventChip, intentMeta, StatusBadge } from "./meta"
import { preloadCardDrawer } from "./card-drawer"

export { ChangeNote } from "./change-note"

const loadExpanded = () => import("./card-row-expanded")
const CardRowExpandedLazy = React.lazy(() => loadExpanded().then((m) => ({ default: m.CardRowExpanded })))

/** Fetch the drawer chunk ahead of need (row click opens it). */
export function preloadCardRow() {
  preloadCardDrawer()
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
  const isFyi = card.intent === "know"
  const stale = isStale(card.created_at)
  const K = intentMeta[card.intent]
  const ref = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [active])

  const [everExpanded, setEverExpanded] = React.useState(!!expanded)
  if (expanded && !everExpanded) setEverExpanded(true)

  const toggle = () => {
    if (isFyi && !expanded) acknowledge.mutate({ id: card.id })
    onToggle?.()
  }

  const intent = isFyi
    ? {
        card: "bg-muted/30 border-dashed data-[active]:border-muted-foreground/40 data-[active]:ring-muted-foreground/10",
        hover: "hover:bg-muted/50",
        icon: "text-muted-foreground",
      }
    : card.urgency === "urgent"
      ? {
          card: "border-destructive/45 shadow-[0_0_0_3px_color-mix(in_oklch,var(--destructive)_8%,transparent)] data-[active]:border-destructive/65 data-[active]:ring-destructive/15",
          hover: "hover:bg-destructive/[0.035]",
          icon: "text-destructive",
        }
      : card.urgency === "today"
        ? {
            card: "border-primary/35 data-[active]:border-primary/55 data-[active]:ring-primary/15",
            hover: "hover:bg-primary/[0.03]",
            icon: "text-primary",
          }
        : {
            card: "border-info/30 data-[active]:border-info/55 data-[active]:ring-info/15",
            hover: "hover:bg-info/[0.03]",
            icon: "text-info",
          }

  return (
    <Collapsible open={expanded} onOpenChange={toggle} asChild>
      <div
        ref={ref}
        onMouseDown={onFocus}
        data-active={active || undefined}
        className={cn(
          "group/row relative rounded-xl border bg-card transition-[box-shadow,border-color]",
          "data-[active]:ring-[3px]",
          intent.card,
          expanded && card.urgency !== "urgent" && "shadow-sm",
          card.status !== "open" && card.status !== "snoozed" && card.status !== "responded" && "opacity-70",
        )}
      >
        <div
          role="button"
          tabIndex={0}
          aria-expanded={expanded}
          onMouseEnter={preloadCardRow}
          onFocus={preloadCardRow}
          onClick={toggle}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault()
              toggle()
            }
          }}
          className={cn(
            "flex items-start gap-3 px-4 py-3.5 transition-colors",
            intent.hover,
            expanded ? "rounded-t-xl" : "rounded-xl",
          )}
        >
          <span className="flex h-[22px] shrink-0 items-center"><K.icon className={cn("size-4", intent.icon)} /></span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5">
              <h3
                className={cn(
                  "min-w-0 text-[0.95rem] leading-snug font-medium text-pretty",
                  isFyi && "text-sm font-normal text-muted-foreground",
                )}
              >
                {card.title}
              </h3>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    asChild
                    size="icon-xs"
                    variant="ghost"
                    className="shrink-0 text-muted-foreground hover:text-foreground"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Link to="/cards/$cardId" params={{ cardId: card.id }} aria-label="Open card">
                      <ArrowUpRightIcon />
                    </Link>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Open card</TooltipContent>
              </Tooltip>
            </div>
            {!isFyi && (
              <p className={cn("text-sm text-muted-foreground", !expanded && "line-clamp-1")}>
                <MarkdownLite body={card.summary} />
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5">
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <AgentAvatar id={card.source_agent} className="size-5 text-[9px]" />
                {agentName(card.source_agent)}
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular">
                <CalendarIcon className="size-3" />
                {relative(card.created_at)}
              </span>
              {stale && (
                <Badge variant="outline" className="h-5 gap-1 border-warning/40 text-[11px] font-normal text-warning">
                  <HourglassIcon className="size-3" />
                  Stale
                </Badge>
              )}
              <EventChip card={card} className="h-5 text-[11px]" />
              <DeadlineChip card={card} className="h-5 text-[11px]" />
              <StatusBadge card={card} />
              {card.chat.length > 0 && (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <MessageCircleIcon className="size-3" />
                  {card.chat.length}
                </span>
              )}
            </div>
          </div>

          <span
            aria-hidden
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground"
          >
            <ChevronRightIcon className={cn("size-4 transition-transform", expanded && "rotate-90")} />
          </span>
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
