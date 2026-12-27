// Dashboard-card overflow menu (Radix dropdown), split into its own
// chunk: fetched on hover/focus/click of the card's menu button,
// not on first load. Placeholder lives in dashboard-card.tsx.

import * as React from "react"
import { Link } from "@tanstack/react-router"
import { MaximizeIcon, MoreHorizontalIcon, RefreshCwIcon, XIcon } from "lucide-react"
import type { Card } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

export function DashboardCardMenu({
  card,
  onOpen,
  onRecalculate,
  onDismiss,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  initialOpen = false,
}: {
  card: Card
  onOpen?: () => void
  onRecalculate: () => void
  onDismiss: () => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  initialOpen?: boolean
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(initialOpen)
  const open = controlledOpen ?? uncontrolledOpen
  const setOpen = controlledOnOpenChange ?? setUncontrolledOpen
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          className="text-muted-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground"
          aria-label="Card actions"
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onOpen ? (
          <DropdownMenuItem onClick={onOpen}>
            <MaximizeIcon />
            Open card
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem asChild>
            <Link to="/cards/$cardId" params={{ cardId: card.id }}>
              <MaximizeIcon />
              Open card
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={onRecalculate}>
          <RefreshCwIcon />
          Ask {agentName(card.source_agent)} to recalculate
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onDismiss}>
          <XIcon />
          Dismiss…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
