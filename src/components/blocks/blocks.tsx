import * as React from "react"
import {
  AlarmClockIcon,
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  BanknoteIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileDiffIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  ImageIcon,
  ImageOffIcon,
  InfoIcon,
  MapPinIcon,
  NavigationIcon,
  PaperclipIcon,
  ShieldAlertIcon,
  SparklesIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react"
import { toast } from "@/lib/toast"
import { copyText } from "@/lib/copy"
import type {
  AccordionBlockItem,
  AgentId,
  Attachment,
  BadgeTone,
  BeforeAfterSide,
  Block,
  BlockSubmission,
  CalendarBlock,
  CalendarTone,
  DiffLine,
  DiffLineKind,
  GalleryImage,
  Link,
  Option,
  Tone,
} from "@/lib/types"
import {
  CALENDAR_WEEKDAYS,
  buildDayAriaLabel,
  buildMonthGrid,
  formatCompactValue,
  formatFullDayDate,
  formatFullValue,
  formatMonthHeading,
  getDefaultSelectedDate,
  getHeatLevel,
  getMaxPositiveValue,
  indexMonthDays,
  localTodayDateKey,
  resolveCalendarMonth,
  resolveCalendarTone,
  toggleSelectedDate,
} from "@/lib/calendar-block"
import { cn } from "@/lib/utils"
import { clock, relative } from "@/lib/format"
import { agentName } from "@/lib/agents"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { LinkIcon } from "@/components/card/link-icon"
import { ConfirmPickDialog, preloadDialogs, type PendingPick } from "@/components/card/lazy-dialogs"
import { isExternalHref, sanitizeHref } from "@/lib/markdown"
import { FormBlockView, PollBlockView } from "./interactive-blocks"
import { Markdown, MarkdownLite } from "./markdown-lite"
import {
  COUNTDOWN_BAD_MS,
  COUNTDOWN_DEFAULT_WINDOW_MS,
  COUNTDOWN_WARN_MS,
  buildMapDirectionsUrl,
  countdownState,
  formatCountdownTarget,
  formatMapCoords,
  parseIsoDateMs,
  type CountdownState,
} from "./block-helpers"

export {
  COUNTDOWN_BAD_MS,
  COUNTDOWN_DEFAULT_WINDOW_MS,
  COUNTDOWN_WARN_MS,
  Markdown,
  MarkdownLite,
  buildMapDirectionsUrl,
  countdownState,
  formatCountdownTarget,
  formatMapCoords,
  type CountdownState,
}

/** Card-scoped context threaded through Blocks so interactive blocks
 * (comparison, file) can act on the card they belong to. */
export interface BlockContext {
  cardId?: string
  sourceAgent?: AgentId
  attachments?: Attachment[]
  options?: Option[]
  /** Commit callback. For single-question cards it fires only after the
   * block's confirm dialog passes; on multi-question cards confirmPicks is
   * false and it merely records the answer in the stepper (one confirm at
   * the end covers all answers). */
  onPickOption?: (optionId: string, value?: string) => void
  confirmPicks?: boolean
  disabled?: boolean
  /** True for terminal/frozen card statuses; interactive poll/form blocks render read-only. */
  frozen?: boolean
  /** Server-stored submissions for interactive poll/form blocks on this card. */
  blockSubmissions?: BlockSubmission[]
  /** Submit a poll vote or form response for a block on this card. */
  onSubmitBlock?: (
    blockId: string,
    body: { optionId: string } | { answers: Record<string, string> },
  ) => Promise<unknown>
}

export const toneText: Record<Tone, string> = {
  ok: "text-success",
  warn: "text-warning",
  bad: "text-destructive",
  neutral: "text-muted-foreground",
}
const toneBg: Record<Tone, string> = {
  ok: "bg-success",
  warn: "bg-warning",
  bad: "bg-destructive",
  neutral: "bg-muted-foreground/40",
}

const badgeToneStyles: Record<BadgeTone, string> = {
  ok: "border-success/35 bg-success/10 text-success",
  warn: "border-warning/40 bg-warning/10 text-warning",
  bad: "border-destructive/35 bg-destructive/10 text-destructive",
  info: "border-info/35 bg-info/10 text-info",
  neutral: "border-border bg-muted/60 text-muted-foreground",
}

function TextBlock({ body }: { body: string }) {
  return <Markdown body={body} />
}

// ---------- divider ----------
function DividerBlock({ label }: Extract<Block, { type: "divider" }>) {
  if (!label) {
    return <hr className="border-t border-border/80" />
  }
  return (
    <div className="flex min-w-0 items-center gap-3" role="separator" aria-label={label}>
      <span className="h-px flex-1 bg-border/80" aria-hidden />
      <span className="max-w-[75%] text-center text-[11px] font-medium tracking-wide text-muted-foreground uppercase [overflow-wrap:anywhere]">
        {label}
      </span>
      <span className="h-px flex-1 bg-border/80" aria-hidden />
    </div>
  )
}

// ---------- badge_row ----------
function BadgeRowBlock({ badges }: Extract<Block, { type: "badge_row" }>) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {badges.map((b, i) => (
        <span
          key={`${i}-${b.label}`}
          className={cn(
            "inline-flex max-w-full items-center rounded-full border px-2.5 py-0.5 text-xs leading-tight font-medium [overflow-wrap:anywhere]",
            badgeToneStyles[b.tone ?? "neutral"],
          )}
        >
          {b.label}
        </span>
      ))}
    </div>
  )
}

// ---------- before_after ----------
function BeforeAfterPanel({ side, fallbackLabel, accent }: { side: BeforeAfterSide; fallbackLabel: string; accent?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card">
      <div
        className={cn(
          "border-b px-3.5 py-2 text-xs font-medium [overflow-wrap:anywhere]",
          accent ? "bg-primary/[0.06] text-foreground" : "bg-muted/50 text-muted-foreground",
        )}
      >
        {side.label ?? fallbackLabel}
      </div>
      <div className="min-w-0 space-y-3 p-3.5">
        {side.image && (
          <figure className="space-y-1.5">
            <img src={side.image.src} alt={side.image.alt} className="w-full rounded-md border bg-muted object-cover" />
            {side.image.caption && (
              <figcaption className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {side.image.caption}
              </figcaption>
            )}
          </figure>
        )}
        {side.body && <Markdown body={side.body} />}
      </div>
    </div>
  )
}

function BeforeAfterBlock({ before, after }: Extract<Block, { type: "before_after" }>) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
      <BeforeAfterPanel side={before} fallbackLabel="Before" />
      <BeforeAfterPanel side={after} fallbackLabel="After" accent />
    </div>
  )
}

// ---------- metric ----------
function MetricBlock({ label, value, delta, tone, note }: Extract<Block, { type: "metric" }>) {
  const t = tone ?? "neutral"
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card px-3 py-2.5 sm:p-4">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 sm:contents">
        <p className="min-w-0 text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{label}</p>
        <div className="ml-auto flex min-w-0 flex-wrap items-baseline justify-end gap-x-2 gap-y-1 sm:ml-0 sm:justify-start sm:gap-x-2.5">
          <span className="tabular text-lg leading-none font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-3xl">
            {value}
          </span>
          {delta && (
            <span
              className={cn(
                "inline-flex max-w-full items-center rounded-full border px-2 py-0.5 text-xs font-medium tabular [overflow-wrap:anywhere]",
                badgeToneStyles[t],
              )}
            >
              {delta}
            </span>
          )}
        </div>
      </div>
      {note && <p className="text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere] sm:leading-relaxed">{note}</p>}
    </div>
  )
}

// ---------- steps ----------
function StepsBlock({ items }: Extract<Block, { type: "steps" }>) {
  return (
    <ol className="min-w-0">
      {items.map((item, i) => {
        const status = item.status ?? "todo"
        const isLast = i === items.length - 1
        return (
          <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
            {!isLast && (
              <span
                aria-hidden
                className={cn(
                  "absolute top-6 bottom-0 left-[11px] w-px",
                  status === "done" ? "bg-success/45" : "bg-border",
                )}
              />
            )}
            <span
              aria-hidden
              className={cn(
                "relative z-10 mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold tabular",
                status === "done" && "border-success/40 bg-success/15 text-success",
                status === "current" && "border-primary bg-primary text-primary-foreground ring-4 ring-primary/15",
                status === "todo" && "border-border bg-background text-muted-foreground",
              )}
            >
              {status === "done" ? <CheckIcon className="size-3.5" strokeWidth={2.75} /> : i + 1}
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <p
                  className={cn(
                    "text-sm leading-snug font-medium [overflow-wrap:anywhere]",
                    status === "todo" && "text-muted-foreground",
                  )}
                >
                  {item.title}
                </p>
                {status === "current" && (
                  <span className="rounded-full border border-primary/30 bg-primary/10 px-1.5 py-px text-[10px] font-medium text-primary">
                    Current
                  </span>
                )}
              </div>
              {item.detail && (
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                  <MarkdownLite body={item.detail} />
                </p>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

// ---------- key_points ----------
function KeyPointsBlock({ title, items }: Extract<Block, { type: "key_points" }>) {
  return (
    <div className="min-w-0 space-y-2 rounded-lg border border-primary/20 bg-primary/[0.03] p-3.5 sm:p-4">
      {title && <p className="text-xs font-semibold tracking-tight text-foreground [overflow-wrap:anywhere]">{title}</p>}
      <ul className="space-y-2">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground/90">
            <span
              className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary"
              aria-hidden
            >
              <CheckIcon className="size-2.5" strokeWidth={3} />
            </span>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <MarkdownLite body={item} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---------- calendar ----------
const calendarToneStyles: Record<CalendarTone, { cell: string; value: string; dot: string }> = {
  ok: {
    cell: "border-success/35 bg-success/12 text-foreground hover:bg-success/18",
    value: "text-success",
    dot: "bg-success",
  },
  warn: {
    cell: "border-warning/45 bg-warning/14 text-foreground hover:bg-warning/20",
    value: "text-warning",
    dot: "bg-warning",
  },
  bad: {
    cell: "border-destructive/35 bg-destructive/12 text-foreground hover:bg-destructive/18",
    value: "text-destructive",
    dot: "bg-destructive",
  },
  info: {
    cell: "border-info/35 bg-info/12 text-foreground hover:bg-info/18",
    value: "text-info",
    dot: "bg-info",
  },
  neutral: {
    cell: "border-border bg-muted/60 text-foreground hover:bg-muted/80",
    value: "text-muted-foreground",
    dot: "bg-muted-foreground/60",
  },
}

const calendarHeatStyles: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "border-border/60 bg-muted/40 text-foreground hover:bg-muted/60",
  1: "border-primary/15 bg-primary/[0.06] text-foreground hover:bg-primary/[0.11]",
  2: "border-primary/25 bg-primary/[0.13] text-foreground hover:bg-primary/[0.19]",
  3: "border-primary/35 bg-primary/[0.21] text-foreground hover:bg-primary/[0.27]",
  4: "border-primary/50 bg-primary/[0.30] text-foreground hover:bg-primary/[0.36]",
}

export function CalendarBlockView({
  month,
  title,
  unit,
  days,
  context,
  todayKey,
}: CalendarBlock & { context?: BlockContext; todayKey?: string }) {
  const resolvedToday = todayKey ?? localTodayDateKey()
  const safeDays = Array.isArray(days) ? days : []
  const { year, monthIndex, monthKey } = React.useMemo(
    () => resolveCalendarMonth(month, safeDays),
    [month, safeDays],
  )
  const monthHeading = formatMonthHeading(year, monthIndex)
  const cells = React.useMemo(() => buildMonthGrid(year, monthIndex), [year, monthIndex])
  const inMonthDays = React.useMemo(() => indexMonthDays(monthKey, safeDays), [monthKey, safeDays])
  const maxPositive = React.useMemo(() => getMaxPositiveValue(inMonthDays.values()), [inMonthDays])

  const defaultSelected = React.useMemo(
    () => getDefaultSelectedDate(monthKey, inMonthDays, resolvedToday),
    [monthKey, inMonthDays, resolvedToday],
  )
  const [selectedDate, setSelectedDate] = React.useState<string | null>(defaultSelected)

  React.useEffect(() => {
    setSelectedDate((prev) => {
      if (prev && prev.startsWith(`${monthKey}-`)) return prev
      return defaultSelected
    })
  }, [monthKey, defaultSelected])

  const selectedDay = selectedDate ? inMonthDays.get(selectedDate) : undefined
  const selectedTone = selectedDay ? resolveCalendarTone(selectedDay.tone) : undefined
  const selectedNestedBlocks =
    selectedDay?.blocks?.filter((b) => {
      const t = (b as Block).type
      return t !== "accordion" && t !== "calendar"
    }) ?? []

  const headerMeta = title ? [monthHeading, unit].filter(Boolean).join(" · ") : unit

  return (
    <div data-no-drawer className="min-w-0 overflow-hidden rounded-lg border bg-card">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-border/60 bg-muted/25 px-3 py-2 sm:px-4 sm:py-2.5">
        <p className="min-w-0 text-xs font-semibold tracking-tight text-foreground [overflow-wrap:anywhere] sm:text-sm">
          {title ?? monthHeading}
        </p>
        {headerMeta && (
          <span className="shrink-0 text-[11px] font-medium text-muted-foreground tabular">{headerMeta}</span>
        )}
      </div>

      <div
        role="group"
        aria-label={title ? `${title}, ${monthHeading}` : monthHeading}
        className="p-2.5 sm:p-3.5"
      >
        <div className="mb-1.5 grid grid-cols-7 gap-1" aria-hidden>
          {CALENDAR_WEEKDAYS.map((wd) => (
            <span key={wd} className="text-center text-[10px] font-medium text-muted-foreground select-none">
              {wd}
            </span>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {cells.map((cell) => {
            if (cell.kind === "blank") {
              return <div key={cell.key} aria-hidden />
            }
            const dayData = inMonthDays.get(cell.date)
            const isToday = cell.date === resolvedToday
            const isSelected = cell.date === selectedDate
            const resolvedTone = dayData ? resolveCalendarTone(dayData.tone) : undefined
            const hasFiniteValue = typeof dayData?.value === "number" && Number.isFinite(dayData.value)

            let surfaceCls: string
            if (resolvedTone) {
              surfaceCls = calendarToneStyles[resolvedTone].cell
            } else if (hasFiniteValue) {
              surfaceCls = calendarHeatStyles[getHeatLevel(dayData.value, maxPositive)]
            } else if (dayData) {
              surfaceCls = "border-border/70 bg-muted/45 text-foreground hover:bg-muted/70"
            } else {
              surfaceCls = "border-transparent bg-muted/20 text-muted-foreground/65 hover:border-border/60 hover:bg-muted/45"
            }

            return (
              <button
                key={cell.key}
                type="button"
                data-date={cell.date}
                data-today={isToday ? "true" : undefined}
                aria-pressed={isSelected}
                aria-label={buildDayAriaLabel(cell.date, dayData, unit, isToday)}
                onClick={() => setSelectedDate((prev) => toggleSelectedDate(prev, cell.date))}
                className={cn(
                  "flex min-h-11 w-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-md border px-0.5 py-1 text-center transition-colors outline-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background sm:min-h-12",
                  surfaceCls,
                  isSelected && "z-10 border-foreground/55 ring-2 ring-foreground/80",
                )}
              >
                <span
                  className={cn(
                    "tabular",
                    isToday
                      ? "inline-flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-4 font-semibold text-primary-foreground"
                      : cn("text-[11px] leading-4", dayData ? "font-medium text-foreground" : "font-normal text-muted-foreground/75"),
                  )}
                >
                  {cell.day}
                </span>

                {hasFiniteValue ? (
                  <span
                    className={cn(
                      "max-w-full truncate text-[10px] leading-tight font-medium tabular",
                      resolvedTone ? calendarToneStyles[resolvedTone].value : "text-foreground/85",
                    )}
                  >
                    {formatCompactValue(dayData.value!)}
                  </span>
                ) : dayData?.label ? (
                  <span
                    className={cn(
                      "max-w-full truncate text-[10px] leading-tight",
                      resolvedTone ? calendarToneStyles[resolvedTone].value : "text-muted-foreground",
                    )}
                  >
                    {dayData.label}
                  </span>
                ) : dayData ? (
                  <span
                    className={cn("my-0.5 size-1.5 rounded-full", resolvedTone ? calendarToneStyles[resolvedTone].dot : "bg-primary/65")}
                    aria-hidden
                  />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {selectedDate && (
        <div
          data-calendar-detail={selectedDate}
          className="min-w-0 space-y-2.5 border-t border-border/70 bg-muted/20 px-3 py-3 sm:px-4 sm:py-3.5"
        >
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <p className="text-xs font-semibold text-foreground">{formatFullDayDate(selectedDate)}</p>
              {selectedDate === resolvedToday && (
                <span className="rounded-full bg-primary/12 px-1.5 py-px text-[10px] font-medium text-primary">
                  Today
                </span>
              )}
            </div>
            {selectedDay && (
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {typeof selectedDay.value === "number" && Number.isFinite(selectedDay.value) && (
                  <span
                    className={cn(
                      "text-sm font-semibold tabular",
                      selectedTone ? calendarToneStyles[selectedTone].value : "text-foreground",
                    )}
                  >
                    {formatFullValue(selectedDay.value, unit)}
                  </span>
                )}
                {selectedDay.label && (
                  <span
                    className={cn(
                      "inline-flex max-w-full items-center rounded-full border px-2 py-0.5 text-[11px] leading-tight font-medium [overflow-wrap:anywhere]",
                      selectedTone ? badgeToneStyles[selectedTone] : "border-border bg-background/80 text-muted-foreground",
                    )}
                  >
                    {selectedDay.label}
                  </span>
                )}
              </div>
            )}
          </div>

          {!selectedDay ? (
            <p className="text-xs text-muted-foreground">No data</p>
          ) : (
            <>
              {selectedDay.detail && (
                <p className="text-xs leading-relaxed whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]">
                  <MarkdownLite body={selectedDay.detail} />
                </p>
              )}
              {selectedNestedBlocks.length > 0 && (
                <Blocks blocks={selectedNestedBlocks} context={context} className="gap-3" />
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

// ---------- diff ----------
export const DIFF_COLLAPSE_LINES = 40

export function normalizeDiffKind(kind: unknown): DiffLineKind {
  if (kind === "add" || kind === "remove" || kind === "context") return kind
  return "context"
}

export function countDiffLines(lines: readonly Partial<DiffLine>[] | unknown): {
  added: number
  removed: number
  context: number
} {
  const counts = { added: 0, removed: 0, context: 0 }
  if (!Array.isArray(lines)) return counts
  for (const line of lines) {
    const kind = normalizeDiffKind(line && typeof line === "object" ? line.kind : undefined)
    if (kind === "add") counts.added += 1
    else if (kind === "remove") counts.removed += 1
    else counts.context += 1
  }
  return counts
}

function DiffBlock({ title, language, lines }: Extract<Block, { type: "diff" }>) {
  const [expanded, setExpanded] = React.useState(false)
  const safeTitle = typeof title === "string" && title.trim() ? title.trim() : undefined
  const safeLanguage = typeof language === "string" && language.trim() ? language.trim() : undefined
  const safeLines: DiffLine[] = Array.isArray(lines)
    ? lines.map((line) => ({
        kind: normalizeDiffKind(line && typeof line === "object" ? line.kind : undefined),
        text: line && typeof line === "object" && typeof line.text === "string" ? line.text : "",
      }))
    : []
  const counts = countDiffLines(safeLines)
  const collapsible = safeLines.length > DIFF_COLLAPSE_LINES
  const visible = collapsible && !expanded ? safeLines.slice(0, DIFF_COLLAPSE_LINES) : safeLines

  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/50 px-3 py-2 text-xs sm:px-4">
        <span className="flex min-w-0 items-center gap-1.5">
          <FileDiffIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 truncate font-mono font-medium">{safeTitle ?? safeLanguage ?? "Diff"}</span>
          {safeTitle && safeLanguage && (
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{safeLanguage}</span>
          )}
        </span>
        <span className="shrink-0 tabular font-mono">
          <span className="text-success">+{counts.added}</span>{" "}
          <span className="text-destructive">-{counts.removed}</span>
        </span>
      </div>
      <div className="max-w-full overflow-x-auto bg-muted/20 font-mono text-xs leading-relaxed">
        <div className="w-max min-w-full py-1">
          {visible.map((line, i) => {
            const isAdd = line.kind === "add"
            const isRemove = line.kind === "remove"
            const gutter = isAdd ? "+" : isRemove ? "-" : " "
            return (
              <div
                key={i}
                className={cn(
                  "flex min-w-full items-stretch px-2",
                  isAdd && "bg-success/12 text-foreground",
                  isRemove && "bg-destructive/12 text-foreground",
                  !isAdd && !isRemove && "text-muted-foreground",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "w-5 shrink-0 select-none text-center",
                    isAdd && "font-semibold text-success",
                    isRemove && "font-semibold text-destructive",
                    !isAdd && !isRemove && "text-muted-foreground/50",
                  )}
                >
                  {gutter}
                </span>
                <span className="whitespace-pre pr-3">{line.text.length > 0 ? line.text : " "}</span>
              </div>
            )
          })}
        </div>
      </div>
      {collapsible && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
          className="flex w-full items-center justify-center gap-1 border-t bg-card py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
        >
          <ChevronDownIcon className={cn("size-3.5 transition-transform", expanded && "rotate-180")} aria-hidden />
          {expanded ? "Show fewer lines" : `Show all ${safeLines.length} lines`}
        </button>
      )}
    </div>
  )
}

// ---------- gallery ----------
export function stepGalleryIndex(current: number, delta: -1 | 1, total: number): number {
  if (total <= 0) return 0
  return (((current + delta) % total) + total) % total
}

export function isRenderableGallerySrc(src: unknown): boolean {
  if (typeof src !== "string") return false
  const trimmed = src.trim()
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return false
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//") && !trimmed.startsWith("/\\")
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      return (parsed.protocol === "https:" || parsed.protocol === "http:") && Boolean(parsed.hostname)
    } catch {
      return false
    }
  }
  return /^data:image\/[a-z0-9.+-]+(?:;(?:[a-z0-9.+-]+=[a-z0-9.+-]+|utf-?8))*(?:;base64)?,.+$/i.test(trimmed)
}

function GalleryBlock({ title, images }: Extract<Block, { type: "gallery" }>) {
  const safeTitle = typeof title === "string" && title.trim() ? title.trim() : undefined
  const safeImages: GalleryImage[] = React.useMemo(
    () =>
      Array.isArray(images)
        ? images
            .filter((img): img is GalleryImage => Boolean(img && typeof img === "object"))
            .map((img) => ({
              src: typeof img.src === "string" ? img.src : "",
              alt: typeof img.alt === "string" && img.alt.trim() ? img.alt : "Image",
              caption: typeof img.caption === "string" && img.caption.trim() ? img.caption : undefined,
            }))
        : [],
    [images],
  )
  const [activeIndex, setActiveIndex] = React.useState<number | null>(null)
  const [brokenKeys, setBrokenKeys] = React.useState<Set<string>>(() => new Set())

  const markBroken = React.useCallback((index: number, src: string) => {
    const key = `${index}:${src}`
    setBrokenKeys((prev) => {
      if (prev.has(key)) return prev
      const next = new Set(prev)
      next.add(key)
      return next
    })
  }, [])

  const resolvedIndex =
    activeIndex !== null && activeIndex >= 0 && activeIndex < safeImages.length ? activeIndex : null
  const activeImage = resolvedIndex !== null ? safeImages[resolvedIndex] : null

  React.useEffect(() => {
    if (resolvedIndex === null || safeImages.length <= 1) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault()
        setActiveIndex((cur) => (cur === null ? null : stepGalleryIndex(cur, -1, safeImages.length)))
      } else if (e.key === "ArrowRight") {
        e.preventDefault()
        setActiveIndex((cur) => (cur === null ? null : stepGalleryIndex(cur, 1, safeImages.length)))
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [resolvedIndex, safeImages.length])

  if (safeImages.length === 0) return null

  return (
    <div className="@container min-w-0 space-y-2">
      {safeTitle && <p className="text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{safeTitle}</p>}
      <div className="grid min-w-0 grid-cols-2 gap-2.5 @[28rem]:grid-cols-3 sm:gap-3">
        {safeImages.map((img, i) => {
          const isBroken = !isRenderableGallerySrc(img.src) || brokenKeys.has(`${i}:${img.src}`)
          return (
            <button
              key={`${i}-${img.src.slice(0, 32)}`}
              type="button"
              onClick={() => setActiveIndex(i)}
              aria-label={`View image ${i + 1} of ${safeImages.length}: ${img.alt}`}
              className="group flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card text-left outline-none transition-colors hover:border-foreground/25 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="relative block aspect-[4/3] w-full overflow-hidden bg-muted">
                {isBroken ? (
                  <span className="flex size-full flex-col items-center justify-center gap-1 bg-muted px-2 text-center text-muted-foreground">
                    <ImageOffIcon className="size-5 opacity-60" aria-hidden />
                    <span className="max-w-full truncate text-[11px]">Image unavailable</span>
                  </span>
                ) : (
                  <img
                    src={img.src}
                    alt={img.alt}
                    loading="lazy"
                    onError={() => markBroken(i, img.src)}
                    className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                  />
                )}
              </span>
              {img.caption && (
                <span
                  className="block w-full truncate border-t px-2.5 py-1.5 text-xs text-muted-foreground"
                  title={img.caption}
                >
                  {img.caption}
                </span>
              )}
            </button>
          )
        })}
      </div>

      <Dialog
        open={resolvedIndex !== null}
        onOpenChange={(open) => {
          if (!open) setActiveIndex(null)
        }}
      >
        {activeImage && resolvedIndex !== null && (
          <DialogContent className="max-h-[90vh] max-w-[calc(100%-1.5rem)] gap-3 overflow-y-auto p-4 sm:max-w-3xl sm:p-5">
            <DialogHeader className="pr-8 text-left">
              <DialogTitle className="text-sm font-medium leading-snug [overflow-wrap:anywhere]">
                {safeTitle ?? activeImage.alt}
              </DialogTitle>
              <DialogDescription className="text-xs tabular">
                Image {resolvedIndex + 1} of {safeImages.length}
              </DialogDescription>
            </DialogHeader>
            <div className="flex min-h-48 items-center justify-center overflow-hidden rounded-md border bg-muted/40">
              {!isRenderableGallerySrc(activeImage.src) || brokenKeys.has(`${resolvedIndex}:${activeImage.src}`) ? (
                <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-12 text-center text-muted-foreground">
                  <ImageOffIcon className="size-7 opacity-60" aria-hidden />
                  <p className="text-xs font-medium">Image unavailable</p>
                  <p className="max-w-sm text-xs opacity-80 [overflow-wrap:anywhere]">{activeImage.alt}</p>
                </div>
              ) : (
                <img
                  src={activeImage.src}
                  alt={activeImage.alt}
                  onError={() => markBroken(resolvedIndex, activeImage.src)}
                  className="max-h-[65vh] w-full object-contain"
                />
              )}
            </div>
            {activeImage.caption && (
              <p className="text-sm leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">
                {activeImage.caption}
              </p>
            )}
            {safeImages.length > 1 && (
              <div className="flex items-center justify-between gap-2 border-t pt-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label="Previous image"
                  onClick={() => setActiveIndex(stepGalleryIndex(resolvedIndex, -1, safeImages.length))}
                >
                  <ChevronLeftIcon className="size-4" aria-hidden />
                  Previous
                </Button>
                <span className="text-xs text-muted-foreground tabular">
                  {resolvedIndex + 1} / {safeImages.length}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label="Next image"
                  onClick={() => setActiveIndex(stepGalleryIndex(resolvedIndex, 1, safeImages.length))}
                >
                  Next
                  <ChevronRightIcon className="size-4" aria-hidden />
                </Button>
              </div>
            )}
          </DialogContent>
        )}
      </Dialog>
    </div>
  )
}
// ---------- accordion ----------
export function AccordionBlock({
  items,
  context,
}: {
  items: AccordionBlockItem[]
  context?: BlockContext
}) {
  if (items.length === 0) return null
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <Accordion type="multiple" defaultValue={[]}>
        {items.map((item, i) => {
          const nestedBlocks = item.blocks?.filter((b) => (b as Block).type !== "accordion") ?? []
          return (
            <AccordionItem
              key={`${i}-${item.title}`}
              value={`item-${i}`}
              className="border-b border-border/70 last:border-b-0"
            >
              <AccordionTrigger className="px-3.5 py-3 text-sm font-medium hover:bg-muted/40 hover:no-underline sm:px-4">
                <span className="min-w-0 flex-1 text-left leading-snug [overflow-wrap:anywhere]">{item.title}</span>
              </AccordionTrigger>
              <AccordionContent className="px-3.5 pt-0.5 pb-3.5 sm:px-4 sm:pb-4">
                <div className="space-y-4">
                  {item.body && item.body.trim().length > 0 && <Markdown body={item.body} />}
                  {nestedBlocks.length > 0 && <Blocks blocks={nestedBlocks} context={context} className="gap-4" />}
                </div>
              </AccordionContent>
            </AccordionItem>
          )
        })}
      </Accordion>
    </div>
  )
}

// ---------- stat_row ----------
function Sparkline({ data, className }: { data: number[]; className?: string }) {
  if (data.length < 2) return null
  const min = Math.min(...data)
  const max = Math.max(...data)
  const w = 64
  const h = 20
  const pts = data.map((d, i) => `${(i / (data.length - 1)) * w},${h - ((d - min) / (max - min || 1)) * h}`).join(" ")
  return (
    <svg viewBox={`-2 -2 ${w + 4} ${h + 4}`} className={cn("h-5 w-12 shrink-0 overflow-visible sm:w-16", className)} aria-hidden>
      <polygon points={`${pts} ${w},${h} 0,${h}`} fill="currentColor" opacity={0.15} stroke="none" />
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function StatRow({ stats }: Extract<Block, { type: "stat_row" }>) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))]">
      {stats.map((s, i) => (
        <div
          key={i}
          className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 bg-card px-3 py-2 sm:flex-col sm:flex-nowrap sm:items-stretch sm:justify-start sm:gap-1 sm:p-4"
        >
          <span className="min-w-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">{s.label}</span>
          <div className="ml-auto flex min-w-0 flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5 sm:contents">
            <div className="flex min-w-0 items-baseline gap-2 sm:flex-wrap sm:items-end sm:justify-between sm:gap-x-2 sm:gap-y-1">
              <span className="tabular text-base/5 font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-xl/7">
                {s.value}
              </span>
              {s.sparkline && <Sparkline data={s.sparkline} className={cn("hidden sm:block", toneText[s.tone ?? "neutral"])} />}
            </div>
            {s.delta && <span className={cn("tabular text-xs [overflow-wrap:anywhere]", toneText[s.tone ?? "neutral"])}>{s.delta}</span>}
          </div>
        </div>
      ))}
    </div>
  )
}

// ---------- table (sortable) ----------
type Cell = string | number | { value: string | number; tone: Tone }
const cellValue = (c: Cell) => (typeof c === "object" ? c.value : c)

function TableBlock({ columns, rows, caption }: Extract<Block, { type: "table" }>) {
  const [sort, setSort] = React.useState<{ key: string; dir: 1 | -1 } | null>(null)
  const sorted = React.useMemo(() => {
    if (!sort) return rows
    return [...rows].sort((a, b) => {
      const av = a[sort.key] !== undefined ? cellValue(a[sort.key]) : ""
      const bv = b[sort.key] !== undefined ? cellValue(b[sort.key]) : ""
      return (typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv))) * sort.dir
    })
  }, [rows, sort])
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border">
      {/* Mobile (<sm): stacked single-column rows so columns never squeeze */}
      <div className="divide-y sm:hidden">
        {sorted.map((row, i) => (
          <dl key={i} className="space-y-2 p-3 text-sm">
            {columns.map((col) => {
              const c = row[col.key]
              const tone = typeof c === "object" && c !== null ? c.tone : undefined
              return (
                <div key={col.key} className="min-w-0 space-y-0.5">
                  <dt className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{col.label}</dt>
                  <dd
                    className={cn(
                      "min-w-0 [overflow-wrap:anywhere]",
                      col.align === "right" && "tabular",
                      tone && cn(toneText[tone], "font-medium"),
                    )}
                  >
                    {c !== undefined && c !== null ? cellValue(c) : "-"}
                  </dd>
                </div>
              )
            })}
          </dl>
        ))}
        {caption && <p className="border-t bg-muted/30 px-3 py-2 text-center text-xs text-muted-foreground">{caption}</p>}
      </div>

      {/* sm+: sortable table with internal horizontal scroll for wide tables */}
      <div className="hidden sm:block">
        <Table className={columns.length > 2 ? "min-w-[28rem]" : undefined}>
          {caption && <TableCaption className="mt-0 border-t py-2 text-xs">{caption}</TableCaption>}
          <TableHeader className="bg-muted/50">
            <TableRow>
              {columns.map((col) => {
                const active = sort?.key === col.key
                const Icon = !active ? ArrowUpDownIcon : sort.dir === 1 ? ArrowUpIcon : ArrowDownIcon
                return (
                  <TableHead key={col.key} className={cn("h-9 text-xs whitespace-normal", col.align === "right" && "text-right")}>
                    <button
                      type="button"
                      className={cn("inline-flex items-center gap-1 hover:text-foreground", active && "text-foreground")}
                      onClick={() => setSort((s) => (s?.key === col.key ? (s.dir === 1 ? { key: col.key, dir: -1 } : null) : { key: col.key, dir: 1 }))}
                    >
                      {col.label}
                      <Icon className="size-3 opacity-60" />
                    </button>
                  </TableHead>
                )
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((row, i) => (
              <TableRow key={i}>
                {columns.map((col) => {
                  const c = row[col.key]
                  const tone = typeof c === "object" && c !== null ? c.tone : undefined
                  return (
                    <TableCell key={col.key} className={cn("whitespace-normal text-sm [overflow-wrap:anywhere]", col.align === "right" && "tabular text-right", tone && cn(toneText[tone], "font-medium"))}>
                      {c !== undefined && c !== null ? cellValue(c) : "-"}
                    </TableCell>
                  )
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

// ---------- timeline ----------
function TimelineBlock({ events }: Extract<Block, { type: "timeline" }>) {
  return (
    <ol className="relative space-y-4 pl-5 before:absolute before:top-1.5 before:bottom-1.5 before:left-[5px] before:w-px before:bg-border">
      {events.map((e, i) => (
        <li key={i} className="relative">
          <span className={cn("absolute top-1.5 -left-5 size-[11px] rounded-full border-2 border-background", e.tone ? toneBg[e.tone] : i === 0 ? "bg-primary" : "bg-muted-foreground/30")} />
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{e.title}</p>
            <time suppressHydrationWarning className="shrink-0 text-xs text-muted-foreground tabular" title={new Date(e.at).toLocaleString()}>
              {relative(e.at)}
            </time>
          </div>
          {e.detail && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{e.detail}</p>}
        </li>
      ))}
    </ol>
  )
}

// ---------- checklist ----------
function ChecklistBlock({ items }: Extract<Block, { type: "checklist" }>) {
  const done = items.filter((i) => i.done).length
  return (
    <div className="space-y-2">
      <ul className="space-y-1.5">
        {items.map((it, i) => (
          <li key={i} className="flex items-start gap-3 text-sm">
            <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[5px] border", it.done ? "border-primary bg-primary text-primary-foreground" : "border-input")}>
              {it.done && <CheckIcon className="size-3" strokeWidth={3} />}
            </span>
            <span className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", it.done && "text-muted-foreground line-through decoration-muted-foreground/40")}>{it.label}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground tabular">{done} of {items.length} done</p>
    </div>
  )
}

// ---------- diff_summary ----------
function DiffSummary({ files, href }: Extract<Block, { type: "diff_summary" }>) {
  const add = files.reduce((s, f) => s + f.added, 0)
  const rem = files.reduce((s, f) => s + f.removed, 0)
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-4 py-2 text-xs">
        <span className="flex items-center gap-1.5 font-medium"><FileDiffIcon className="size-3.5" />{files.length} files changed</span>
        <span className="tabular font-mono">
          <span className="text-success">+{add}</span> <span className="text-destructive">−{rem}</span>
        </span>
      </div>
      <ul className="divide-y">
        {files.map((f) => {
          const total = f.added + f.removed
          return (
            <li key={f.path} className="flex items-center gap-3 px-4 py-2 text-xs">
              <span className="min-w-0 flex-1 truncate font-mono">{f.path}</span>
              <span className="tabular font-mono text-success">+{f.added}</span>
              <span className="tabular font-mono text-destructive">−{f.removed}</span>
              <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-muted sm:flex">
                <span className="bg-success" style={{ width: `${total > 0 ? (f.added / total) * 100 : 0}%` }} />
                <span className="bg-destructive" style={{ width: `${total > 0 ? (f.removed / total) * 100 : 0}%` }} />
              </span>
            </li>
          )
        })}
      </ul>
      {href && (
        <a href={href} className="flex items-center gap-1 border-t px-4 py-2 text-xs font-medium text-primary hover:bg-muted/50">
          View diff on GitHub <ExternalLinkIcon className="size-3" />
        </a>
      )}
    </div>
  )
}

// ---------- quote ----------
function QuoteBlock({ body, author, source }: Extract<Block, { type: "quote" }>) {
  const safeHref = source?.href ? sanitizeHref(source.href) : null
  const external = safeHref ? isExternalHref(safeHref) : false
  return (
    <figure className="min-w-0 rounded-lg border-l-2 border-primary/60 bg-muted/40 py-3 pr-4 pl-4">
      <blockquote className="text-[0.95rem] leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">“{body}”</blockquote>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {author && <span className="min-w-0 [overflow-wrap:anywhere]">{author}</span>}
        {source?.label &&
          (safeHref ? (
            <a
              href={safeHref}
              target={external ? "_blank" : undefined}
              rel={external ? "noreferrer" : undefined}
              className="inline-flex min-w-0 items-center gap-1 font-medium text-primary hover:underline"
            >
              <LinkIcon kind={source.kind} className="size-3 shrink-0" />
              <span className="[overflow-wrap:anywhere]">{source.label}</span>
            </a>
          ) : (
            <span className="inline-flex min-w-0 items-center gap-1 font-medium text-muted-foreground">
              <LinkIcon kind={source.kind} className="size-3 shrink-0" />
              <span className="[overflow-wrap:anywhere]">{source.label}</span>
            </span>
          ))}
      </figcaption>
    </figure>
  )
}

// ---------- map ----------
function MapBlock({ label, address, query, lat, lng, href }: Extract<Block, { type: "map" }>) {
  const coords = formatMapCoords(lat, lng)
  const directionsUrl = buildMapDirectionsUrl({ href, query, lat, lng, address })
  const displayLabel = label?.trim() || address?.trim() || query?.trim() || coords || "Location"

  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-lg border bg-card">
      {/* Static stylized map surface: no external tiles, API keys, or network fetches */}
      <div
        aria-hidden
        className="relative flex h-20 items-center justify-center overflow-hidden border-b bg-muted/40 text-muted-foreground/25 sm:h-24"
      >
        <svg
          viewBox="0 0 360 120"
          preserveAspectRatio="xMidYMid slice"
          className="absolute inset-0 h-full w-full"
        >
          {/* Subtle city-block grid */}
          <path
            d="M0 30 H360 M0 60 H360 M0 90 H360 M60 0 V120 M120 0 V120 M180 0 V120 M240 0 V120 M300 0 V120"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            opacity="0.45"
          />
          {/* Stylized arterial roads */}
          <path
            d="M-10 98 C75 74, 130 68, 180 60 C235 51, 295 36, 370 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
            opacity="0.65"
          />
          <path
            d="M112 -8 C142 36, 162 50, 180 60 C206 75, 240 94, 278 128"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            opacity="0.55"
          />
        </svg>
        <span className="relative z-10 flex size-9 items-center justify-center rounded-full border border-primary/25 bg-background/95 text-primary shadow-xs ring-4 ring-primary/10">
          <MapPinIcon className="size-4" strokeWidth={2.25} />
        </span>
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3.5 py-3">
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm leading-snug font-medium text-foreground [overflow-wrap:anywhere]">{displayLabel}</p>
          {address && (
            <p className="text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere]">{address}</p>
          )}
          {coords && (
            <p className="font-mono text-[11px] leading-snug text-muted-foreground/80 tabular">{coords}</p>
          )}
        </div>
        {directionsUrl && (
          <a
            href={directionsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <NavigationIcon className="size-3.5 text-primary" />
            <span>Directions</span>
            <ExternalLinkIcon className="size-3 text-muted-foreground" />
          </a>
        )}
      </div>
    </div>
  )
}

// ---------- countdown ----------
const countdownToneMeta: Record<CountdownState["tone"], { border: string; value: string; bar: string }> = {
  neutral: { border: "border-border", value: "text-foreground", bar: "bg-primary/65" },
  warn: { border: "border-warning/40", value: "text-warning", bar: "bg-warning" },
  bad: { border: "border-destructive/40", value: "text-destructive", bar: "bg-destructive" },
}

const COUNTDOWN_TICK_MS = 30_000

function CountdownBlock({ label, target, start, note }: Extract<Block, { type: "countdown" }>) {
  // SSR-safe: `now` starts null so server HTML and initial client hydration match identically.
  // On mount, immediately compute live remaining time and tick every 30s client-side only.
  const [now, setNow] = React.useState<number | null>(null)

  React.useEffect(() => {
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), COUNTDOWN_TICK_MS)
    return () => window.clearInterval(id)
  }, [])

  const targetValid = parseIsoDateMs(target) !== null
  const state = now !== null ? countdownState(target, start, now) : null
  const tone = state?.tone ?? "neutral"
  const style = countdownToneMeta[tone] ?? countdownToneMeta.neutral
  const pct = state ? Math.round(state.progress * 100) : 0
  const formattedTarget = formatCountdownTarget(target)

  const displayText = state
    ? state.display
    : targetValid
      ? "\u00A0"
      : typeof target === "string" && target.trim()
        ? target.trim()
        : "Invalid date"

  return (
    <div className={cn("flex min-w-0 max-w-full flex-col gap-2 rounded-lg border bg-card px-3.5 py-3 sm:p-4", style.border)}>
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className="min-w-0 text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{label}</p>
        {formattedTarget.text &&
          (formattedTarget.isDateOnly ? (
            <time dateTime={target} className="shrink-0 text-xs text-muted-foreground tabular">
              {formattedTarget.text}
            </time>
          ) : (
            // Local timezone formatting for ISO datetimes can differ between SSR server and browser
            <time suppressHydrationWarning dateTime={target} className="shrink-0 text-xs text-muted-foreground tabular">
              {formattedTarget.text}
            </time>
          ))}
      </div>
      <p
        className={cn(
          "tabular text-xl leading-none font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-2xl",
          style.value,
        )}
      >
        {displayText}
      </p>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div
          className={cn("h-full rounded-full transition-[width] duration-500", style.bar)}
          style={{ width: `${pct}%` }}
        />
      </div>
      {note && <p className="text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere]">{note}</p>}
    </div>
  )
}

// ---------- progress ----------
function ProgressBlock({ label, value, max, tone, note }: Extract<Block, { type: "progress" }>) {
  const pct = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0
  const complete = value >= max
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
        <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{label}</span>
        <span className="shrink-0 tabular text-xs text-muted-foreground">
          {value.toLocaleString()} / {max.toLocaleString()} · {pct}%
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full transition-[width] duration-700", complete && tone !== "bad" ? "bg-success" : tone ? toneBg[tone] : "bg-primary", tone === "neutral" && "bg-muted-foreground/40")}
          style={{ width: `${pct}%` }}
        />
      </div>
      {note && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{note}</p>}
    </div>
  )
}

// ---------- key_value ----------
function KeyValue({ items }: Extract<Block, { type: "key_value" }>) {
  return (
    <dl className="grid min-w-0 grid-cols-1 gap-y-2.5 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-x-4 sm:gap-y-2">
      {items.map((it, i) => (
        <div key={`${i}-${it.key}`} className="min-w-0 space-y-0.5 sm:contents">
          <dt className="min-w-0 text-xs text-muted-foreground [overflow-wrap:anywhere] sm:text-sm">{it.key}</dt>
          <dd className="min-w-0 font-medium [overflow-wrap:anywhere]">{it.value}</dd>
        </div>
      ))}
    </dl>
  )
}

// ---------- image ----------
function ImageBlock({ src, caption, alt }: Extract<Block, { type: "image" }>) {
  return (
    <figure className="space-y-1.5">
      <img src={src} alt={alt} className="w-full rounded-lg border bg-muted object-cover" />
      {caption && <figcaption className="text-xs text-muted-foreground">{caption}</figcaption>}
    </figure>
  )
}

// ---------- link_list ----------
function LinkList({ title, links }: { title?: string; links: Link[] }) {
  return (
    <div className="space-y-1.5">
      {title && <p className="text-xs font-medium text-muted-foreground">{title}</p>}
      <ul className="space-y-0.5">
        {links.map((l) => (
          <li key={l.label}>
            <a href={l.href} className="group flex items-center gap-2 rounded-md px-2 py-1.5 -mx-2 text-sm hover:bg-muted">
              <LinkIcon kind={l.kind} className="size-3.5 text-muted-foreground" />
              <span className="flex-1 truncate">{l.label}</span>
              <ExternalLinkIcon className="size-3 text-muted-foreground opacity-0 group-hover:opacity-100" />
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---------- callout ----------
const calloutStyles = {
  info: { icon: InfoIcon, cls: "border-info/30 bg-info/5 [&_svg]:text-info" },
  warn: { icon: TriangleAlertIcon, cls: "border-warning/40 bg-warning/8 [&_svg]:text-warning" },
  risk: { icon: ShieldAlertIcon, cls: "border-destructive/30 bg-destructive/5 [&_svg]:text-destructive" },
  money: { icon: BanknoteIcon, cls: "border-primary/30 bg-primary/6 [&_svg]:text-primary" },
  deadline: { icon: AlarmClockIcon, cls: "border-primary/30 bg-primary/6 [&_svg]:text-primary" },
}
// Agents sometimes push the generic Tone vocabulary (ok/warn/bad/neutral)
// here instead of callout tones; map those and fall back to info rather
// than crashing the whole page on an unknown tone.
const calloutToneAliases: Record<string, keyof typeof calloutStyles> = {
  bad: "risk",
  error: "risk",
  danger: "risk",
  warning: "warn",
  ok: "info",
  success: "info",
  neutral: "info",
}
function Callout({ tone, title, body }: Extract<Block, { type: "callout" }>) {
  const s = calloutStyles[tone] ?? calloutStyles[calloutToneAliases[tone as string]] ?? calloutStyles.info
  return (
    <div className={cn("flex min-w-0 gap-3 rounded-lg border p-4", s.cls)}>
      <s.icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-medium [overflow-wrap:anywhere]">{title}</p>
        {body && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{body}</p>}
      </div>
    </div>
  )
}

// ---------- comparison ----------
function ComparisonCell({ cell }: { cell: string | string[] | undefined }) {
  if (cell === undefined || cell === "")
    return <span className="text-muted-foreground">-</span>
  if (Array.isArray(cell))
    return (
      <ul className="space-y-1">
        {cell.map((item, i) => (
          <li key={i} className="flex gap-1.5">
            <span className="mt-[7px] size-1 shrink-0 rounded-full bg-muted-foreground/50" />
            <span><MarkdownLite body={item} /></span>
          </li>
        ))}
      </ul>
    )
  return <MarkdownLite body={cell} />
}

function ComparisonBlock({ columns, rows, context }: Extract<Block, { type: "comparison" }> & { context?: BlockContext }) {
  const [selected, setSelected] = React.useState<string | null>(null)
  const [pending, setPending] = React.useState<PendingPick | null>(null)
  const disabled = context?.disabled
  // Tapping a column chooses that option: but every pick confirms first,
  // so the tap only opens the dialog; the commit happens in confirmPick.
  const pick = (col: Extract<Block, { type: "comparison" }>["columns"][number]) => {
    if (disabled) return
    const option = context?.options?.find((o) => o.id === col.optionId) ?? { id: col.optionId, label: col.label, recommended: col.recommended }
    if (context?.confirmPicks === false) {
      setSelected(col.optionId)
      context?.onPickOption?.(col.optionId)
      return
    }
    setPending({ option })
  }
  const confirmPick = (p: PendingPick) => {
    setSelected(p.option.id)
    setPending(null)
    context?.onPickOption?.(p.option.id, p.value)
  }
  return (
    <div className="min-w-0" onMouseEnter={preloadDialogs} onFocus={preloadDialogs}>
      {/* Mobile (<sm): stacked single-column option cards */}
      <div className="space-y-3 sm:hidden">
        {columns.map((col) => (
          <div
            key={col.optionId}
            className={cn(
              "min-w-0 overflow-hidden rounded-lg border bg-card",
              col.recommended && "border-primary/35 bg-primary/[0.02]",
              selected === col.optionId && "ring-2 ring-primary/50",
            )}
          >
            <button
              type="button"
              data-option-id={col.optionId}
              disabled={disabled}
              aria-label={`Choose ${col.label}`}
              onClick={() => pick(col)}
              className={cn(
                "flex w-full flex-col gap-2 border-b bg-muted/40 p-3 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
                col.recommended && "bg-primary/[0.05]",
                !disabled && "hover:bg-muted/65",
              )}
            >
              {col.image && (
                <span className="flex flex-col gap-1">
                  <img src={col.image.src} alt={col.image.alt} className="h-28 w-full rounded-md border bg-muted object-cover" />
                  {col.image.caption && (
                    <span className="text-[11px] font-normal text-muted-foreground [overflow-wrap:anywhere]">
                      {col.image.caption}
                    </span>
                  )}
                </span>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{col.label}</span>
                {col.recommended && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-primary">
                    <SparklesIcon className="size-3" />
                    Recommended
                  </span>
                )}
              </div>
            </button>
            <dl className="divide-y px-3">
              {rows.map((row) => (
                <div key={row.criterion} className="min-w-0 space-y-0.5 py-2.5 text-sm">
                  <dt className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{row.criterion}</dt>
                  <dd className="min-w-0 [overflow-wrap:anywhere]">
                    <ComparisonCell cell={row.cells[col.optionId]} />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>

      {/* sm+: side-by-side comparison table */}
      <div className="hidden overflow-hidden rounded-lg border sm:block">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead className="h-auto w-24 align-top whitespace-normal">
                <span className="text-xs text-muted-foreground">Criterion</span>
              </TableHead>
              {columns.map((col) => (
                <TableHead key={col.optionId} className={cn("h-auto min-w-36 align-top whitespace-normal p-2", col.recommended && "bg-primary/[0.04]")}>
                  <button
                    type="button"
                    data-option-id={col.optionId}
                    disabled={disabled}
                    aria-label={`Choose ${col.label}`}
                    onClick={() => pick(col)}
                    className={cn(
                      "flex w-full flex-col gap-2 rounded-md p-1 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
                      !disabled && "hover:bg-background/70",
                      selected === col.optionId && "ring-2 ring-primary/50",
                    )}
                  >
                    {col.image && (
                      <span className="flex flex-col gap-1">
                        <img src={col.image.src} alt={col.image.alt} className="h-20 w-full rounded-md border bg-muted object-cover" />
                        {col.image.caption && <span className="text-[11px] font-normal text-muted-foreground">{col.image.caption}</span>}
                      </span>
                    )}
                    <span className="text-sm font-medium">{col.label}</span>
                    {col.recommended && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                        <SparklesIcon className="size-3" />
                        Recommended
                      </span>
                    )}
                  </button>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.criterion}>
                <TableCell className="font-medium whitespace-normal">{row.criterion}</TableCell>
                {columns.map((col) => (
                  <TableCell key={col.optionId} className={cn("min-w-36 text-sm whitespace-normal [overflow-wrap:anywhere]", col.recommended && "bg-primary/[0.03]")}>
                    <ComparisonCell cell={row.cells[col.optionId]} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ConfirmPickDialog agent={context?.sourceAgent ?? "sage"} pending={pending} onCancel={() => setPending(null)} onConfirm={confirmPick} />
    </div>
  )
}

// ---------- code ----------
function CodeBlock({ code, language, title, lineNumbers, highlightLines, maxLines }: Extract<Block, { type: "code" }>) {
  const [expanded, setExpanded] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const allLines = code.replace(/\n$/, "").split("\n")
  const limit = maxLines ?? 12
  const collapsed = !expanded && allLines.length > limit
  const visible = collapsed ? allLines.slice(0, limit) : allLines
  const copy = async () => {
    if (await copyText(code)) {
      setCopied(true)
      toast("Copied code")
      setTimeout(() => setCopied(false), 1500)
    } else {
      toast.error("Copy failed, select the code and copy manually")
    }
  }
  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-lg border">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-4 py-2">
        <span className="min-w-0 truncate font-mono text-xs font-medium">{title ?? language ?? "Code"}</span>
        <span className="flex shrink-0 items-center gap-1">
          {language && <span className="font-mono text-[11px] text-muted-foreground">{language}</span>}
          <Button size="icon-xs" variant="ghost" onClick={copy} aria-label="Copy code">
            {copied ? <CheckIcon /> : <CopyIcon />}
          </Button>
        </span>
      </div>
      <pre className="max-w-full overflow-x-auto bg-muted/30 p-3 font-mono text-xs leading-relaxed">
        {visible.map((line, i) => {
          const n = i + 1
          let cls = ""
          if (language === "diff") {
            if (line.startsWith("+") && !line.startsWith("+++")) cls = "text-success"
            else if (line.startsWith("-") && !line.startsWith("---")) cls = "text-destructive"
          } else if (language === "log") {
            if (line.includes("ERROR") || line.includes("FAIL")) cls = "font-medium text-destructive"
            else if (line.includes("WARN")) cls = "text-warning"
          }
          return (
            <span key={i} className={cn("-mx-1 flex gap-3 rounded-[3px] px-1", highlightLines?.includes(n) && "bg-warning/15")}>
              {lineNumbers && <span className="w-6 shrink-0 text-right text-muted-foreground/60 tabular select-none">{n}</span>}
              <code className={cn("whitespace-pre", cls)}>{line || " "}</code>
            </span>
          )
        })}
      </pre>
      {allLines.length > limit && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="flex w-full items-center justify-center gap-1 border-t py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
        >
          <ChevronDownIcon className={cn("size-3.5 transition-transform", expanded && "rotate-180")} />
          {expanded ? "Show fewer lines" : `Show all ${allLines.length} lines (${allLines.length - limit} more)`}
        </button>
      )}
    </div>
  )
}

// ---------- results ----------
const resultStatusMeta: Record<"pass" | "fail" | "flake" | "skip" | "pending", { label: string; badge: string }> = {
  pass: { label: "Pass", badge: "border-success/40 bg-success/10 text-success" },
  fail: { label: "Fail", badge: "border-destructive/40 bg-destructive/10 text-destructive" },
  flake: { label: "Flake", badge: "border-warning/40 bg-warning/10 text-warning" },
  skip: { label: "Skip", badge: "border-border bg-muted text-muted-foreground" },
  pending: { label: "Pending", badge: "border-border bg-muted text-muted-foreground" },
}

function ResultStatusIcon({ status }: { status: "pass" | "fail" | "flake" | "skip" | "pending" }) {
  if (status === "pass")
    return <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success/15 text-success"><CheckIcon className="size-3" strokeWidth={3} /></span>
  if (status === "fail")
    return <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-destructive/15 text-destructive"><XIcon className="size-3" strokeWidth={3} /></span>
  if (status === "flake")
    return <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning"><TriangleAlertIcon className="size-3" /></span>
  if (status === "pending")
    return <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><ClockIcon className="size-3" /></span>
  return <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><span className="block h-0.5 w-2.5 rounded-full bg-current" /></span>
}

function ResultsBlock({ rows }: Extract<Block, { type: "results" }>) {
  const count = (s: string) => rows.filter((r) => r.status === s).length
  const summary: { label: string; n: number; cls: string }[] = [
    { label: "passed", n: count("pass"), cls: "text-success" },
    { label: "failed", n: count("fail"), cls: count("fail") ? "font-medium text-destructive" : "text-muted-foreground" },
    { label: "flaky", n: count("flake"), cls: count("flake") ? "text-warning" : "text-muted-foreground" },
    { label: "skipped", n: count("skip"), cls: "text-muted-foreground" },
    { label: "pending", n: count("pending"), cls: "text-muted-foreground" },
  ]
  return (
    <div className="@container overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b bg-muted/50 px-4 py-2 text-xs tabular">
        {summary.filter((s) => s.n > 0 || s.label === "passed").map((s, i) => (
          <React.Fragment key={s.label}>
            {i > 0 && <span className="text-muted-foreground/50">·</span>}
            <span className={s.cls}>{s.n} {s.label}</span>
          </React.Fragment>
        ))}
      </div>
      <ul className="divide-y">
        {rows.map((r, i) => (
          <li key={i} className={cn("flex items-start gap-3 px-4 py-2", r.status === "fail" && "bg-destructive/[0.06]", r.status === "flake" && "bg-warning/[0.06]")}>
            <span className="mt-0.5"><ResultStatusIcon status={r.status} /></span>
            <span className="min-w-0 flex-1">
              {r.href ? (
                <a href={r.href} className="group inline-flex max-w-full items-center gap-1 text-sm font-medium hover:underline hover:underline-offset-4">
                  <span className="truncate">{r.name}</span>
                  <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                </a>
              ) : (
                <span className="block text-sm font-medium [overflow-wrap:anywhere]">{r.name}</span>
              )}
              {r.detail && <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.detail}</span>}
            </span>
            {r.meta && <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular">{r.meta}</span>}
            <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium @max-[24rem]:hidden", resultStatusMeta[r.status].badge)}>{resultStatusMeta[r.status].label}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---------- agenda ----------
const agendaStatusMeta: Record<"confirmed" | "tentative" | "conflict", { label: string; badge: string }> = {
  confirmed: { label: "Confirmed", badge: "border-success/40 bg-success/10 text-success" },
  tentative: { label: "Tentative", badge: "border-warning/40 bg-warning/10 text-warning" },
  conflict: { label: "Conflict", badge: "border-destructive/40 bg-destructive/10 text-destructive" },
}

/** "8:56–10:26 PM" when both ends share a meridiem, else "11:30 AM – 12:15 PM". */
function clockRange(at: string, end?: string) {
  const start = clock(at)
  if (!end) return start
  const finish = clock(end)
  return start.slice(-2) === finish.slice(-2) ? `${start.slice(0, -3)}–${finish}` : `${start} – ${finish}`
}

function AgendaBlock({ items }: Extract<Block, { type: "agenda" }>) {
  const sorted = [...items].sort((a, b) => +new Date(a.at) - +new Date(b.at))
  return (
    <ol className="divide-y overflow-hidden rounded-lg border">
      {sorted.map((item, i) => {
        const status = item.status ?? "confirmed"
        const meta = [item.location, item.who ? agentName(item.who) : undefined].filter(Boolean).join(" · ")
        const day = new Date(item.at).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })
        return (
          <li key={i} className={cn("px-4 py-3", status === "conflict" && "bg-destructive/[0.06]")}>
            <div className="flex items-start justify-between gap-3">
              {item.href ? (
                <a href={item.href} className="group inline-flex min-w-0 items-center gap-1 text-sm font-medium leading-snug hover:underline hover:underline-offset-4">
                  <span className="[overflow-wrap:anywhere]">{item.title}</span>
                  <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                </a>
              ) : (
                <span className="min-w-0 text-sm font-medium leading-snug [overflow-wrap:anywhere]">{item.title}</span>
              )}
              <span className={cn("mt-px shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium", agendaStatusMeta[status].badge)}>{agendaStatusMeta[status].label}</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              <time suppressHydrationWarning dateTime={item.at} title={new Date(item.at).toLocaleString()} className="tabular">
                <span className="font-medium whitespace-nowrap text-foreground/80">{clockRange(item.at, item.end)}</span>
                {" · "}
                {day}
              </time>
              {meta && <>{" · "}{meta}</>}
            </p>
          </li>
        )
      })}
    </ol>
  )
}

// ---------- file ----------
function FileBlock({ attachment_id, context }: Extract<Block, { type: "file" }> & { context?: BlockContext }) {
  const a = context?.attachments?.find((x) => x.id === attachment_id)
  if (!a)
    return (
      <div className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
        <PaperclipIcon className="size-3.5 shrink-0" />
        <span className="truncate">Attachment <code className="font-mono">{attachment_id}</code> not found</span>
      </div>
    )
  const Icon = a.mime === "text/csv" ? FileSpreadsheetIcon : a.mime === "image/png" ? ImageIcon : FileTextIcon
  const previewLabel = a.mime === "application/pdf" ? "PDF preview" : a.mime === "text/csv" ? "CSV preview" : a.mime.startsWith("image/") ? "Image preview" : "Text preview"
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex h-28 flex-col items-center justify-center gap-2 border-b bg-muted/40 px-4">
        <Icon className="size-7 text-muted-foreground/60" />
        <span className="text-xs text-muted-foreground">{previewLabel}</span>
        <span className="w-44 space-y-1.5" aria-hidden>
          <span className="block h-1.5 rounded-full bg-muted-foreground/15" />
          <span className="block h-1.5 w-4/5 rounded-full bg-muted-foreground/15" />
          <span className="block h-1.5 w-3/5 rounded-full bg-muted-foreground/15" />
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-3 px-4 py-2.5">
        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md", a.mime === "text/csv" ? "bg-success/10 text-success" : "bg-muted text-muted-foreground")}>
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{a.name}</span>
          <span className="block text-xs text-muted-foreground tabular">{a.size} · {a.mime} · from {agentName(a.from)}</span>
        </span>
        <Button size="xs" variant="ghost" className="shrink-0" onClick={() => toast(`Opened ${a.name}`)}>
          <ExternalLinkIcon />
          Open
        </Button>
        <Button size="xs" variant="outline" className="shrink-0" onClick={() => toast.success(`Downloaded ${a.name}`)}>
          <DownloadIcon />
          Download
        </Button>
      </div>
    </div>
  )
}

// ---------- chart ----------
const ChartBlockLazy = React.lazy(() => import("./chart-block").then((m) => ({ default: m.ChartBlock })))

/** Chart blocks load recharts only when near the viewport. The grey
 * skeleton reserves the chart's exact box (h-full, min-h-48, flex-1),
 * so there is no layout shift when the real chart swaps in. SSR
 * renders the skeleton; the chart chunk is never preloaded. */
function LazyChartBlock(props: Extract<Block, { type: "chart" }>) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [near, setNear] = React.useState(false)
  React.useEffect(() => {
    const el = ref.current
    if (!el || near) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true)
          io.disconnect()
        }
      },
      { rootMargin: "240px" },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [near])
  if (!near) {
    return <div ref={ref} aria-hidden className="h-full min-h-48 w-full min-w-0 max-w-full flex-1 animate-pulse rounded-lg bg-muted-foreground/15" />
  }
  return (
    <React.Suspense
      fallback={<div aria-hidden className="h-full min-h-48 w-full min-w-0 max-w-full flex-1 animate-pulse rounded-lg bg-muted-foreground/15" />}
    >
      <ChartBlockLazy {...props} />
    </React.Suspense>
  )
}

// ---------- dispatcher ----------
export function BlockView({ block, context }: { block: Block; context?: BlockContext }) {
  switch (block.type) {
    case "text":
      return <TextBlock {...block} />
    case "stat_row":
      return <StatRow {...block} />
    case "table":
      return <TableBlock {...block} />
    case "timeline":
      return <TimelineBlock {...block} />
    case "checklist":
      return <ChecklistBlock {...block} />
    case "diff_summary":
      return <DiffSummary {...block} />
    case "quote":
      return <QuoteBlock {...block} />
    case "progress":
      return <ProgressBlock {...block} />
    case "key_value":
      return <KeyValue {...block} />
    case "image":
      return <ImageBlock {...block} />
    case "link_list":
      return <LinkList {...block} />
    case "callout":
      return <Callout {...block} />
    case "comparison":
      return <ComparisonBlock {...block} context={context} />
    case "code":
      return <CodeBlock {...block} />
    case "results":
      return <ResultsBlock {...block} />
    case "agenda":
      return <AgendaBlock {...block} />
    case "file":
      return <FileBlock {...block} context={context} />
    case "chart":
      return <LazyChartBlock {...block} />
    case "divider":
      return <DividerBlock {...block} />
    case "badge_row":
      return <BadgeRowBlock {...block} />
    case "before_after":
      return <BeforeAfterBlock {...block} />
    case "metric":
      return <MetricBlock {...block} />
    case "steps":
      return <StepsBlock {...block} />
    case "key_points":
      return <KeyPointsBlock {...block} />
    case "calendar":
      return <CalendarBlockView {...block} context={context} />
    case "map":
      return <MapBlock {...block} />
    case "countdown":
      return <CountdownBlock {...block} />
    case "diff":
      return <DiffBlock {...block} />
    case "gallery":
      return <GalleryBlock {...block} />
    case "poll":
      return <PollBlockView block={block} context={context} />
    case "form":
      return <FormBlockView block={block} context={context} />
    case "accordion":
      return <AccordionBlock items={block.items} context={context} />
    default:
      return null
  }
}

export function Blocks({ blocks, className, context }: { blocks: Block[]; className?: string; context?: BlockContext }) {
  // Consecutive images render as a grid (A/B/C choices, before/after).
  const groups: Block[][] = []
  for (const b of blocks) {
    const last = groups[groups.length - 1]
    if (b.type === "image" && last?.[0].type === "image") last.push(b)
    else groups.push([b])
  }
  return (
    <div className={cn("flex min-w-0 flex-col gap-5", className)}>
      {groups.map((g, i) =>
        g.length > 1 ? (
          <div key={i} className={cn("grid grid-cols-1 gap-3", g.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
            {g.map((b, j) => <BlockView key={j} block={b} context={context} />)}
          </div>
        ) : g[0].type === "chart" ? (
          // A lone chart fills whatever height its card gives the blocks
          // area (flex-1 chain from DashboardCard), instead of sitting at a
          // fixed short height in a tall card.
          <div key={i} className="flex min-h-0 min-w-0 flex-1 flex-col">
            <BlockView block={g[0]} context={context} />
          </div>
        ) : (
          <BlockView key={i} block={g[0]} context={context} />
        ),
      )}
    </div>
  )
}
