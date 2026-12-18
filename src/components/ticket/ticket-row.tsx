import * as React from "react"
import { Link } from "@tanstack/react-router"
import {
  ArrowUpRightIcon,
  ChevronRightIcon,
  CalendarIcon,
  HelpCircleIcon,
  HourglassIcon,
  MessageCircleIcon,
  SparklesIcon,
} from "lucide-react"
import type { Ticket } from "@/lib/types"
import { cn } from "@/lib/utils"
import { dateTime, relative, isStale } from "@/lib/format"
import { agentName } from "@/lib/agents"
import { useAcknowledge } from "@/lib/queries"
import { Blocks, MarkdownLite } from "@/components/blocks/blocks"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { AgentAvatar, kindMeta, StatusBadge } from "./meta"
import { DismissButton, OptionButtons, RespondedPanel, SnoozeMenu, StatusCheckButton } from "./actions"

export function ChangeNote({ ticket, className }: { ticket: Ticket; className?: string }) {
  if (!ticket.change_note || ticket.updated_at === ticket.created_at) return null
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs text-primary", className)}>
      <span className="size-1.5 rounded-full bg-primary" />
      Updated {relative(ticket.updated_at)}: {ticket.change_note}
    </span>
  )
}

export function TicketRow({
  ticket,
  active,
  expanded,
  onToggle,
  onFocus,
}: {
  ticket: Ticket
  active?: boolean
  expanded?: boolean
  onToggle?: () => void
  onFocus?: () => void
}) {
  const acknowledge = useAcknowledge()
  const isFyi = ticket.kind === "fyi"
  const stale = isStale(ticket.created_at)
  const K = kindMeta[ticket.kind]
  const ref = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [active])

  const toggle = () => {
    if (isFyi && !expanded) acknowledge.mutate({ id: ticket.id })
    onToggle?.()
  }

  const severity = isFyi
    ? {
        ticket: "bg-muted/30 border-dashed data-[active]:border-muted-foreground/40 data-[active]:ring-muted-foreground/10",
        hover: "hover:bg-muted/50",
        icon: "text-muted-foreground",
      }
    : ticket.urgency === "now"
      ? {
          ticket: "border-destructive/45 shadow-[0_0_0_3px_color-mix(in_oklch,var(--destructive)_8%,transparent)] data-[active]:border-destructive/65 data-[active]:ring-destructive/15",
          hover: "hover:bg-destructive/[0.035]",
          icon: "text-destructive",
        }
      : ticket.urgency === "today"
        ? {
            ticket: "border-primary/35 data-[active]:border-primary/55 data-[active]:ring-primary/15",
            hover: "hover:bg-primary/[0.03]",
            icon: "text-primary",
          }
        : {
            ticket: "border-info/30 data-[active]:border-info/55 data-[active]:ring-info/15",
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
          severity.ticket,
          expanded && ticket.urgency !== "now" && "shadow-sm",
          ticket.status !== "open" && ticket.status !== "snoozed" && ticket.status !== "responded" && "opacity-70",
        )}
      >
        <div
          role="button"
          tabIndex={0}
          aria-expanded={expanded}
          onClick={toggle}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault()
              toggle()
            }
          }}
          className={cn(
            "flex items-start gap-3 px-4 py-3.5 transition-colors",
            severity.hover,
            expanded ? "rounded-t-xl" : "rounded-xl",
          )}
        >
          <span className="flex h-[22px] shrink-0 items-center"><K.icon className={cn("size-4", severity.icon)} /></span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5">
              <h3
                className={cn(
                  "min-w-0 text-[0.95rem] leading-snug font-medium text-pretty",
                  isFyi && "text-sm font-normal text-muted-foreground",
                )}
              >
                {ticket.title}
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
                    <Link to="/tickets/$ticketId" params={{ ticketId: ticket.id }} aria-label="Open ticket">
                      <ArrowUpRightIcon />
                    </Link>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Open ticket</TooltipContent>
              </Tooltip>
            </div>
            {!isFyi && (
              <p className={cn("text-sm text-muted-foreground", !expanded && "line-clamp-1")}>
                <MarkdownLite body={ticket.summary} />
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5">
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <AgentAvatar id={ticket.source_agent} className="size-5 text-[9px]" />
                {agentName(ticket.source_agent)}
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular">
                <CalendarIcon className="size-3" />
                {relative(ticket.created_at)}
              </span>
              {stale && (
                <Badge variant="outline" className="h-5 gap-1 border-warning/40 text-[11px] font-normal text-warning">
                  <HourglassIcon className="size-3" />
                  Stale
                </Badge>
              )}
              <StatusBadge ticket={ticket} />
              {ticket.chat.length > 0 && (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <MessageCircleIcon className="size-3" />
                  {ticket.chat.length}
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
          <div className="space-y-5 border-t px-4 pt-4 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>Opened {dateTime(ticket.created_at)}</span>
              <ChangeNote ticket={ticket} />
            </div>

            {/* Supporting evidence blocks */}
            {ticket.components.length > 0 && (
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
            )}

            {/* Clear Question + Recommendation + Your Answer block */}
            {(ticket.status === "responded" || ticket.status === "done") && <RespondedPanel ticket={ticket} />}
            {ticket.status === "open" && (ticket.questions.length > 0 || ticket.kind === "decision") && (
              <div className="space-y-3 rounded-xl border border-primary/20 bg-primary/[0.03] p-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-primary">
                    <HelpCircleIcon className="size-3.5" />
                    <span>{ticket.questions.length > 1 ? `Questions · ${ticket.questions.length}` : "Question"}</span>
                  </div>
                  {ticket.recommendation && (
                    <p className="flex items-start gap-2 pt-0.5 text-sm text-muted-foreground">
                      <SparklesIcon className="mt-0.5 size-4 shrink-0 text-primary" />
                      <span>
                        <span className="font-medium text-foreground">{agentName(ticket.source_agent)} recommends: </span>
                        {ticket.recommendation}
                      </span>
                    </p>
                  )}
                </div>

                <Separator className="bg-primary/10" />

                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">Your answer</p>
                  <OptionButtons ticket={ticket} layout="inline" />
                </div>
              </div>
            )}

            {/* Minimal footer */}
            <div className="flex flex-wrap items-center gap-1.5 border-t pt-3">
              {ticket.status === "open" && !isFyi && <SnoozeMenu ticket={ticket} variant="outline" />}
              {ticket.status === "open" && !isFyi && <DismissButton ticket={ticket} variant="ghost" />}
              <StatusCheckButton ticket={ticket} />
              {ticket.waiting_on && !isFyi && (
                <span className="ml-auto text-xs text-muted-foreground">
                  Waiting on this: <span className="text-foreground/80">{ticket.waiting_on}</span>
                </span>
              )}
            </div>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}
