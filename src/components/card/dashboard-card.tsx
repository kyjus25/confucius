import * as React from "react"
import { Link } from "@tanstack/react-router"
import { ChevronRightIcon, ClockIcon, HourglassIcon, MoreHorizontalIcon } from "lucide-react"
import type { Card } from "@/lib/types"
import { relative, isStale } from "@/lib/format"
import { partitionDashboardFace } from "@/lib/card-summary"
import { useCheckStatus, useRespond, useSubmitBlock } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { Blocks, MarkdownLite } from "@/components/blocks/blocks"
import { Card as UiCard, CardContent, CardDescription, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DismissDialog, preloadDialogs } from "./lazy-dialogs"
import { preloadCardDrawer } from "./card-drawer"
import { AgentAvatar, BlockedChip, DeadlineChip, EventChip, ExpiredChip } from "./meta"
import { CardQueuedBadge } from "@/components/offline-banner"

const loadCardMenu = () => import("./dashboard-card-menu")
const DashboardCardMenu = React.lazy(() => loadCardMenu().then((m) => ({ default: m.DashboardCardMenu })))

export function DashboardCard({ card, className, onOpen }: { card: Card; className?: string; onOpen?: () => void }) {
  const statusCheck = useCheckStatus()
  const respond = useRespond()
  const submitBlock = useSubmitBlock()
  const frozen = card.status !== "open" && card.status !== "snoozed" && card.status !== "responded"
  const [dismissing, setDismissing] = React.useState(false)
  const [menu, setMenu] = React.useState<{ mounted: boolean; open: boolean }>({ mounted: false, open: false })
  const stale = isStale(card.updated_at)

  const face = React.useMemo(
    () => partitionDashboardFace(card.summary, card.components),
    [card.summary, card.components],
  )
  const hasFaceBlocks = face.faceBlocks.length > 0
  const showChangeNote = Boolean(card.change_note && !stale)
  const showFooter = showChangeNote || face.hiddenDetailCount > 0

  return (
    <UiCard
      onMouseEnter={() => {
        preloadCardDrawer()
        preloadDialogs()
      }}
      className={cn(
        "h-full min-w-0 gap-0 overflow-hidden py-0 shadow-none transition-colors",
        onOpen && "cursor-pointer hover:border-foreground/20",
        className,
      )}
      onClick={
        onOpen
          ? (e) => {
              if ((e.target as HTMLElement).closest("button, a, input, select, textarea, [role='button'], [data-no-drawer]")) return
              onOpen()
            }
          : undefined
      }
    >
      <div
        className={cn(
          "space-y-2 px-4 pt-3.5 pb-3 sm:px-5 sm:pt-4 sm:pb-3.5",
          (hasFaceBlocks || showFooter) && "border-b border-border/50",
        )}
      >
        {/* Row 1: Title + top-right avatar/menu (never collides on narrow viewports) */}
        <div className="flex items-start justify-between gap-2.5">
          <CardTitle className="min-w-0 flex-1 text-[15px] leading-snug font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-sm">
            {onOpen ? (
              <button
                type="button"
                onClick={onOpen}
                className="line-clamp-2 text-left hover:underline underline-offset-4"
              >
                {card.title}
              </button>
            ) : (
              <Link
                to="/cards/$cardId"
                params={{ cardId: card.id }}
                className="line-clamp-2 hover:underline underline-offset-4"
              >
                {card.title}
              </Link>
            )}
          </CardTitle>
          <div className="-mt-0.5 -mr-1.5 flex shrink-0 items-center gap-1">
            <AgentAvatar id={card.source_agent} className="size-5 text-[9px]" />
            {menu.mounted ? (
              <React.Suspense fallback={null}>
                <DashboardCardMenu
                  card={card}
                  onOpen={onOpen}
                  onRecalculate={() => statusCheck.mutate({ id: card.id, isDash: true })}
                  onDismiss={() => setDismissing(true)}
                  initialOpen={menu.open}
                />
              </React.Suspense>
            ) : (
              <Button
                size="icon-sm"
                variant="ghost"
                className="text-muted-foreground"
                aria-label="Card actions"
                onMouseEnter={() => void loadCardMenu()}
                onFocus={() => void loadCardMenu()}
                onClick={() => setMenu({ mounted: true, open: true })}
              >
                <MoreHorizontalIcon />
              </Button>
            )}
          </div>
        </div>

        {/* Row 2: Tidy chips row (full width, wraps cleanly) */}
        <div className="flex flex-wrap items-center gap-1.5">
          {stale ? (
            <button
              type="button"
              onClick={() => statusCheck.mutate({ id: card.id, isDash: true })}
              className="inline-flex h-5 items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 text-[11px] font-medium text-warning hover:bg-warning/15"
            >
              <HourglassIcon className="size-3" />
              Stale · {relative(card.updated_at).replace(" ago", "")}
            </button>
          ) : (
            <Badge variant="secondary" className="h-5 gap-1 px-2 text-[11px] font-normal text-muted-foreground">
              <ClockIcon className="size-3" />
              {relative(card.updated_at)}
            </Badge>
          )}
          <ExpiredChip card={card} className="h-5 px-1.5 text-[11px]" />
          <BlockedChip card={card} className="h-5 px-1.5 text-[11px]" />
          <EventChip card={card} className="h-5 px-1.5 text-[11px]" />
          <DeadlineChip card={card} className="h-5 px-1.5 text-[11px]" />
          <CardQueuedBadge cardId={card.id} />
        </div>

        {/* Row 3: Short display summary (clamped to 2 lines max) */}
        {face.shortSummary && (
          <CardDescription className="line-clamp-2 text-[13px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">
            <MarkdownLite body={face.shortSummary} />
          </CardDescription>
        )}
      </div>

      {hasFaceBlocks && (
        <CardContent className="flex min-h-0 min-w-0 flex-1 flex-col px-4 py-3 sm:px-5 sm:py-4">
          <Blocks
            blocks={face.faceBlocks}
            className="min-h-0 flex-1 gap-3.5 sm:gap-4"
            context={{
              cardId: card.id,
              sourceAgent: card.source_agent,
              attachments: card.attachments,
              options: card.questions.flatMap((q) => q.options),
              disabled: card.status !== "open",
              frozen,
              blockSubmissions: card.block_submissions,
              onSubmitBlock: (blockId, body) => submitBlock.mutateAsync({ id: card.id, blockId, body }),
              onPickOption: (optionId, value) => {
                const q = card.questions.find((qq) => qq.options.some((o) => o.id === optionId))
                const o = q?.options.find((oo) => oo.id === optionId)
                // Dashboard cards carry at most one question; multi-question
                // cards answer in the inbox/detail stepper.
                if (q && o && card.questions.length === 1)
                  respond.mutate({ id: card.id, answers: [{ questionId: q.id, prompt: q.prompt, optionId: o.id, optionLabel: o.label, value }] })
              },
            }}
          />
        </CardContent>
      )}

      {showFooter && (
        <div
          className={cn(
            "mt-auto flex items-center justify-between gap-2.5 bg-muted/25 px-4 py-2 text-xs text-muted-foreground sm:px-5 sm:py-2.5",
            hasFaceBlocks && "border-t border-border/50",
          )}
        >
          {showChangeNote ? (
            <p className="min-w-0 flex-1 truncate">
              <span className="font-medium text-foreground/80">Latest:</span> {card.change_note}
            </p>
          ) : (
            <span />
          )}
          {face.hiddenDetailCount > 0 &&
            (onOpen ? (
              <button
                type="button"
                onClick={onOpen}
                className="inline-flex shrink-0 items-center gap-0.5 font-medium text-foreground/75 transition-colors hover:text-foreground"
              >
                <span>
                  {face.hiddenDetailCount} {face.hiddenDetailCount === 1 ? "detail" : "details"}
                </span>
                <ChevronRightIcon className="size-3.5" />
              </button>
            ) : (
              <Link
                to="/cards/$cardId"
                params={{ cardId: card.id }}
                className="inline-flex shrink-0 items-center gap-0.5 font-medium text-foreground/75 transition-colors hover:text-foreground"
              >
                <span>
                  {face.hiddenDetailCount} {face.hiddenDetailCount === 1 ? "detail" : "details"}
                </span>
                <ChevronRightIcon className="size-3.5" />
              </Link>
            ))}
        </div>
      )}

      <DismissDialog card={card} open={dismissing} onOpenChange={setDismissing} />
    </UiCard>
  )
}
