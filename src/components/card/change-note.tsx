import type { Card } from "@/lib/types"
import { cn } from "@/lib/utils"
import { relative } from "@/lib/format"

export function ChangeNote({ card, className }: { card: Card; className?: string }) {
  if (!card.change_note || card.updated_at === card.created_at) return null
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs text-primary", className)}>
      <span className="size-1.5 rounded-full bg-primary" />
      Updated {relative(card.updated_at)}: {card.change_note}
    </span>
  )
}
