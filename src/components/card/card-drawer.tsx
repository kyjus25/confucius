// Lightweight drawer shell: the sheet + card detail chunk loads
// on first open (or on hover intent via preloadCardDrawer), never
// in the initial bundle. Once opened it stays mounted so the close
// animation and reopening are instant.

import * as React from "react"
import { useRouterState } from "@tanstack/react-router"
import { useCards } from "@/lib/queries"
import type { Card } from "@/lib/types"

const load = () => import("./card-drawer-content")
const CardDrawerLazy = React.lazy(() => load().then((m) => ({ default: m.CardDrawerContent })))

/** Fetch the drawer chunk ahead of need (hover/focus intent). */
export function preloadCardDrawer() {
  void load()
}

interface CardDrawerContextValue {
  openCard: (id: string) => void
  closeCard: () => void
  activeCardId: string | null
}

const CardDrawerContext = React.createContext<CardDrawerContextValue>({
  openCard: () => {},
  closeCard: () => {},
  activeCardId: null,
})

export function useCardDrawer() {
  return React.useContext(CardDrawerContext)
}

export function CardDrawerProvider({ children }: { children: React.ReactNode }) {
  const [drawerId, setDrawerId] = React.useState<string | null>(null)
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const { data: cards } = useCards(Boolean(drawerId))

  React.useEffect(() => {
    setDrawerId(null)
  }, [pathname])

  const openCard = React.useCallback((id: string) => {
    setDrawerId(id)
  }, [])

  const closeCard = React.useCallback(() => {
    setDrawerId(null)
  }, [])

  const value = React.useMemo(
    () => ({ openCard, closeCard, activeCardId: drawerId }),
    [openCard, closeCard, drawerId],
  )

  const card = drawerId ? (cards?.find((c) => c.id === drawerId) ?? null) : null

  return (
    <CardDrawerContext.Provider value={value}>
      {children}
      <CardDrawer card={card} onClose={closeCard} onOpenCard={openCard} />
    </CardDrawerContext.Provider>
  )
}

export function CardDrawer({
  card,
  onClose,
  onOpenCard,
}: {
  card: Card | null
  onClose: () => void
  onOpenCard?: (cardId: string) => void
}) {
  const [everOpened, setEverOpened] = React.useState(!!card)
  if (card && !everOpened) setEverOpened(true)
  React.useEffect(() => {
    if (card) window.dispatchEvent(new Event("confucius:drawer-open"))
  }, [card?.id])
  if (!everOpened) return null
  return (
    <React.Suspense fallback={null}>
      <CardDrawerLazy card={card} onClose={onClose} onOpenCard={onOpenCard} />
    </React.Suspense>
  )
}
