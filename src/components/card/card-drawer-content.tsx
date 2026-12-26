// The drawer itself (Radix sheet + full card detail), split into
// its own chunk behind card-drawer.tsx: fetched on first open, or
// earlier on hover intent over a card row/card.

import type { Card } from "@/lib/types"
import { deriveDisplaySummary } from "@/lib/card-summary"
import { CardDetailContent } from "@/components/card/card-detail"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"

export function CardDrawerContent({
  card,
  onClose,
  onOpenCard,
}: {
  card: Card | null
  onClose: () => void
  onOpenCard?: (cardId: string) => void
}) {
  return (
    <Sheet open={!!card} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="w-full gap-0 p-0 sm:max-w-[40rem]"
      >
        {card && (
          <>
            <SheetTitle className="sr-only">{card.title}</SheetTitle>
            <SheetDescription className="sr-only">{deriveDisplaySummary(card.summary).short}</SheetDescription>
            <CardDetailContent
              key={card.id}
              card={card}
              variant="drawer"
              onClose={onClose}
              onOpenCard={onOpenCard}
            />
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
