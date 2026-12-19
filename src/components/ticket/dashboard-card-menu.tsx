// Dashboard-card overflow menu (Radix dropdown), split into its own
// chunk: fetched on hover/focus/click of the card's menu button,
// not on first load. Placeholder lives in dashboard-card.tsx.

import * as React from "react"
import { Link } from "@tanstack/react-router"
import { MaximizeIcon, MoreHorizontalIcon, RefreshCwIcon, XIcon } from "lucide-react"
import type { Ticket } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

export function DashboardCardMenu({
  ticket,
  onOpen,
  onRecalculate,
  onDismiss,
  initialOpen = false,
}: {
  ticket: Ticket
  onOpen?: () => void
  onRecalculate: () => void
  onDismiss: () => void
  initialOpen?: boolean
}) {
  const [open, setOpen] = React.useState(initialOpen)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button size="icon-sm" variant="ghost" className="-mr-2 text-muted-foreground" aria-label="Ticket actions">
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onOpen ? (
          <DropdownMenuItem onClick={onOpen}>
            <MaximizeIcon />
            Open ticket
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem asChild>
            <Link to="/tickets/$ticketId" params={{ ticketId: ticket.id }}>
              <MaximizeIcon />
              Open ticket
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={onRecalculate}>
          <RefreshCwIcon />
          Ask {agentName(ticket.source_agent)} to recalculate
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
