import type { Card } from "@/lib/types"
import { CardDetailContent } from "@/components/card/card-detail"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"

export function CardDrawer({
  card,
  onClose,
}: {
  card: Card | null
  onClose: () => void
}) {
  return (
    <Sheet open={!!card} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-2xl">
        {card && (
          <>
            <SheetTitle className="sr-only">{card.title}</SheetTitle>
            <SheetDescription className="sr-only">{card.summary}</SheetDescription>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
              <CardDetailContent card={card} variant="drawer" onClose={onClose} />
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
