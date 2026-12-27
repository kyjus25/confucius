import * as React from "react"
import { CheckIcon } from "lucide-react"
import {
  FORM_TEXT_ANSWER_MAX_CHARS,
  type BlockSubmission,
  type FormBlock,
  type FormField,
  type FormFieldType,
  type PollBlock,
  type PollOption,
  type PollSubmissionPayload,
} from "@/lib/types"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"

export interface InteractiveBlockContext {
  cardId?: string
  disabled?: boolean
  frozen?: boolean
  blockSubmissions?: BlockSubmission[]
  onSubmitBlock?: (
    blockId: string,
    body: { optionId: string } | { answers: Record<string, string> },
  ) => Promise<unknown>
}

export function isValidDateOnlyString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T12:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export function isInteractiveReadOnly(context?: InteractiveBlockContext): boolean {
  return context?.frozen ?? Boolean(context?.disabled)
}

export function normalizePollOptions(raw: unknown): PollOption[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (o): o is PollOption =>
        typeof o === "object" &&
        o !== null &&
        !Array.isArray(o) &&
        typeof (o as PollOption).id === "string" &&
        (o as PollOption).id.length > 0 &&
        typeof (o as PollOption).label === "string" &&
        (o as PollOption).label.trim().length > 0,
    )
    .map((o) => ({
      id: o.id,
      label: o.label,
      detail: typeof o.detail === "string" && o.detail.trim() ? o.detail : undefined,
    }))
}

export function normalizeFormFieldType(raw: unknown): FormFieldType {
  if (raw === "text" || raw === "select" || raw === "date") return raw
  return "text"
}

export function normalizeFormFields(raw: unknown): FormField[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (f): f is FormField =>
        typeof f === "object" &&
        f !== null &&
        !Array.isArray(f) &&
        typeof (f as FormField).id === "string" &&
        (f as FormField).id.length > 0 &&
        typeof (f as FormField).label === "string" &&
        (f as FormField).label.trim().length > 0,
    )
    .map((f) => {
      const type = normalizeFormFieldType(f.type)
      const options =
        type === "select" && Array.isArray(f.options)
          ? f.options.filter((o): o is string => typeof o === "string" && o.trim().length > 0)
          : undefined
      return {
        id: f.id,
        label: f.label,
        type,
        required: f.required === true,
        placeholder: typeof f.placeholder === "string" && f.placeholder.trim() ? f.placeholder : undefined,
        maxLength:
          typeof f.maxLength === "number" && Number.isFinite(f.maxLength) && f.maxLength >= 1
            ? Math.floor(f.maxLength)
            : undefined,
        options,
      }
    })
}

export function findPollSubmission(
  submissions: BlockSubmission[] | undefined,
  blockId: string,
): PollSubmissionPayload | null {
  if (!Array.isArray(submissions)) return null
  const match = submissions.find((s) => s && s.block_id === blockId && s.kind === "poll")
  if (!match || !match.payload || typeof match.payload !== "object") return null
  const optionId = (match.payload as PollSubmissionPayload).optionId
  if (typeof optionId !== "string" || !optionId) return null
  const optionLabel = (match.payload as PollSubmissionPayload).optionLabel
  return {
    optionId,
    optionLabel: typeof optionLabel === "string" ? optionLabel : undefined,
  }
}

export function findFormSubmission(
  submissions: BlockSubmission[] | undefined,
  blockId: string,
): Record<string, string> | null {
  if (!Array.isArray(submissions)) return null
  const match = submissions.find((s) => s && s.block_id === blockId && s.kind === "form")
  if (!match || !match.payload || typeof match.payload !== "object") return null
  const rawAnswers = (match.payload as { answers?: unknown }).answers
  if (!rawAnswers || typeof rawAnswers !== "object" || Array.isArray(rawAnswers)) return null
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(rawAnswers as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v
  }
  return out
}

export function isMultilineTextField(field: FormField, storedValue?: string): boolean {
  if (typeof field.maxLength === "number" && field.maxLength > 160) return true
  if (typeof storedValue === "string" && storedValue.includes("\n")) return true
  return false
}

export function validateFormDraft(
  fields: FormField[],
  draft: Record<string, string>,
): { answers: Record<string, string>; errors: Record<string, string> } {
  const answers: Record<string, string> = {}
  const errors: Record<string, string> = {}

  for (const field of fields) {
    const raw = draft[field.id] ?? ""
    const val = raw.trim()
    if (!val) {
      if (field.required) errors[field.id] = "Required"
      continue
    }
    const type = normalizeFormFieldType(field.type)
    if (type === "text") {
      const limit =
        typeof field.maxLength === "number" && field.maxLength >= 1
          ? Math.min(field.maxLength, FORM_TEXT_ANSWER_MAX_CHARS)
          : FORM_TEXT_ANSWER_MAX_CHARS
      if (val.length > limit) {
        errors[field.id] = `Max ${limit} characters`
        continue
      }
    } else if (type === "select") {
      const opts = field.options ?? []
      if (opts.length > 0 && !opts.includes(val)) {
        errors[field.id] = "Choose a listed option"
        continue
      }
    } else if (type === "date") {
      if (!isValidDateOnlyString(val)) {
        errors[field.id] = "Enter a valid date"
        continue
      }
    }
    answers[field.id] = val
  }

  return { answers, errors }
}

// ---------- poll ----------

export function PollBlockView({ block, context }: { block: PollBlock; context?: InteractiveBlockContext }) {
  const blockId = typeof block.id === "string" ? block.id : ""
  const options = React.useMemo(() => normalizePollOptions(block.options), [block.options])
  const question = typeof block.question === "string" ? block.question : ""
  const allowChange = block.allow_change !== false
  const readOnly = isInteractiveReadOnly(context)
  const hasCardContext = Boolean(context?.cardId)
  const serverSubmission = findPollSubmission(context?.blockSubmissions, blockId)

  const [demoSubmission, setDemoSubmission] = React.useState<PollSubmissionPayload | null>(null)
  const [changing, setChanging] = React.useState(false)
  const [submittingId, setSubmittingId] = React.useState<string | null>(null)

  const submission = hasCardContext ? serverSubmission : demoSubmission
  const showResults = Boolean(submission && !changing)

  const vote = async (opt: PollOption) => {
    if (readOnly || submittingId) return
    if (!hasCardContext) {
      // Showcase / standalone preview: local state only, never fetch.
      setDemoSubmission({ optionId: opt.id, optionLabel: opt.label })
      setChanging(false)
      return
    }
    if (!context?.onSubmitBlock || !blockId) return
    setSubmittingId(opt.id)
    try {
      await context.onSubmitBlock(blockId, { optionId: opt.id })
      setChanging(false)
    } catch {
      // Mutation toast handles error feedback; keep voting UI open.
    } finally {
      setSubmittingId(null)
    }
  }

  const matchedCurrentOption = submission ? options.some((o) => o.id === submission.optionId) : false

  return (
    <div
      data-no-drawer
      data-block-id={blockId}
      className="min-w-0 space-y-3 rounded-lg border bg-card p-3.5 sm:p-4"
    >
      {question && (
        <p className="text-sm leading-snug font-medium text-foreground [overflow-wrap:anywhere]">{question}</p>
      )}

      {options.length === 0 ? (
        <p className="text-xs text-muted-foreground">No options available</p>
      ) : showResults && submission ? (
        <div className="space-y-2">
          {options.map((opt) => {
            const picked = submission.optionId === opt.id
            return (
              <div
                key={opt.id}
                data-poll-result={opt.id}
                data-picked={picked ? "true" : "false"}
                className={cn(
                  "relative min-w-0 overflow-hidden rounded-lg border px-3.5 py-2.5",
                  picked ? "border-primary/45 bg-primary/[0.04]" : "border-border/70 bg-muted/20",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-300",
                    picked ? "w-full bg-primary/10" : "w-0",
                  )}
                />
                <div className="relative flex min-w-0 items-start justify-between gap-2.5">
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <span
                      aria-hidden
                      className={cn(
                        "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                        picked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border/80 bg-background",
                      )}
                    >
                      {picked && <CheckIcon className="size-2.5" strokeWidth={3} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={cn(
                          "text-sm leading-snug [overflow-wrap:anywhere]",
                          picked ? "font-medium text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {opt.label}
                      </p>
                      {opt.detail && (
                        <p className="mt-0.5 text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere]">
                          {opt.detail}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                    {picked && (
                      <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-px text-[11px] font-medium whitespace-nowrap text-primary">
                        Your pick
                      </span>
                    )}
                    <span
                      className={cn(
                        "tabular text-xs font-medium",
                        picked ? "text-primary" : "text-muted-foreground",
                      )}
                    >
                      {picked ? "100%" : "0%"}
                    </span>
                  </div>
                </div>
              </div>
            )
          })}

          {!matchedCurrentOption && (
            <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
              Previous pick: {submission.optionLabel ?? submission.optionId}
            </p>
          )}

          {!readOnly && (
            <div className="flex items-center justify-end pt-0.5">
              {allowChange ? (
                <Button type="button" size="xs" variant="ghost" onClick={() => setChanging(true)}>
                  Change vote
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">Vote locked</span>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="space-y-2" role="group" aria-label={question || "Poll options"}>
            {options.map((opt) => {
              const isCurrent = submission?.optionId === opt.id
              const isBusy = submittingId === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-poll-option={opt.id}
                  disabled={readOnly || Boolean(submittingId)}
                  onClick={() => void vote(opt)}
                  className={cn(
                    "flex w-full min-w-0 items-start gap-2.5 rounded-lg border bg-background px-3.5 py-2.5 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    isCurrent && "border-primary/45 bg-primary/[0.04]",
                    !readOnly && !submittingId && "cursor-pointer hover:border-primary/40 hover:bg-primary/[0.03]",
                    (readOnly || Boolean(submittingId)) && "cursor-default opacity-75",
                    isBusy && "border-primary/50 bg-primary/[0.06]",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                      isCurrent ? "border-primary" : "border-input",
                    )}
                  >
                    {isCurrent && <span className="size-2 rounded-full bg-primary" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm leading-snug font-medium text-foreground [overflow-wrap:anywhere]">
                      {opt.label}
                    </span>
                    {opt.detail && (
                      <span className="mt-0.5 block text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere]">
                        {opt.detail}
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>

          {readOnly && !submission && (
            <p className="text-xs text-muted-foreground">No vote recorded</p>
          )}

          {changing && submission && !readOnly && (
            <div className="flex justify-end pt-0.5">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={Boolean(submittingId)}
                onClick={() => setChanging(false)}
              >
                Cancel
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ---------- form ----------

function buildInitialDraft(fields: FormField[], stored: Record<string, string> | null): Record<string, string> {
  const next: Record<string, string> = {}
  for (const f of fields) {
    next[f.id] = stored?.[f.id] ?? ""
  }
  return next
}

export function FormBlockView({ block, context }: { block: FormBlock; context?: InteractiveBlockContext }) {
  const blockId = typeof block.id === "string" ? block.id : ""
  const fields = React.useMemo(() => normalizeFormFields(block.fields), [block.fields])
  const title = typeof block.title === "string" && block.title.trim() ? block.title.trim() : undefined
  const readOnly = isInteractiveReadOnly(context)
  const hasCardContext = Boolean(context?.cardId)
  const serverAnswers = findFormSubmission(context?.blockSubmissions, blockId)

  const [demoAnswers, setDemoAnswers] = React.useState<Record<string, string> | null>(null)
  const storedAnswers = hasCardContext ? serverAnswers : demoAnswers

  const [editing, setEditing] = React.useState(false)
  const [draft, setDraft] = React.useState<Record<string, string>>(() => buildInitialDraft(fields, storedAnswers))
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [submitting, setSubmitting] = React.useState(false)
  const reactId = React.useId()

  // Keep draft synced with stored answers when not actively editing.
  React.useEffect(() => {
    if (!editing) {
      setDraft(buildInitialDraft(fields, storedAnswers))
    }
  }, [fields, storedAnswers, editing])

  const setFieldValue = (fieldId: string, value: string) => {
    setDraft((prev) => ({ ...prev, [fieldId]: value }))
    setErrors((prev) => {
      if (!(fieldId in prev)) return prev
      const next = { ...prev }
      delete next[fieldId]
      return next
    })
  }

  const startEdit = () => {
    setDraft(buildInitialDraft(fields, storedAnswers))
    setErrors({})
    setEditing(true)
  }

  const cancelEdit = () => {
    setDraft(buildInitialDraft(fields, storedAnswers))
    setErrors({})
    setEditing(false)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (readOnly || submitting) return
    const { answers, errors: nextErrors } = validateFormDraft(fields, draft)
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      return
    }
    setErrors({})
    if (!hasCardContext) {
      // Showcase / standalone preview: local state only, never fetch.
      setDemoAnswers(answers)
      setEditing(false)
      return
    }
    if (!context?.onSubmitBlock || !blockId) return
    setSubmitting(true)
    try {
      await context.onSubmitBlock(blockId, { answers })
      setEditing(false)
    } catch {
      // Mutation toast handles server error feedback; preserve user input.
    } finally {
      setSubmitting(false)
    }
  }

  if (fields.length === 0) {
    return (
      <div data-no-drawer data-block-id={blockId} className="min-w-0 rounded-lg border bg-card p-3.5 sm:p-4">
        {title && <p className="mb-2 text-sm font-medium text-foreground [overflow-wrap:anywhere]">{title}</p>}
        <p className="text-xs text-muted-foreground">No fields available</p>
      </div>
    )
  }

  // Submitted summary view (also used for frozen/disabled cards with stored answers).
  if (storedAnswers && (!editing || readOnly)) {
    return (
      <div
        data-no-drawer
        data-block-id={blockId}
        className="min-w-0 space-y-3 rounded-lg border bg-card p-3.5 sm:p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          {title ? (
            <p className="min-w-0 text-sm leading-snug font-medium text-foreground [overflow-wrap:anywhere]">{title}</p>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
              <CheckIcon className="size-3.5" strokeWidth={2.5} />
              Submitted
            </span>
          )}
          <div className="flex shrink-0 items-center gap-2">
            {title && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                <CheckIcon className="size-3.5" strokeWidth={2.5} />
                Submitted
              </span>
            )}
            {!readOnly && (
              <Button type="button" size="xs" variant="ghost" onClick={startEdit}>
                Edit
              </Button>
            )}
          </div>
        </div>

        <dl className="divide-y divide-border/60">
          {fields.map((field) => {
            const val = storedAnswers[field.id]
            return (
              <div key={field.id} className="min-w-0 space-y-0.5 py-2 first:pt-0 last:pb-0">
                <dt className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{field.label}</dt>
                <dd className="min-w-0 text-sm whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]">
                  {val ? val : <span className="text-muted-foreground">-</span>}
                </dd>
              </div>
            )
          })}
        </dl>
      </div>
    )
  }

  // Read-only card with no stored submission yet.
  if (readOnly) {
    return (
      <div
        data-no-drawer
        data-block-id={blockId}
        className="min-w-0 space-y-3 rounded-lg border bg-card p-3.5 sm:p-4"
      >
        {title && <p className="text-sm leading-snug font-medium text-foreground [overflow-wrap:anywhere]">{title}</p>}
        <dl className="divide-y divide-border/60">
          {fields.map((field) => (
            <div key={field.id} className="min-w-0 space-y-0.5 py-2 first:pt-0 last:pb-0">
              <dt className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{field.label}</dt>
              <dd className="text-sm text-muted-foreground">-</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted-foreground">No response recorded</p>
      </div>
    )
  }

  return (
    <form
      data-no-drawer
      data-block-id={blockId}
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      className="min-w-0 space-y-4 rounded-lg border bg-card p-3.5 sm:p-4"
    >
      {title && (
        <p className="text-sm leading-snug font-medium text-foreground [overflow-wrap:anywhere]">{title}</p>
      )}

      <div className="space-y-3.5">
        {fields.map((field) => {
          const inputId = `${reactId}-${field.id}`
          const val = draft[field.id] ?? ""
          const err = errors[field.id]
          const fieldType = normalizeFormFieldType(field.type)
          const selectOptions = fieldType === "select" ? (field.options ?? []) : []
          const effectiveMax =
            typeof field.maxLength === "number" && field.maxLength >= 1
              ? Math.min(field.maxLength, FORM_TEXT_ANSWER_MAX_CHARS)
              : FORM_TEXT_ANSWER_MAX_CHARS
          const multiline = fieldType === "text" && isMultilineTextField(field, storedAnswers?.[field.id])

          return (
            <div key={field.id} className="min-w-0 space-y-1.5">
              <Label htmlFor={inputId} className="gap-1 text-xs font-medium text-foreground/90 [overflow-wrap:anywhere]">
                <span>{field.label}</span>
                {field.required && (
                  <span className="text-destructive" aria-hidden>
                    *
                  </span>
                )}
              </Label>

              {fieldType === "select" && selectOptions.length > 0 ? (
                <Select
                  value={val}
                  onValueChange={(next) => setFieldValue(field.id, next)}
                  disabled={submitting}
                >
                  <SelectTrigger
                    id={inputId}
                    className="w-full min-w-0"
                    aria-required={field.required}
                    aria-invalid={Boolean(err)}
                  >
                    <SelectValue placeholder={field.placeholder ?? "Choose an option"} />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {selectOptions.map((opt) => (
                      <SelectItem key={opt} value={opt}>
                        {opt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : fieldType === "date" ? (
                <Input
                  id={inputId}
                  type="date"
                  value={val}
                  onChange={(e) => setFieldValue(field.id, e.target.value)}
                  required={field.required}
                  disabled={submitting}
                  aria-invalid={Boolean(err)}
                  className="w-full min-w-0"
                />
              ) : multiline ? (
                <Textarea
                  id={inputId}
                  value={val}
                  onChange={(e) => setFieldValue(field.id, e.target.value)}
                  placeholder={field.placeholder}
                  maxLength={effectiveMax}
                  required={field.required}
                  disabled={submitting}
                  aria-invalid={Boolean(err)}
                  rows={3}
                  className="w-full min-w-0"
                />
              ) : (
                <Input
                  id={inputId}
                  type="text"
                  value={val}
                  onChange={(e) => setFieldValue(field.id, e.target.value)}
                  placeholder={field.placeholder}
                  maxLength={effectiveMax}
                  required={field.required}
                  disabled={submitting}
                  aria-invalid={Boolean(err)}
                  className="w-full min-w-0"
                />
              )}

              {err && <p className="text-xs text-destructive [overflow-wrap:anywhere]">{err}</p>}
            </div>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button type="submit" size="sm" disabled={submitting}>
          {submitting ? "Saving..." : storedAnswers ? "Save changes" : "Submit"}
        </Button>
        {editing && storedAnswers && (
          <Button type="button" size="sm" variant="ghost" disabled={submitting} onClick={cancelEdit}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  )
}
