import * as React from "react"
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, BellOffIcon, CalendarIcon, ChevronDownIcon, InfoIcon, PencilLineIcon, RefreshCwIcon, SparklesIcon, XIcon } from "lucide-react"
import { addDays, addHours, format, nextMonday, set } from "date-fns"
import type { AgentId, Answer, Ticket, Option, Question } from "@/lib/types"
import { useCheckStatus, useDismiss, useMarkDone, useRespond, useRetryDelivery, useSimulateFollowUp, useSnooze } from "@/lib/queries"
import { agentName } from "@/lib/agents"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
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
import { Badge } from "@/components/ui/badge"
import { DeliveryBadge } from "./meta"

// ───────────── Options / question stepper ─────────────
/** UI-owned free-form option, always appended per question: agents never
 * supply their own free-text / request-changes option (they're told Custom
 * is always provided), so any agent-sent equivalent is dropped below. */
const CUSTOM_OPTION: Option = { id: "custom", label: "Custom", detail: "Write your own answer", allow_note: true }

function isAgentFreeTextOption(o: Option) {
  const id = o.id.trim().toLowerCase()
  const label = o.label.trim().toLowerCase()
  return id === "custom" || id === "other" || id === "changes" || label === "custom" || label === "something else" || label === "request changes"
}

export function optionsForQuestion(q: Question): Option[] {
  return [...q.options.filter((o) => !isAgentFreeTextOption(o)), CUSTOM_OPTION]
}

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
function ConfirmAnswersDialog({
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

/**
 * Answers a ticket's questions. One question renders as a single decision
 * (confirm on pick, as before). Multiple render as a stepper: answer
 * advances, back/edit earlier answers, final review, ONE confirm at the
 * end delivering all answers together. Submitting moves the ticket to
 * Responded: it does not close (the agent marks Done, or asks more).
 */
export function OptionButtons({
  ticket,
  layout = "list",
  onResponded,
  onSubmit,
}: {
  ticket: Ticket
  layout?: "list" | "inline"
  onResponded?: () => void
  /** Demo override (component showcase): receive answers instead of store. */
  onSubmit?: (answers: Answer[]) => void
}) {
  const respond = useRespond()
  const questions = ticket.questions
  const multi = questions.length > 1
  const [step, setStep] = React.useState(0)
  const [answers, setAnswers] = React.useState<Record<string, Answer>>({})
  const [pending, setPending] = React.useState<PendingPick | null>(null)
  const [pendingAnswers, setPendingAnswers] = React.useState<Answer[] | null>(null)
  const [noteFor, setNoteFor] = React.useState<Option | null>(null)
  const [note, setNote] = React.useState("")
  const [inputValues, setInputValues] = React.useState<Record<string, string>>({})

  // New ticket / new question round resets the stepper.
  const roundKey = `${ticket.id}:${questions.map((q) => q.id).join(",")}`
  const [seenRound, setSeenRound] = React.useState(roundKey)
  if (seenRound !== roundKey) {
    setSeenRound(roundKey)
    setStep(0)
    setAnswers({})
    setNoteFor(null)
    setNote("")
  }

  const review = multi && step >= questions.length
  const question: Question | undefined = review ? undefined : questions[Math.min(step, questions.length - 1)]
  const allOptions = React.useMemo(() => (question ? optionsForQuestion(question) : []), [question])

  const inputIdFor = (o: Option) => `option-input-${ticket.id}-${question?.id}-${o.id}`
  const inputKeyFor = (o: Option) => `${question?.id}:${o.id}`
  const inputValueFor = (o: Option) => inputValues[inputKeyFor(o)] ?? (o.input?.default != null ? String(o.input.default) : "")

  const commit = (final: Answer[]) => {
    if (onSubmit) onSubmit(final)
    else respond.mutate({ id: ticket.id, answers: final })
    setPending(null)
    setPendingAnswers(null)
    setNoteFor(null)
    setNote("")
    setStep(0)
    setAnswers({})
    onResponded?.()
  }

  const recordAnswer = (q: Question, o: Option, value?: string, alreadyConfirmed = false) => {
    const answer: Answer = { questionId: q.id, prompt: q.prompt, optionId: o.id, optionLabel: o.label, value }
    setNoteFor(null)
    setNote("")
    if (!multi) {
      // Single question: confirm on pick, exactly as before. In-block picks
      // (comparison) already confirmed in the block, so they commit directly.
      if (alreadyConfirmed) commit([answer])
      else setPending({ option: o, value })
      return
    }
    const next = { ...answers, [q.id]: answer }
    setAnswers(next)
    const firstUnanswered = questions.findIndex((qq) => !next[qq.id])
    setStep(firstUnanswered === -1 ? questions.length : firstUnanswered)
  }

  const submitInput = (o: Option) => {
    if (!question) return
    const value = inputValueFor(o).trim()
    if (!value) return
    recordAnswer(question, o, value)
  }

  const renderOptionInput = (o: Option, compact: boolean) => {
    const input = o.input!
    const widen = input.type === "date" || input.type === "time" || input.type === "text"
    return (
      <span className="relative shrink-0">
        <Input
          id={inputIdFor(o)}
          type={input.type}
          min={input.min}
          max={input.max}
          step={input.step}
          placeholder={input.placeholder}
          value={inputValueFor(o)}
          required
          aria-label={o.label}
          onChange={(e) => setInputValues((prev) => ({ ...prev, [inputKeyFor(o)]: e.target.value }))}
          className={cn(
            compact ? (widen ? "h-7 w-36 px-2 text-xs" : "h-7 w-24 px-2 text-xs") : widen ? "w-44" : "w-32 sm:w-36",
            input.unit && (compact ? "pr-8" : "pr-10"),
          )}
        />
        {input.unit && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted-foreground">{input.unit}</span>}
      </span>
    )
  }

  // Every pick is irreversible once submitted, so submission confirms first.
  // In a stepper, picks only record + advance; the single confirm at the end
  // covers all answers. Note-style options capture the note first. Options
  // with an input field focus that field: their pick happens on submit.
  const pick = (o: Option) => {
    if (!question) return
    if (o.input) {
      document.getElementById(inputIdFor(o))?.focus()
      return
    }
    if (o.allow_note) {
      setNoteFor((cur) => (cur?.id === o.id ? null : o))
      return
    }
    recordAnswer(question, o)
  }

  // Keyboard 1–9 picks within the current question.
  React.useEffect(() => {
    const h = (e: Event) => {
      const idx = (e as CustomEvent<{ id: string; index: number }>).detail
      if (idx.id !== ticket.id || review) return
      const o = allOptions[idx.index]
      if (o) pick(o)
    }
    window.addEventListener("confucius:pick", h)
    return () => window.removeEventListener("confucius:pick", h)
  })

  // In-block picks (comparison columns) answer their question in the stepper.
  React.useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; optionId: string; value?: string; confirmed?: boolean }>).detail
      if (d.id !== ticket.id) return
      const q = questions.find((qq) => qq.options.some((o) => o.id === d.optionId))
      const o = q?.options.find((oo) => oo.id === d.optionId)
      if (q && o) recordAnswer(q, o, d.value, d.confirmed)
    }
    window.addEventListener("confucius:answer", h)
    return () => window.removeEventListener("confucius:answer", h)
  })

  if (questions.length === 0) return null
  const selectedId = question ? answers[question.id]?.optionId : undefined

  return (
    <div className="space-y-3">
      {multi && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{review ? "Review your answers" : `Step ${step + 1} of ${questions.length}`}</span>
            <span>{Object.keys(answers).length} of {questions.length} answered</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Object.keys(answers).length} aria-valuemax={questions.length}>
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${(Object.keys(answers).length / questions.length) * 100}%` }}
            />
          </div>
          {Object.keys(answers).length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {questions.map((q, i) =>
                answers[q.id] ? (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => { setStep(i); setNoteFor(null) }}
                    className={cn(
                      "inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors hover:bg-muted",
                      !review && step === i ? "border-primary/50 text-primary" : "text-muted-foreground",
                    )}
                    title={`Edit answer ${i + 1}: ${q.prompt}`}
                  >
                    <CheckIcon className="size-3 shrink-0 text-success" />
                    <span className="truncate">
                      {i + 1}. {answers[q.id].optionId === "custom" && answers[q.id].value ? answers[q.id].value : answers[q.id].optionLabel}
                    </span>
                  </button>
                ) : null,
              )}
            </div>
          )}
        </div>
      )}

      {review ? (
        <div className="space-y-3">
          <ul className="divide-y rounded-lg border">
            {questions.map((q, i) => {
              const a = answers[q.id]
              return (
                <li key={q.id} className="flex items-start gap-3 px-3.5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted-foreground">{q.prompt}</p>
                    <p className="text-sm font-medium">
                      {a ? (a.optionId === "custom" && a.value ? a.value : a.value ? `${a.optionLabel}: ${a.value}` : a.optionLabel) : "-"}
                    </p>
                  </div>
                  <Button size="xs" variant="ghost" onClick={() => setStep(i)}>
                    Edit
                  </Button>
                </li>
              )
            })}
          </ul>
          <div className="flex items-center justify-between gap-2">
            <Button size="sm" variant="ghost" onClick={() => setStep(questions.length - 1)}>
              <ArrowLeftIcon />
              Back
            </Button>
            <Button size="sm" onClick={() => setPendingAnswers(questions.map((q) => answers[q.id]))}>
              Send {questions.length} answers
              <ArrowRightIcon />
            </Button>
          </div>
        </div>
      ) : question ? (
        <>
          <p className="text-[0.95rem] font-semibold text-foreground">{question.prompt}</p>
          {layout === "list" ? (
            <div className="grid gap-2">
              {allOptions.map((o, i) =>
                o.input ? (
                  <div
                    key={o.id}
                    className={cn(
                      "group relative flex w-full flex-wrap items-center gap-3 rounded-lg border bg-card px-3.5 py-3 text-left transition-colors",
                      o.recommended ? "border-primary/40 bg-primary/[0.04]" : "hover:bg-muted/60",
                      o.destructive && "hover:border-destructive/40",
                      selectedId === o.id && "border-primary/60 ring-[3px] ring-ring/30",
                    )}
                  >
                    <Kbd className={cn("shrink-0", o.recommended && "bg-primary text-primary-foreground")}>{i + 1}</Kbd>
                    <div className="min-w-40 flex-1">
                      <span className={cn("flex items-center gap-2 text-sm font-medium", o.destructive && "text-destructive")}>
                        <label htmlFor={inputIdFor(o)} className="cursor-text">
                          {o.label}
                        </label>
                        {o.detail && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                aria-label={`About ${o.label}`}
                                className="shrink-0 rounded-full text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                              >
                                <InfoIcon className="size-3.5" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent className="max-w-56">{o.detail}</TooltipContent>
                          </Tooltip>
                        )}
                        {o.recommended && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                            <SparklesIcon className="size-3" />
                            Recommended
                          </span>
                        )}
                      </span>
                    </div>
                    <form
                      className="flex shrink-0 items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault()
                        submitInput(o)
                      }}
                    >
                      {renderOptionInput(o, false)}
                      <Button type="submit" size="sm" variant={o.destructive ? "destructive" : "default"} disabled={!inputValueFor(o).trim()} aria-label={`Send ${o.label}`}>
                        {multi ? "Next" : "Send"}
                        <ArrowRightIcon />
                      </Button>
                    </form>
                  </div>
                ) : (
                  <button
                    key={o.id}
                    onClick={() => pick(o)}
                    className={cn(
                      "group relative flex w-full items-center gap-3 rounded-lg border bg-card px-3.5 py-3 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                      o.recommended ? "border-primary/40 bg-primary/[0.04] hover:bg-primary/[0.08]" : "hover:bg-muted/60",
                      o.destructive && "hover:border-destructive/40",
                      noteFor?.id === o.id && "border-primary/50 ring-[3px] ring-ring/30",
                      selectedId === o.id && "border-primary/60 ring-[3px] ring-ring/30",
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
                        {selectedId === o.id && <CheckIcon className="size-3.5 text-success" />}
                      </span>
                      {o.detail && <span className="block text-xs text-muted-foreground">{o.detail}</span>}
                    </span>
                  </button>
                ),
              )}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {allOptions.map((o, i) => {
                // Compact layout: detail lives in a tooltip, not inline text
                // (the list layout above keeps detail visible).
                if (o.input) {
                  const chip = (
                    <form
                      key={o.id}
                      onSubmit={(e) => {
                        e.preventDefault()
                        submitInput(o)
                      }}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg border bg-card py-1 pr-1 pl-2.5",
                        o.recommended ? "border-primary/40 bg-primary/[0.04]" : "border-input",
                        o.destructive && "border-destructive/40",
                        selectedId === o.id && "border-primary/60 ring-[3px] ring-ring/30",
                      )}
                    >
                      <label htmlFor={inputIdFor(o)} className={cn("flex cursor-text items-center gap-1.5 text-sm font-medium whitespace-nowrap", o.destructive && "text-destructive")}>
                        {o.recommended && <SparklesIcon className="size-4 text-primary" />}
                        {o.label}
                        <Kbd className={cn("h-4 min-w-4 text-[10px]", o.recommended && "bg-primary text-primary-foreground")}>{i + 1}</Kbd>
                      </label>
                      {renderOptionInput(o, true)}
                      <Button type="submit" size="icon-xs" variant={o.destructive ? "destructive" : "default"} disabled={!inputValueFor(o).trim()} aria-label={`Send ${o.label}`}>
                        <ArrowRightIcon />
                      </Button>
                    </form>
                  )
                  return o.detail ? (
                    <Tooltip key={o.id}>
                      <TooltipTrigger asChild>{chip}</TooltipTrigger>
                      <TooltipContent className="max-w-56">{o.detail}</TooltipContent>
                    </Tooltip>
                  ) : (
                    chip
                  )
                }
                const button = (
                  <Button
                    key={o.id}
                    size="sm"
                    variant={o.recommended || selectedId === o.id ? "default" : noteFor?.id === o.id ? "secondary" : "outline"}
                    className={cn(o.destructive && "text-destructive hover:text-destructive")}
                    onClick={() => pick(o)}
                  >
                    {o.recommended && <SparklesIcon />}
                    {o.id === "custom" && <PencilLineIcon className="size-3.5" />}
                    {o.label}
                    <Kbd className={cn("ml-0.5 h-4 min-w-4 text-[10px]", o.recommended ? "bg-primary-foreground/20 text-primary-foreground" : "")}>{i + 1}</Kbd>
                  </Button>
                )
                return o.detail ? (
                  <Tooltip key={o.id}>
                    <TooltipTrigger asChild>{button}</TooltipTrigger>
                    <TooltipContent className="max-w-56">{o.detail}</TooltipContent>
                  </Tooltip>
                ) : (
                  button
                )
              })}
            </div>
          )}

          {noteFor && (
            <div className="space-y-2 rounded-lg border bg-background p-3">
              <Label htmlFor={`note-${ticket.id}-${question.id}`} className="text-xs text-muted-foreground">
                {noteFor.id === "custom" ? "Custom answer" : `Details for “${noteFor.label}”`}
              </Label>
              <Textarea
                id={`note-${ticket.id}-${question.id}`}
                autoFocus
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && note.trim()) {
                    e.preventDefault()
                    recordAnswer(question, noteFor, note.trim())
                  }
                }}
                placeholder="Your answer…"
                className="min-h-16 resize-none bg-background"
              />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => { setNoteFor(null); setNote("") }}>
                  Cancel
                </Button>
                <Button size="sm" disabled={!note.trim()} onClick={() => recordAnswer(question, noteFor, note.trim())}>
                  {multi ? "Next" : noteFor.id === "custom" ? "Send answer" : `Send ${noteFor.label}`}
                </Button>
              </div>
            </div>
          )}

          {multi && step > 0 && (
            <Button size="sm" variant="ghost" onClick={() => { setStep(step - 1); setNoteFor(null) }}>
              <ArrowLeftIcon />
              Back
            </Button>
          )}
        </>
      ) : null}

      <ConfirmPickDialog
        agent={ticket.source_agent}
        pending={pending}
        onCancel={() => setPending(null)}
        onConfirm={(p) => question && commit([{ questionId: question.id, prompt: question.prompt, optionId: p.option.id, optionLabel: p.option.label, value: p.value }])}
      />
      <ConfirmAnswersDialog agent={ticket.source_agent} answers={pendingAnswers} onCancel={() => setPendingAnswers(null)} onConfirm={commit} />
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

export function SnoozeMenu({ ticket, size = "sm", variant = "outline" }: { ticket: Ticket; size?: "sm" | "default"; variant?: "outline" | "ghost" }) {
  const snooze = useSnooze()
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
            <DropdownMenuItem key={p.label} onClick={() => snooze.mutate({ id: ticket.id, until: p.until.toISOString(), label: p.label })}>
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
            <DialogDescription>Returns at 8 AM.</DialogDescription>
          </DialogHeader>
          <Calendar mode="single" selected={date} onSelect={setDate} disabled={{ before: new Date() }} className="mx-auto rounded-lg border" />
          <DialogFooter>
            <Button
              disabled={!date}
              onClick={() => {
                if (!date) return
                snooze.mutate({ id: ticket.id, until: set(date, { hours: 8 }).toISOString(), label: `until ${format(date, "EEE, MMM d")}` })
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

export function DismissButton({ ticket, size = "sm", variant = "ghost", onDone, iconOnly }: { ticket: Ticket; size?: "sm" | "default"; variant?: "ghost" | "outline"; onDone?: () => void; iconOnly?: boolean }) {
  const [open, setOpen] = React.useState(false)
  React.useEffect(() => {
    const h = (e: Event) => (e as CustomEvent<string>).detail === ticket.id && setOpen(true)
    window.addEventListener("confucius:dismiss", h)
    return () => window.removeEventListener("confucius:dismiss", h)
  }, [ticket.id])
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
      <DismissDialog ticket={ticket} open={open} onOpenChange={setOpen} onDone={onDone} />
    </>
  )
}


// ───────────── Responded ─────────────
export function RespondedPanel({ ticket }: { ticket: Ticket }) {
  const markDone = useMarkDone()
  const simulateFollowUp = useSimulateFollowUp()
  const retryDelivery = useRetryDelivery()
  if (ticket.status !== "responded" && !(ticket.status === "done" && ticket.responses.length > 0)) return null
  return (
    <div className="space-y-3 rounded-xl border border-success/25 bg-success/[0.04] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="gap-1 border-success/30 bg-success/10 text-success">
          <CheckIcon className="size-3" />
          {ticket.status === "done" ? "Done" : "Responded"}
        </Badge>
        {ticket.decision && <DeliveryBadge status={ticket.decision.delivery} attempts={ticket.decision.attempts} className="ml-auto" />}
      </div>
      {ticket.responses.map((r) => (
        <div key={r.id} className="space-y-1">
          <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Round {r.round}</p>
          <ul className="space-y-1 text-sm">
            {r.answers.map((a) => (
              <li key={a.questionId}>
                <span className="text-muted-foreground">{a.prompt} </span>
                <span className="font-medium">{a.optionId === "custom" && a.value ? a.value : a.value ? `${a.optionLabel}: ${a.value}` : a.optionLabel}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {ticket.status === "responded" && (
      <div className="flex flex-wrap items-center gap-2 border-t border-success/15 pt-3">
        <span className="text-[11px] text-muted-foreground">Simulate agent:</span>
        <Button size="xs" variant="outline" onClick={() => simulateFollowUp.mutate({ id: ticket.id })}>
          Follow-up questions
        </Button>
        <Button size="xs" variant="outline" onClick={() => markDone.mutate({ id: ticket.id })}>
          Mark Done
        </Button>
        {ticket.decision && ["retrying", "failed"].includes(ticket.decision.delivery) && (
          <Button size="xs" variant="outline" onClick={() => retryDelivery.mutate({ id: ticket.id })}>
            Retry
          </Button>
        )}
      </div>
      )}
    </div>
  )
}

// Prior answer rounds, shown when a responded ticket re-opens with new questions.
export function EarlierRounds({ ticket }: { ticket: Ticket }) {
  if (ticket.status !== "open" || ticket.responses.length === 0) return null
  return (
    <div className="space-y-2 rounded-xl border bg-muted/30 p-4">
      <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Earlier</p>
      {ticket.responses.map((r) => (
        <div key={r.id} className="space-y-1">
          <p className="text-[11px] font-medium text-muted-foreground">Round {r.round}</p>
          <ul className="space-y-1 text-sm">
            {r.answers.map((a) => (
              <li key={a.questionId}>
                <span className="text-muted-foreground">{a.prompt} </span>
                <span className="font-medium">{a.optionId === "custom" && a.value ? a.value : a.value ? `${a.optionLabel}: ${a.value}` : a.optionLabel}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

export function StatusCheckButton({ ticket, size = "sm", variant = "ghost", label }: { ticket: Ticket; size?: "sm" | "default"; variant?: "ghost" | "outline"; label?: string }) {
  const statusCheck = useCheckStatus()
  const isDash = ticket.kind === "dashboard"
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size={size} variant={variant} onClick={() => statusCheck.mutate({ id: ticket.id, isDash })}>
          <RefreshCwIcon />
          {label ?? (isDash ? "Recalculate" : "Check status")}
        </Button>
      </TooltipTrigger>
      <TooltipContent className="max-w-56">
        {isDash ? "Refresh now." : `Ask ${agentName(ticket.source_agent)} to recheck.`}
      </TooltipContent>
    </Tooltip>
  )
}
