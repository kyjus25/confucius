// The drawer itself (Radix sheet + full ticket detail), split into
// its own chunk behind ticket-drawer.tsx: fetched on first open, or
// earlier on hover intent over a ticket row/card.

import type { Ticket } from "@/lib/types"
import { TicketDetailContent } from "@/components/ticket/ticket-detail"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"

export function TicketDrawerContent({
  ticket,
  onClose,
}: {
  ticket: Ticket | null
  onClose: () => void
}) {
  return (
    <Sheet open={!!ticket} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-2xl">
        {ticket && (
          <>
            <SheetTitle className="sr-only">{ticket.title}</SheetTitle>
            <SheetDescription className="sr-only">{ticket.summary}</SheetDescription>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
              <TicketDetailContent ticket={ticket} variant="drawer" onClose={onClose} />
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
