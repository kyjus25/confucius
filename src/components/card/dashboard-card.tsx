import * as React from "react"
import { Link } from "@tanstack/react-router"
import { ClockIcon, HourglassIcon, MaximizeIcon, MoreHorizontalIcon, RefreshCwIcon, XIcon } from "lucide-react"
import type { Card as CardT } from "@/lib/types"
import { relative, isStale } from "@/lib/format"
import { useStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import { Blocks } from "@/components/blocks/blocks"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { DismissDialog } from "./actions"
import { AgentAvatar } from "./meta"
import { agentName } from "@/lib/agents"

export function DashboardCard({ card, className }: { card: CardT; className?: string }) {
  const { statusCheck } = useStore()
  const [dismissing, setDismissing] = React.useState(false)
  const stale = isStale(card.updated_at)

  return (
    <Card className={cn("gap-4 py-5 shadow-none", className)}>
      <CardHeader className="px-5">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-[0.95rem]">
            <Link to="/cards/$cardId" params={{ cardId: card.id }} className="hover:underline underline-offset-4">
              {card.title}
            </Link>
          </CardTitle>
          {stale ? (
            <button
              onClick={() => statusCheck(card.id)}
              className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning hover:bg-warning/15"
            >
              <HourglassIcon className="size-3" />
              Stale · {relative(card.updated_at).replace(" ago", "")}
            </button>
          ) : (
            <Badge variant="secondary" className="gap-1 px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
              <ClockIcon className="size-3" />
              Updated {relative(card.updated_at)}
            </Badge>
          )}
        </div>
        <CardDescription className="text-[13px]">{card.summary}</CardDescription>
        <CardAction>
          <div className="flex items-center gap-1">
            <AgentAvatar id={card.source_agent} className="size-5 text-[9px]" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon-sm" variant="ghost" className="-mr-2 text-muted-foreground" aria-label="Card actions">
                  <MoreHorizontalIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <Link to="/cards/$cardId" params={{ cardId: card.id }}>
                    <MaximizeIcon />
                    Open card
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => statusCheck(card.id)}>
                  <RefreshCwIcon />
                  Ask {agentName(card.source_agent)} to recalculate
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => setDismissing(true)}>
                  <XIcon />
                  Dismiss…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </CardAction>
      </CardHeader>
      <CardContent className="flex-1 px-5">
        <Blocks blocks={card.components} />
      </CardContent>
      {card.change_note && !stale && (
        <div className="px-5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground/80">Latest:</span> {card.change_note}
        </div>
      )}
      <DismissDialog card={card} open={dismissing} onOpenChange={setDismissing} />
    </Card>
  )
}
