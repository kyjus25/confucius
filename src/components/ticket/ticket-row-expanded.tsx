// Expanded ticket-row panel (evidence blocks, answer stepper,
// snooze/dismiss footer), split into its own chunk: fetched on
// first expand, or earlier on hover intent over the row header.

import { HelpCircleIcon, SparklesIcon } from "lucide-react"
import type { Ticket } from "@/lib/types"
import { dateTime } from "@/lib/format"
import { agentName } from "@/lib/agents"
import { Blocks } from "@/components/blocks/blocks"
import { Separator } from "@/components/ui/separator"
import { ChangeNote } from "./change-note"
import { DismissButton, OptionButtons, RespondedPanel, SnoozeMenu, StatusCheckButton } from "./actions"

export function TicketRowExpanded({ ticket }: { ticket: Ticket }) {
  const isFyi = ticket.kind === "fyi"
  return (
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
  )
}
