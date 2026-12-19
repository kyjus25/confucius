// Lightweight drawer shell: the sheet + card detail chunk loads
// on first open (or on hover intent via preloadCardDrawer), never
// in the initial bundle. Once opened it stays mounted so the close
// animation and reopening are instant.

import * as React from "react"
import type { Card } from "@/lib/types"

const load = () => import("./card-drawer-content")
const CardDrawerLazy = React.lazy(() => load().then((m) => ({ default: m.CardDrawerContent })))

/** Fetch the drawer chunk ahead of need (hover/focus intent). */
export function preloadCardDrawer() {
  void load()
}

export function CardDrawer({
  card,
  onClose,
}: {
  card: Card | null
  onClose: () => void
}) {
  const [everOpened, setEverOpened] = React.useState(!!card)
  if (card && !everOpened) setEverOpened(true)
  React.useEffect(() => {
    if (card) window.dispatchEvent(new Event("confucius:drawer-open"))
  }, [card?.id])
  if (!everOpened) return null
  return (
    <React.Suspense fallback={null}>
      <CardDrawerLazy card={card} onClose={onClose} />
    </React.Suspense>
  )
}
