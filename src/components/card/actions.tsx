import * as React from "react"
import { BellOffIcon, CalendarIcon, ChevronDownIcon, PencilLineIcon, RefreshCwIcon, SparklesIcon, XIcon } from "lucide-react"
import { addDays, addHours, format, nextMonday, set } from "date-fns"
import type { Card, Option } from "@/lib/types"
import { useStore } from "@/lib/store"
import { agentName } from "@/lib/agents"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Textarea } from "@/components/ui/textarea"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Calendar } from "@/components/ui/calendar"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Label } from "@/components/ui/label"

// ───────────── Options ─────────────
const CUSTOM_OPTION: Option = { id: "custom", label: "Custom", detail: "Write your own answer", allow_note: true }

export function OptionButtons({ card, layout = "list", onDecided }: { card: Card; layout?: "list" | "inline"; onDecided?: () => void }) {
  const { decide } = useStore()
  const [pending, setPending] = React.useState<Option | null>(null)
  const [noteFor, setNoteFor] = React.useState<Option | null>(null)
  const [note, setNote] = React.useState("")

  const allOptions = React.useMemo(() => {
    const hasCustom = card.options.some((o) => o.id === "custom" || o.id === "other")
    return hasCustom ? card.options : [...card.options, CUSTOM_OPTION]
  }, [card.options])

  const pick = (o: Option) => {
    if (o.allow_note) {
      setNoteFor((cur) => (cur?.id === o.id ? null : o))
      return
    }
    if (o.confirm || o.destructive) {
      setPending(o)
      return
    }
    commit(o)
  }
  const commit = (o: Option) => {
    decide(card.id, o.id, note.trim() || undefined)
    setPending(null)
    setNoteFor(null)
    setNote("")
    onDecided?.()
  }

  React.useEffect(() => {
    const h = (e: Event) => {
      const idx = (e as CustomEvent<{ id: string; index: number }>).detail
      if (idx.id !== card.id) return
      const o = allOptions[idx.index]
      if (o) pick(o)
    }
    window.addEventListener("confucius:pick", h)
    return () => window.removeEventListener("confucius:pick", h)
  })

  return (
    <div className="space-y-3">
      {layout === "list" ? (
        <div className="grid gap-2">
          {allOptions.map((o, i) => (
            <button
              key={o.id}
              onClick={() => pick(o)}
              className={cn(
                "group relative flex w-full items-center gap-3 rounded-lg border bg-card px-3.5 py-3 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                o.recommended ? "border-primary/40 bg-primary/[0.04] hover:bg-primary/[0.08]" : "hover:bg-muted/60",
                o.destructive && "hover:border-destructive/40",
                noteFor?.id === o.id && "border-primary/50 ring-[3px] ring-ring/30",
              )}
            >
              <Kbd className={cn("shrink-0", o.recommended && "bg-primary text-primary-foreground")}>{i + 1}</Kbd>
              <span className="min-w-0 flex-1">
                <span className={cn("flex items-center gap-2 text-sm font-medium", o.destructive && "text-destructive")}>
                  {o.id === "custom" && <PencilLineIcon className="size-3.5 text-muted-foreground" />}
                  {o.label}
                  {o.recommended && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                      <SparklesIcon className="size-3" />
                      Recommended
                    </span>
                  )}
                </span>
                {o.detail && <span className="block text-xs text-muted-foreground">{o.detail}</span>}
              </span>
              {(o.confirm || o.destructive) && <span className="text-[11px] text-muted-foreground">Confirms</span>}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {allOptions.map((o, i) => (
            <Button
              key={o.id}
              size="sm"
              variant={o.recommended ? "default" : noteFor?.id === o.id ? "secondary" : "outline"}
              className={cn(o.destructive && "text-destructive hover:text-destructive")}
              onClick={() => pick(o)}
            >
              {o.recommended && <SparklesIcon />}
              {o.id === "custom" && <PencilLineIcon className="size-3.5" />}
              {o.label}
              <Kbd className={cn("ml-0.5 h-4 min-w-4 text-[10px]", o.recommended ? "bg-primary-foreground/20 text-primary-foreground" : "")}>{i + 1}</Kbd>
            </Button>
          ))}
        </div>
      )}

      {noteFor && (
        <div className="space-y-2 rounded-lg border bg-background p-3">
          <Label htmlFor={`note-${card.id}`} className="text-xs text-muted-foreground">
            {noteFor.id === "custom" ? `Custom answer for ${agentName(card.source_agent)}` : `Details for “${noteFor.label}”`}
          </Label>
          <Textarea
            id={`note-${card.id}`}
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && note.trim()) {
                e.preventDefault()
                if (noteFor.confirm || noteFor.destructive) setPending(noteFor)
                else commit(noteFor)
              }
            }}
            placeholder={`Tell ${agentName(card.source_agent)} what you want to do…`}
            className="min-h-16 resize-none bg-background"
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => { setNoteFor(null); setNote("") }}>
              Cancel
            </Button>
            <Button size="sm" disabled={!note.trim()} onClick={() => (noteFor.confirm || noteFor.destructive ? setPending(noteFor) : commit(noteFor))}>
              {noteFor.id === "custom" ? "Send answer" : `Send ${noteFor.label}`}
            </Button>
          </div>
        </div>
      )}

      <AlertDialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pending?.destructive ? `${pending?.label}?` : `Confirm: ${pending?.label}`}</AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.detail ? `${pending.detail}. ` : ""}
              {agentName(card.source_agent)} will act on this as soon as it wakes up. Confucius records your intent; the agent still runs its own checks before anything irreversible.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {note && <p className="rounded-md bg-muted px-3 py-2 text-sm">“{note}”</p>}
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction
              className={cn(pending?.destructive && "bg-destructive text-white hover:bg-destructive/90")}
              onClick={() => pending && commit(pending)}
            >
              {pending?.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ───────────── Snooze ─────────────
export function snoozePresets() {
  const now = new Date()
  return [
    { label: "for 1 hour", until: addHours(now, 1) },
    { label: "until this evening", until: set(now, { hours: 18, minutes: 0 }) },
    { label: "until tomorrow morning", until: set(addDays(now, 1), { hours: 8, minutes: 0 }) },
    { label: "until Monday", until: set(nextMonday(now), { hours: 8, minutes: 0 }) },
    { label: "for a week", until: addDays(now, 7) },
  ]
}

export function SnoozeMenu({ card, size = "sm", variant = "outline" }: { card: Card; size?: "sm" | "default"; variant?: "outline" | "ghost" }) {
  const { snooze } = useStore()
  const [calOpen, setCalOpen] = React.useState(false)
  const [date, setDate] = React.useState<Date | undefined>()
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size={size} variant={variant}>
            <BellOffIcon />
            Snooze
            <ChevronDownIcon className="opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Bring it back…</DropdownMenuLabel>
          {snoozePresets().map((p) => (
            <DropdownMenuItem key={p.label} onClick={() => snooze(card.id, p.until.toISOString(), p.label)}>
              <span className="first-letter:uppercase">{p.label.replace(/^(for|until) /, "")}</span>
              <DropdownMenuShortcut>{format(p.until, "EEE h:mma").toLowerCase()}</DropdownMenuShortcut>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setCalOpen(true)}>
            <CalendarIcon />
            Pick a date…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={calOpen} onOpenChange={setCalOpen}>
        <DialogContent className="w-auto max-w-fit">
          <DialogHeader>
            <DialogTitle>Snooze until</DialogTitle>
            <DialogDescription>The card comes back at 8 AM that day.</DialogDescription>
          </DialogHeader>
          <Calendar mode="single" selected={date} onSelect={setDate} disabled={{ before: new Date() }} className="mx-auto rounded-lg border" />
          <DialogFooter>
            <Button
              disabled={!date}
              onClick={() => {
                if (!date) return
                snooze(card.id, set(date, { hours: 8 }).toISOString(), `until ${format(date, "EEE, MMM d")}`)
                setCalOpen(false)
              }}
            >
              Snooze{date ? ` until ${format(date, "MMM d")}` : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

// ───────────── Dismiss (asks why) ─────────────
const reasons = {
  default: ["Not relevant to me", "Already handled it", "Wrong information", "Don't show me this kind of thing"],
  dashboard: ["Don't need this metric anymore", "Update it less often", "Numbers look wrong", "Move it off my home page"],
}

export function DismissDialog({ card, open, onOpenChange, onDone }: { card: Card; open: boolean; onOpenChange: (o: boolean) => void; onDone?: () => void }) {
  const { dismiss } = useStore()
  const [reason, setReason] = React.useState<string>("")
  const [detail, setDetail] = React.useState("")
  const list = card.kind === "dashboard" ? reasons.dashboard : reasons.default
  const final = [reason, detail.trim()].filter(Boolean).join(" — ")
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Why dismiss this?</DialogTitle>
          <DialogDescription>
            {agentName(card.source_agent)} is told you chose to ignore it, plus your reason — that's how it learns what to stop sending.
          </DialogDescription>
        </DialogHeader>
        <ToggleGroup type="single" value={reason} onValueChange={setReason} className="grid w-full grid-cols-1 gap-1.5 sm:grid-cols-2" variant="outline">
          {list.map((r) => (
            <ToggleGroupItem key={r} value={r} className="h-auto justify-start rounded-md! border! px-3 py-2 text-left text-xs whitespace-normal data-[state=on]:border-primary/50! data-[state=on]:bg-primary/8 data-[state=on]:text-foreground">
              {r}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Textarea value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="Anything else? (optional)" className="min-h-16 resize-none" />
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Keep it
          </Button>
          <Button
            disabled={!final}
            onClick={() => {
              dismiss(card.id, final)
              onOpenChange(false)
              setReason("")
              setDetail("")
              onDone?.()
            }}
          >
            Dismiss and tell {agentName(card.source_agent)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function DismissButton({ card, size = "sm", variant = "ghost", onDone, iconOnly }: { card: Card; size?: "sm" | "default"; variant?: "ghost" | "outline"; onDone?: () => void; iconOnly?: boolean }) {
  const [open, setOpen] = React.useState(false)
  React.useEffect(() => {
    const h = (e: Event) => (e as CustomEvent<string>).detail === card.id && setOpen(true)
    window.addEventListener("confucius:dismiss", h)
    return () => window.removeEventListener("confucius:dismiss", h)
  }, [card.id])
  return (
    <>
      {iconOnly ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant={variant} onClick={() => setOpen(true)} aria-label="Dismiss">
              <XIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Dismiss</TooltipContent>
        </Tooltip>
      ) : (
        <Button size={size} variant={variant} onClick={() => setOpen(true)}>
          <XIcon />
          Dismiss
        </Button>
      )}
      <DismissDialog card={card} open={open} onOpenChange={setOpen} onDone={onDone} />
    </>
  )
}

export function StatusCheckButton({ card, size = "sm", variant = "ghost", label }: { card: Card; size?: "sm" | "default"; variant?: "ghost" | "outline"; label?: string }) {
  const { statusCheck } = useStore()
  const isDash = card.kind === "dashboard"
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size={size} variant={variant} onClick={() => statusCheck(card.id)}>
          <RefreshCwIcon />
          {label ?? (isDash ? "Recalculate" : "Check status")}
        </Button>
      </TooltipTrigger>
      <TooltipContent className="max-w-56">
        {isDash
          ? `Ask ${agentName(card.source_agent)} to refresh these numbers now.`
          : `Something changed? ${agentName(card.source_agent)} re-verifies and updates or withdraws the card.`}
      </TooltipContent>
    </Tooltip>
  )
}
