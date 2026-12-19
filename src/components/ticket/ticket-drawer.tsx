// Lightweight drawer shell: the sheet + ticket detail chunk loads
// on first open (or on hover intent via preloadTicketDrawer), never
// in the initial bundle. Once opened it stays mounted so the close
// animation and reopening are instant.

import * as React from "react"
import type { Ticket } from "@/lib/types"

const load = () => import("./ticket-drawer-content")
const TicketDrawerLazy = React.lazy(() => load().then((m) => ({ default: m.TicketDrawerContent })))

/** Fetch the drawer chunk ahead of need (hover/focus intent). */
export function preloadTicketDrawer() {
  void load()
}

export function TicketDrawer({
  ticket,
  onClose,
}: {
  ticket: Ticket | null
  onClose: () => void
}) {
  const [everOpened, setEverOpened] = React.useState(!!ticket)
  if (ticket && !everOpened) setEverOpened(true)
  React.useEffect(() => {
    if (ticket) window.dispatchEvent(new Event("confucius:drawer-open"))
  }, [ticket?.id])
  if (!everOpened) return null
  return (
    <React.Suspense fallback={null}>
      <TicketDrawerLazy ticket={ticket} onClose={onClose} />
    </React.Suspense>
  )
}
