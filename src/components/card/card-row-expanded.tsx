// Expanded card-row panel (evidence blocks, accordion details, answer stepper,
// snooze/dismiss footer), split into its own chunk: fetched on
// first expand, or earlier on hover intent over the row header.

import * as React from "react"
import { HelpCircleIcon, SparklesIcon } from "lucide-react"
import { cardFileAttachments } from "@/lib/card-attachments"
import type { Card } from "@/lib/types"
import { useSubmitBlock } from "@/lib/queries"
import { dateTime } from "@/lib/format"
import { agentName } from "@/lib/agents"
import { prepareCardDetail } from "@/lib/card-summary"
import { AccordionBlock, Blocks } from "@/components/blocks/blocks"
import { MarkdownLite } from "@/components/blocks/markdown-lite"
import { Separator } from "@/components/ui/separator"
import { ChangeNote } from "./change-note"
import { DismissButton, OptionButtons, RespondedPanel, SnoozeMenu, StatusCheckButton } from "./actions"
import { CardOfflineQueueNotice } from "@/components/offline-banner"

export function CardRowExpanded({ card }: { card: Card }) {
  const submitBlock = useSubmitBlock()
  const isFyi = card.intent === "know"
  const frozen = card.status !== "open" && card.status !== "snoozed" && card.status !== "responded"
  const detail = React.useMemo(
    () => prepareCardDetail(card.summary, card.components),
    [card.summary, card.components],
  )
  const blockContext = {
    cardId: card.id,
    sourceAgent: card.source_agent,
    attachments: cardFileAttachments(card),
    options: card.questions.flatMap((q) => q.options),
    disabled: card.status !== "open",
    frozen,
    blockSubmissions: card.block_submissions,
    onSubmitBlock: (blockId: string, body: { optionId: string } | { answers: Record<string, string> }) =>
      submitBlock.mutateAsync({ id: card.id, blockId, body }),
    confirmPicks: card.questions.length === 1,
    onPickOption: (optionId: string, value?: string) =>
      window.dispatchEvent(
        new CustomEvent("confucius:answer", { detail: { id: card.id, optionId, value, confirmed: card.questions.length === 1 } }),
      ),
  }

  return (
    <div className="space-y-4 border-t px-3.5 pt-3.5 pb-4 sm:space-y-5 sm:px-4 sm:pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>Opened {dateTime(card.created_at)}</span>
        <ChangeNote card={card} />
      </div>

      {/* Supporting evidence blocks */}
      {detail.primaryBlocks.length > 0 && (
        <Blocks blocks={detail.primaryBlocks} context={blockContext} />
      )}

      {/* Collapsed detail accordion sections */}
      {detail.accordionItems.length > 0 && (
        <AccordionBlock items={detail.accordionItems} context={blockContext} />
      )}

      {/* Offline queued actions or conflicts for this card */}
      <CardOfflineQueueNotice cardId={card.id} />

      {/* Clear Question + Recommendation + Your Answer block */}
      {(card.status === "responded" || card.status === "done") && <RespondedPanel card={card} />}
      {card.status === "open" && (card.questions.length > 0 || card.intent === "decide") && (
        <div className="space-y-3 rounded-xl border border-primary/20 bg-primary/[0.03] p-3.5 sm:p-4">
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
                  <MarkdownLite body={card.recommendation} />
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
