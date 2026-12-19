// Heavy overlay dialogs, split into their own chunk: nothing here is
// fetched until a dialog first opens (see lazy-dialogs.tsx). Radix
// dialog/alert-dialog, the calendar picker, and date-fns formatting
// all live behind that boundary.

import * as React from "react"
import { format, set } from "date-fns"
import type { AgentId, Answer, Ticket, Option } from "@/lib/types"
import { useDismiss, useSnooze } from "@/lib/queries"
import { agentName } from "@/lib/agents"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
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
import { Calendar } from "@/components/ui/calendar"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

/** A picked option awaiting confirmation. `value` carries the note (note-style
 * options) or the typed value (options with `input`) when there is one. */
export interface PendingPick {
  option: Option
  value?: string
}

/** Shared confirm dialog for every option pick: rendered by OptionButtons
 * for button picks and by the comparison block for in-block picks, so no
 * irreversible pick ever commits unconfirmed. */
export function ConfirmPickDialog({
  agent,
  pending,
  onCancel,
  onConfirm,
}: {
  agent: AgentId
  pending: PendingPick | null
  onCancel: () => void
  onConfirm: (p: PendingPick) => void
}) {
  return (
    <AlertDialog open={!!pending} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{pending?.option.destructive ? `${pending?.option.label}?` : `Confirm: ${pending?.option.label}`}</AlertDialogTitle>
          <AlertDialogDescription>
            {pending?.option.detail ? `${pending.option.detail}. ` : ""}
            {agentName(agent)} will act on this as soon as it wakes up.
          </AlertDialogDescription>
          <p className="text-sm text-muted-foreground">
            Intent recorded here. Agent checks before anything irreversible.
          </p>
        </AlertDialogHeader>
        {pending?.value && <p className="rounded-md bg-muted px-3 py-2 text-sm">“{pending.value}”</p>}
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction
            className={cn(pending?.option.destructive && "bg-destructive text-white hover:bg-destructive/90")}
            onClick={() => pending && onConfirm(pending)}
          >
            {pending?.option.label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** The ONE confirm at the end of a multi-question stepper: all answers
 * listed, two-paragraph body, submitted together. */
export function ConfirmAnswersDialog({
  agent,
  answers,
  onCancel,
  onConfirm,
}: {
  agent: AgentId
  answers: Answer[] | null
  onCancel: () => void
  onConfirm: (answers: Answer[]) => void
}) {
  return (
    <AlertDialog open={!!answers} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Send {answers?.length} answers?</AlertDialogTitle>
          <AlertDialogDescription>{agentName(agent)} will act on these as soon as it wakes up.</AlertDialogDescription>
          <p className="text-sm text-muted-foreground">
            Intent recorded here. Agent checks before anything irreversible.
          </p>
        </AlertDialogHeader>
        <ul className="space-y-2 rounded-md bg-muted px-3 py-2.5 text-sm">
          {answers?.map((a) => (
            <li key={a.questionId}>
              <span className="block text-xs text-muted-foreground">{a.prompt}</span>
              <span className="font-medium">{a.optionId === "custom" && a.value ? a.value : a.value ? `${a.optionLabel}: ${a.value}` : a.optionLabel}</span>
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction onClick={() => answers && onConfirm(answers)}>Send answers</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Snooze-to-a-date: calendar picker dialog behind "Pick a date…". */
export function SnoozeCalendarDialog({
  ticket,
  open,
  onOpenChange,
}: {
  ticket: Ticket
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const snooze = useSnooze()
  const [date, setDate] = React.useState<Date | undefined>()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-auto max-w-fit">
        <DialogHeader>
          <DialogTitle>Snooze until</DialogTitle>
          <DialogDescription>Returns at 8 AM.</DialogDescription>
        </DialogHeader>
        <Calendar mode="single" selected={date} onSelect={setDate} disabled={{ before: new Date() }} className="mx-auto rounded-lg border" />
        <DialogFooter>
          <Button
            disabled={!date}
            onClick={() => {
              if (!date) return
              snooze.mutate({ id: ticket.id, until: set(date, { hours: 8 }).toISOString(), label: `until ${format(date, "EEE, MMM d")}` })
              onOpenChange(false)
            }}
          >
            Snooze{date ? ` until ${format(date, "MMM d")}` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ───────────── Dismiss (asks why) ─────────────
const reasons = {
  default: ["Not relevant to me", "Already handled it", "Wrong information", "Not this kind"],
  dashboard: ["Don't need this metric anymore", "Update it less often", "Numbers look wrong", "Move it off my home page"],
}

export function DismissDialog({ ticket, open, onOpenChange, onDone }: { ticket: Ticket; open: boolean; onOpenChange: (o: boolean) => void; onDone?: () => void }) {
  const dismiss = useDismiss()
  const [reason, setReason] = React.useState<string>("")
  const [detail, setDetail] = React.useState("")
  const [confirming, setConfirming] = React.useState(false)
  const list = ticket.kind === "dashboard" ? reasons.dashboard : reasons.default
  const final = [reason, detail.trim()].filter(Boolean).join(": ")
  const doDismiss = () => {
    dismiss.mutate({ id: ticket.id, reason: final })
    setConfirming(false)
    onOpenChange(false)
    setReason("")
    setDetail("")
    onDone?.()
  }
  return (
    <>
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setConfirming(false)
        onOpenChange(o)
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Why dismiss this?</DialogTitle>
          <DialogDescription>Reason goes to {agentName(ticket.source_agent)}.</DialogDescription>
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
          <Button disabled={!final} onClick={() => setConfirming(true)}>
            Dismiss
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <AlertDialog open={confirming} onOpenChange={setConfirming}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Dismiss this ticket?</AlertDialogTitle>
          <AlertDialogDescription>Closes the ticket. Can't be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        {final && <p className="rounded-md bg-muted px-3 py-2 text-sm">“{final}”</p>}
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={doDismiss}>
            Dismiss
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  )
}
