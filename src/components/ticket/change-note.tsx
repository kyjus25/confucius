import type { Ticket } from "@/lib/types"
import { cn } from "@/lib/utils"
import { relative } from "@/lib/format"

export function ChangeNote({ ticket, className }: { ticket: Ticket; className?: string }) {
  if (!ticket.change_note || ticket.updated_at === ticket.created_at) return null
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs text-primary", className)}>
      <span className="size-1.5 rounded-full bg-primary" />
      Updated {relative(ticket.updated_at)}: {ticket.change_note}
    </span>
  )
}
