import * as React from "react"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"
import {
  AlarmClockIcon,
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  BanknoteIcon,
  CheckIcon,
  ExternalLinkIcon,
  FileDiffIcon,
  InfoIcon,
  ShieldAlertIcon,
  TriangleAlertIcon,
} from "lucide-react"
import type { Block, Link, Tone } from "@/lib/types"
import { cn } from "@/lib/utils"
import { relative } from "@/lib/format"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { LinkIcon } from "@/components/card/link-icon"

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
  const min = Math.min(...data)
  const max = Math.max(...data)
  const w = 64
  const h = 20
  const pts = data.map((d, i) => `${(i / (data.length - 1)) * w},${h - ((d - min) / (max - min || 1)) * h}`).join(" ")
  return (
    <svg viewBox={`-2 -2 ${w + 4} ${h + 4}`} className={cn("h-5 w-16 overflow-visible", className)} aria-hidden>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function StatRow({ stats }: Extract<Block, { type: "stat_row" }>) {
  return (
    <div className="grid grid-cols-2 overflow-hidden rounded-lg border sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
      {stats.map((s, i) => (
        <div key={i} className="flex flex-col gap-1 border-b border-r p-3.5 last:border-r-0 sm:border-b-0 [&:nth-child(2n)]:border-r-0 sm:[&:nth-child(2n)]:border-r sm:last:border-r-0">
          <span className="text-xs text-muted-foreground">{s.label}</span>
          <div className="flex items-end justify-between gap-2">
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
    <div className="overflow-hidden rounded-lg border">
      <Table>
        {caption && <TableCaption className="mt-0 border-t py-2 text-xs">{caption}</TableCaption>}
        <TableHeader className="bg-muted/50">
          <TableRow>
            {columns.map((col) => {
              const active = sort?.key === col.key
              const Icon = !active ? ArrowUpDownIcon : sort.dir === 1 ? ArrowUpIcon : ArrowDownIcon
              return (
                <TableHead key={col.key} className={cn("h-9 text-xs", col.align === "right" && "text-right")}>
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
                  <TableCell key={col.key} className={cn("whitespace-normal text-sm", col.align === "right" && "tabular text-right", tone && cn(toneText[tone], "font-medium"))}>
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
          <li key={i} className="flex items-start gap-2.5 text-sm">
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
      <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-3 py-2 text-xs">
        <span className="flex items-center gap-1.5 font-medium"><FileDiffIcon className="size-3.5" />{files.length} files changed</span>
        <span className="tabular font-mono">
          <span className="text-success">+{add}</span> <span className="text-destructive">−{rem}</span>
        </span>
      </div>
      <ul className="divide-y">
        {files.map((f) => {
          const total = f.added + f.removed
          return (
            <li key={f.path} className="flex items-center gap-3 px-3 py-2 text-xs">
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
        <a href={href} className="flex items-center gap-1 border-t px-3 py-2 text-xs font-medium text-primary hover:bg-muted/50">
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
    <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-2 text-sm">
      {items.map((it) => (
        <React.Fragment key={it.key}>
          <dt className="text-muted-foreground">{it.key}</dt>
          <dd className="font-medium">{it.value}</dd>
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
    <div className={cn("flex gap-3 rounded-lg border p-3.5", s.cls)}>
      <s.icon className="mt-0.5 size-4 shrink-0" />
      <div className="space-y-0.5">
        <p className="text-sm font-medium">{title}</p>
        {body && <p className="text-sm text-muted-foreground">{body}</p>}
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
      <XAxis dataKey={x} tickLine={false} axisLine={false} tickMargin={8} fontSize={11} />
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
    <ChartContainer config={config} className="aspect-auto h-48 w-full">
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
export function BlockView({ block }: { block: Block }) {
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
    case "chart":
      return <ChartBlock {...block} />
  }
}

export function Blocks({ blocks, className }: { blocks: Block[]; className?: string }) {
  // Consecutive images render as a grid (A/B/C choices, before/after).
  const groups: Block[][] = []
  for (const b of blocks) {
    const last = groups[groups.length - 1]
    if (b.type === "image" && last?.[0].type === "image") last.push(b)
    else groups.push([b])
  }
  return (
    <div className={cn("space-y-5", className)}>
      {groups.map((g, i) =>
        g.length > 1 ? (
          <div key={i} className={cn("grid gap-3", g.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
            {g.map((b, j) => <BlockView key={j} block={b} />)}
          </div>
        ) : (
          <BlockView key={i} block={g[0]} />
        ),
      )}
    </div>
  )
}
