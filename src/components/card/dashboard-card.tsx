import * as React from "react"
import { Link } from "@tanstack/react-router"
import { ClockIcon, HourglassIcon, MoreHorizontalIcon } from "lucide-react"
import type { Card } from "@/lib/types"
import { relative, isStale } from "@/lib/format"
import { useCheckStatus, useRespond } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { Blocks } from "@/components/blocks/blocks"
import { Card as UiCard, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DismissDialog, preloadDialogs } from "./lazy-dialogs"
import { preloadCardDrawer } from "./card-drawer"
import { AgentAvatar, DeadlineChip, EventChip } from "./meta"

const loadCardMenu = () => import("./dashboard-card-menu")
const DashboardCardMenu = React.lazy(() => loadCardMenu().then((m) => ({ default: m.DashboardCardMenu })))

export function DashboardCard({ card, className, onOpen }: { card: Card; className?: string; onOpen?: () => void }) {
  const statusCheck = useCheckStatus()
  const respond = useRespond()
  const [dismissing, setDismissing] = React.useState(false)
  const [menu, setMenu] = React.useState<{ mounted: boolean; open: boolean }>({ mounted: false, open: false })
  const stale = isStale(card.updated_at)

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
      <CardHeader className="gap-1.5 border-b border-border/50 px-5 pt-4 pb-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-sm font-semibold tracking-tight">
            {onOpen ? (
              <button onClick={onOpen} className="text-left hover:underline underline-offset-4">
                {card.title}
              </button>
            ) : (
              <Link to="/cards/$cardId" params={{ cardId: card.id }} className="hover:underline underline-offset-4">
                {card.title}
              </Link>
            )}
          </CardTitle>
          {stale ? (
            <button
              onClick={() => statusCheck.mutate({ id: card.id, isDash: true })}
              className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning hover:bg-warning/15"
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
        </div>
        {((card.events?.length ?? 0) > 0 || card.deadline) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <EventChip card={card} />
            <DeadlineChip card={card} />
          </div>
        )}
        <CardDescription className="text-[13px] leading-snug">{card.summary}</CardDescription>
        <CardAction>
          <div className="flex items-center gap-1">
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
                className="-mr-2 text-muted-foreground"
                aria-label="Card actions"
                onMouseEnter={() => void loadCardMenu()}
                onFocus={() => void loadCardMenu()}
                onClick={() => setMenu({ mounted: true, open: true })}
              >
                <MoreHorizontalIcon />
              </Button>
            )}
          </div>
        </CardAction>
      </CardHeader>
      <CardContent className="flex min-h-0 min-w-0 flex-1 flex-col px-5 py-4">
        <Blocks
          blocks={card.components}
          className="min-h-0 flex-1"
          context={{
            cardId: card.id,
            sourceAgent: card.source_agent,
            attachments: card.attachments,
            options: card.questions.flatMap((q) => q.options),
            disabled: card.status !== "open",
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
      {card.change_note && !stale && (
        <div className="border-t border-border/50 bg-muted/25 px-5 py-2.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground/80">Latest:</span> {card.change_note}
        </div>
      )}
      <DismissDialog card={card} open={dismissing} onOpenChange={setDismissing} />
    </UiCard>
  )
}
