// Expanded card-row panel (evidence blocks, answer stepper,
// snooze/dismiss footer), split into its own chunk: fetched on
// first expand, or earlier on hover intent over the row header.

import { HelpCircleIcon, SparklesIcon } from "lucide-react"
import type { Card } from "@/lib/types"
import { dateTime } from "@/lib/format"
import { agentName } from "@/lib/agents"
import { Blocks } from "@/components/blocks/blocks"
import { Separator } from "@/components/ui/separator"
import { ChangeNote } from "./change-note"
import { DismissButton, OptionButtons, RespondedPanel, SnoozeMenu, StatusCheckButton } from "./actions"

export function CardRowExpanded({ card }: { card: Card }) {
  const isFyi = card.intent === "know"
  return (
<div className="space-y-5 border-t px-4 pt-4 pb-4">
  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
    <span>Opened {dateTime(card.created_at)}</span>
    <ChangeNote card={card} />
  </div>

  {/* Supporting evidence blocks */}
  {card.components.length > 0 && (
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
  )}

  {/* Clear Question + Recommendation + Your Answer block */}
  {(card.status === "responded" || card.status === "done") && <RespondedPanel card={card} />}
  {card.status === "open" && (card.questions.length > 0 || card.intent === "decide") && (
    <div className="space-y-3 rounded-xl border border-primary/20 bg-primary/[0.03] p-4">
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-primary">
          <HelpCircleIcon className="size-3.5" />
          <span>{card.questions.length > 1 ? `Questions · ${card.questions.length}` : "Question"}</span>
        </div>
        {card.recommendation && (
          <p className="flex items-start gap-2 pt-0.5 text-sm text-muted-foreground">
            <SparklesIcon className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>
              <span className="font-medium text-foreground">{agentName(card.source_agent)} recommends: </span>
              {card.recommendation}
            </span>
          </p>
        )}
      </div>

      <Separator className="bg-primary/10" />

      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Your answer</p>
        <OptionButtons card={card} layout="inline" />
      </div>
    </div>
  )}

  {/* Minimal footer */}
  <div className="flex flex-wrap items-center gap-1.5 border-t pt-3">
    {card.status === "open" && !isFyi && <SnoozeMenu card={card} variant="outline" />}
    {card.status === "open" && !isFyi && <DismissButton card={card} variant="ghost" />}
    <StatusCheckButton card={card} />
    {card.waiting_on && !isFyi && (
      <span className="ml-auto text-xs text-muted-foreground">
        Waiting on this: <span className="text-foreground/80">{card.waiting_on}</span>
      </span>
    )}
  </div>
</div>
  )
}
