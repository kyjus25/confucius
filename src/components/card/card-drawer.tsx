// Lightweight drawer shell: the sheet + card detail chunk loads
// on first open (or on hover intent via preloadCardDrawer), never
// in the initial bundle. Once opened it stays mounted so the close
// animation and reopening are instant.

import * as React from "react"
import { useRouterState } from "@tanstack/react-router"
import { XIcon } from "lucide-react"
import { useCards } from "@/lib/queries"
import type { Card } from "@/lib/types"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { LazySheetShell } from "@/components/lazy-shell"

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

export function CardDrawerLoadingShell({
  card,
  onClose,
}: {
  card: Pick<Card, "title">
  onClose: () => void
}) {
  return (
    <LazySheetShell
      side="right"
      ariaLabel={card.title}
      onClose={onClose}
      className="w-full gap-0 p-0 sm:max-w-[40rem]"
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-background/95 px-4 sm:px-5">
          <div className="flex min-w-0 items-center gap-2" aria-hidden>
            <Skeleton className="h-5 w-14 rounded-full" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={onClose}
            aria-label="Close drawer"
          >
            <XIcon />
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <header className="space-y-3 px-4 pt-4 pb-3.5 sm:px-6 sm:pt-5 sm:pb-4">
            <h1 className="text-lg leading-snug font-semibold tracking-tight text-pretty [overflow-wrap:anywhere] sm:text-[1.35rem]">
              {card.title}
            </h1>
            <div className="space-y-2" aria-hidden>
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          </header>

          <div className="border-b px-4 sm:px-6">
            <div className="flex h-10 items-center gap-4 text-[13px] sm:gap-5">
              <span className="inline-flex h-full items-center border-b-2 border-foreground font-medium text-foreground">
                Overview
              </span>
              <span className="inline-flex h-full items-center text-muted-foreground">Thread</span>
              <span className="inline-flex h-full items-center text-muted-foreground">Details</span>
            </div>
          </div>

          <div className="space-y-4 px-4 py-4 sm:px-6 sm:py-5" aria-hidden>
            <Skeleton className="h-24 w-full rounded-xl" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </div>
        </div>
      </div>
    </LazySheetShell>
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
    <React.Suspense fallback={card ? <CardDrawerLoadingShell card={card} onClose={onClose} /> : null}>
      <CardDrawerLazy card={card} onClose={onClose} onOpenCard={onOpenCard} />
    </React.Suspense>
  )
}
