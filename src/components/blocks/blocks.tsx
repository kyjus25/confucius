import * as React from "react"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"
import {
  AlarmClockIcon,
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  BanknoteIcon,
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileDiffIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  ImageIcon,
  InfoIcon,
  PaperclipIcon,
  ShieldAlertIcon,
  SparklesIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react"
import { toast } from "sonner"
import type { AgentId, Attachment, Block, Link, Option, Tone } from "@/lib/types"
import { cn } from "@/lib/utils"
import { clock, relative } from "@/lib/format"
import { agentName } from "@/lib/agents"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { LinkIcon } from "@/components/ticket/link-icon"
import { ConfirmPickDialog, type PendingPick } from "@/components/ticket/actions"

/** Ticket-scoped context threaded through Blocks so interactive blocks
 * (comparison, file) can act on the ticket they belong to. */
export interface BlockContext {
  ticketId?: string
  sourceAgent?: AgentId
  attachments?: Attachment[]
  options?: Option[]
  /** Commit callback. For single-question tickets it fires only after the
   * block's confirm dialog passes; on multi-question tickets confirmPicks is
   * false and it merely records the answer in the stepper (one confirm at
   * the end covers all answers). */
  onPickOption?: (optionId: string, value?: string) => void
  confirmPicks?: boolean
  disabled?: boolean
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

// ---------- text: markdown-lite (**bold**, *em*, `code`, [link](href)) ----------
function MarkdownLite({ body }: { body: string }) {
  const parts = body.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g)
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith("**")) return <strong key={i} className="font-semibold text-foreground">{p.slice(2, -2)}</strong>
        if (p.startsWith("`")) return <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{p.slice(1, -1)}</code>
        if (p.startsWith("[")) {
          const m = p.match(/\[([^\]]+)\]\(([^)]+)\)/)!
          return <a key={i} href={m[2]} className="font-medium text-primary underline-offset-4 hover:underline">{m[1]}</a>
        }
        if (p.startsWith("*") && p.endsWith("*") && p.length > 2) return <em key={i}>{p.slice(1, -1)}</em>
        return <React.Fragment key={i}>{p}</React.Fragment>
      })}
    </>
  )
}
export { MarkdownLite }

function TextBlock({ body }: { body: string }) {
  return (
    <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
      {body.split(/\n\n+/).map((para, i) => (
        <p key={i}><MarkdownLite body={para} /></p>
      ))}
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
    <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] overflow-hidden rounded-lg border sm:grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))]">
      {stats.map((s, i) => (
        <div key={i} className={cn("flex min-w-0 flex-col gap-1 border-b border-r p-3 last:border-r-0 sm:p-4 sm:border-b-0 [&:nth-child(2n)]:border-r-0 sm:[&:nth-child(2n)]:border-r sm:last:border-r-0", stats.length % 2 === 1 && i === stats.length - 1 && "col-span-2 border-r-0 sm:col-span-1")}>
          <span className="text-xs text-muted-foreground">{s.label}</span>
          <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
            <span className="tabular text-xl font-semibold tracking-tight">{s.value}</span>
            {s.sparkline && <Sparkline data={s.sparkline} className={toneText[s.tone ?? "neutral"]} />}
          </div>
          {s.delta && <span className={cn("tabular text-xs", toneText[s.tone ?? "neutral"])}>{s.delta}</span>}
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
      const av = cellValue(a[sort.key])
      const bv = cellValue(b[sort.key])
      return (typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv))) * sort.dir
    })
  }, [rows, sort])
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border">
      <Table className={columns.length > 2 ? "sm:min-w-[28rem]" : undefined}>
        {caption && <TableCaption className="mt-0 border-t py-2 text-xs">{caption}</TableCaption>}
        <TableHeader className="bg-muted/50">
          <TableRow>
            {columns.map((col) => {
              const active = sort?.key === col.key
              const Icon = !active ? ArrowUpDownIcon : sort.dir === 1 ? ArrowUpIcon : ArrowDownIcon
              return (
                <TableHead key={col.key} className={cn("h-9 text-xs whitespace-normal", col.align === "right" && "text-right")}>
                  <button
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
                const tone = typeof c === "object" ? c.tone : undefined
                return (
                  <TableCell key={col.key} className={cn("whitespace-normal text-sm break-words", col.align === "right" && "tabular text-right", tone && cn(toneText[tone], "font-medium"))}>
                    {cellValue(c)}
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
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
            <p className="text-sm font-medium">{e.title}</p>
            <time className="text-xs text-muted-foreground tabular" title={new Date(e.at).toLocaleString()}>
              {relative(e.at)}
            </time>
          </div>
          {e.detail && <p className="text-xs text-muted-foreground">{e.detail}</p>}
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
            <span className={cn(it.done && "text-muted-foreground line-through decoration-muted-foreground/40")}>{it.label}</span>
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
                <span className="bg-success" style={{ width: `${(f.added / total) * 100}%` }} />
                <span className="bg-destructive" style={{ width: `${(f.removed / total) * 100}%` }} />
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
  return (
    <figure className="rounded-lg border-l-2 border-primary/60 bg-muted/40 py-3 pr-4 pl-4">
      <blockquote className="text-[0.95rem] leading-relaxed text-foreground/90">“{body}”</blockquote>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span>{author}</span>
        <a href={source.href} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          <LinkIcon kind={source.kind} className="size-3" />
          {source.label}
        </a>
      </figcaption>
    </figure>
  )
}

// ---------- progress ----------
function ProgressBlock({ label, value, max, tone, note }: Extract<Block, { type: "progress" }>) {
  const pct = Math.round((value / max) * 100)
  const complete = value >= max
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular text-xs text-muted-foreground">
          {value.toLocaleString()} / {max.toLocaleString()} · {pct}%
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full transition-[width] duration-700", complete && tone !== "bad" ? "bg-success" : tone ? toneBg[tone] : "bg-primary", tone === "neutral" && "bg-muted-foreground/40")}
          style={{ width: `${pct}%` }}
        />
      </div>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}

// ---------- key_value ----------
function KeyValue({ items }: Extract<Block, { type: "key_value" }>) {
  return (
    <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-2 text-sm">
      {items.map((it) => (
        <React.Fragment key={it.key}>
          <dt className="min-w-0 break-words text-muted-foreground">{it.key}</dt>
          <dd className="min-w-0 break-words font-medium">{it.value}</dd>
        </React.Fragment>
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
function Callout({ tone, title, body }: Extract<Block, { type: "callout" }>) {
  const s = calloutStyles[tone]
  return (
    <div className={cn("flex gap-3 rounded-lg border p-4", s.cls)}>
      <s.icon className="mt-0.5 size-4 shrink-0" />
      <div className="space-y-0.5">
        <p className="text-sm font-medium">{title}</p>
        {body && <p className="text-sm text-muted-foreground">{body}</p>}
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
    <div className="min-w-0">
      <div className="overflow-hidden rounded-lg border">
        <Table className="table-fixed sm:table-auto">
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead className="h-auto w-[22%] align-top whitespace-normal sm:w-24">
                <span className="text-xs text-muted-foreground">Criterion</span>
              </TableHead>
              {columns.map((col) => (
                <TableHead key={col.optionId} className={cn("h-auto min-w-0 align-top whitespace-normal p-2 sm:min-w-36", col.recommended && "bg-primary/[0.04]")}>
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
                        <img src={col.image.src} alt={col.image.alt} className="h-16 w-full rounded-md border bg-muted object-cover sm:h-20" />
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
                  <TableCell key={col.optionId} className={cn("min-w-0 text-sm whitespace-normal break-words sm:min-w-36", col.recommended && "bg-primary/[0.03]")}>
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
  const copy = () => {
    navigator.clipboard?.writeText(code)
    setCopied(true)
    toast("Copied code")
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-4 py-2">
        <span className="min-w-0 truncate font-mono text-xs font-medium">{title ?? language ?? "Code"}</span>
        <span className="flex shrink-0 items-center gap-1">
          {language && <span className="font-mono text-[11px] text-muted-foreground">{language}</span>}
          <Button size="icon-xs" variant="ghost" onClick={copy} aria-label="Copy code">
            {copied ? <CheckIcon /> : <CopyIcon />}
          </Button>
        </span>
      </div>
      <pre className="overflow-x-auto bg-muted/30 p-3 font-mono text-xs leading-relaxed">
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
              <code className={cn("min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] sm:whitespace-pre", cls)}>{line || " "}</code>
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
                <a href={r.href} className="group inline-flex items-center gap-1 text-sm font-medium hover:underline hover:underline-offset-4">
                  <span className="truncate">{r.name}</span>
                  <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                </a>
              ) : (
                <span className="text-sm font-medium">{r.name}</span>
              )}
              {r.detail && <span className="block text-xs text-muted-foreground">{r.detail}</span>}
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
                  <span>{item.title}</span>
                  <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                </a>
              ) : (
                <span className="min-w-0 text-sm font-medium leading-snug">{item.title}</span>
              )}
              <span className={cn("mt-px shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium", agendaStatusMeta[status].badge)}>{agendaStatusMeta[status].label}</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              <time dateTime={item.at} title={new Date(item.at).toLocaleString()} className="tabular">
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
function ChartBlock({ variant, series, data, x, goal, unit }: Extract<Block, { type: "chart" }>) {
  const config = Object.fromEntries(series.map((s, i) => [s.key, { label: s.label, color: `var(--chart-${i + 1})` }])) as ChartConfig
  const values = data.flatMap((d) => series.map((s) => Number(d[s.key])))
  const lo = Math.min(...values, goal ?? Infinity)
  const hi = Math.max(...values, goal ?? -Infinity)
  const pad = (hi - lo) * 0.15 || 1
  const domain: [number, number] = variant === "bar" ? [0, Math.ceil(hi * 1.16)] : [Math.floor(lo - pad), Math.ceil(hi + pad)]
  const common = { data, margin: { left: 2, right: 10, top: 14, bottom: 0 } }
  const axes = (
    <>
      <CartesianGrid vertical={false} strokeDasharray="3 3" />
      <XAxis dataKey={x} tickLine={false} axisLine={false} tickMargin={8} fontSize={11} interval="preserveStartEnd" minTickGap={16} />
      <YAxis tickLine={false} axisLine={false} width={44} fontSize={11} domain={domain} />
      <ChartTooltip cursor={variant === "bar" ? { fill: "var(--muted)" } : true} content={<ChartTooltipContent indicator={variant === "bar" ? "dot" : "line"} />} />
      {goal !== undefined && (
        <ReferenceLine
          y={goal}
          stroke="var(--muted-foreground)"
          strokeOpacity={0.35}
          strokeDasharray="4 4"
          label={{
            value: `Goal ${goal}${unit ? ` ${unit}` : ""}`,
            position: "insideTopLeft",
            dy: -16,
            fontSize: 10,
            fill: "var(--muted-foreground)",
            fillOpacity: 0.7,
          }}
        />
      )}
      {series.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
    </>
  )
  return (
    <ChartContainer config={config} className="aspect-auto h-full min-h-48 w-full min-w-0 max-w-full flex-1 overflow-hidden">
      {variant === "bar" ? (
        <BarChart {...common}>
          {axes}
          {series.map((s) => (
            <Bar key={s.key} dataKey={s.key} fill={`var(--color-${s.key})`} radius={[5, 5, 2, 2]} maxBarSize={36} />
          ))}
        </BarChart>
      ) : variant === "area" ? (
        <AreaChart {...common}>
          <defs>
            {series.map((s) => (
              <linearGradient key={s.key} id={`fill-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={`var(--color-${s.key})`} stopOpacity={0.35} />
                <stop offset="95%" stopColor={`var(--color-${s.key})`} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          {axes}
          {series.map((s) => (
            <Area key={s.key} dataKey={s.key} type="monotone" stroke={`var(--color-${s.key})`} strokeWidth={2} fill={`url(#fill-${s.key})`} />
          ))}
        </AreaChart>
      ) : (
        <LineChart {...common}>
          {axes}
          {series.map((s, i) => (
            <Line key={s.key} dataKey={s.key} type="monotone" stroke={`var(--color-${s.key})`} strokeWidth={i === 0 ? 2.25 : 1.5} strokeDasharray={i === 0 ? undefined : "5 4"} dot={i === 0 ? { r: 3, fill: "var(--background)", strokeWidth: 2 } : false} />
          ))}
        </LineChart>
      )}
    </ChartContainer>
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
      return <ChartBlock {...block} />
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
          <div key={i} className={cn("grid gap-3", g.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
            {g.map((b, j) => <BlockView key={j} block={b} context={context} />)}
          </div>
        ) : g[0].type === "chart" ? (
          // A lone chart fills whatever height its ticket gives the blocks
          // area (flex-1 chain from DashboardCard), instead of sitting at a
          // fixed short height in a tall ticket.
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
