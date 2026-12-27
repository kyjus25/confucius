// Recharts chart block, split into its own chunk: recharts is the
// single heaviest dependency in the app, so it loads only when a
// chart block scrolls near the viewport (see LazyChartBlock in
// blocks.tsx), never in the initial bundle.

import * as React from "react"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"
import type { Block } from "@/lib/types"
import { cn } from "@/lib/utils"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function displayText(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : ""
}

export type ChartBlockProps = Extract<Block, { type: "chart" }> & {
  className?: string
}

export function ChartBlock({ variant, series, data, x, goal, unit, className }: ChartBlockProps) {
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, "")
  const safeSeries = (Array.isArray(series) ? series.filter(isRecord) : []).map((s) => ({
    key: displayText(s.key),
    label: displayText(s.label),
  }))
  const safeData = (Array.isArray(data) ? data.filter(isRecord) : []) as Extract<Block, { type: "chart" }>["data"]
  const safeGoal = typeof goal === "number" && Number.isFinite(goal) ? goal : undefined
  const safeUnit = displayText(unit) || undefined
  const safeX = displayText(x)
  const config = Object.fromEntries(safeSeries.map((s, i) => [s.key, { label: s.label, color: `var(--chart-${(i % 5) + 1})` }])) as ChartConfig
  const values = safeData
    .flatMap((d) => safeSeries.map((s) => Number(isRecord(d) ? d[s.key] : undefined)))
    .filter((n) => Number.isFinite(n))
  const lo = values.length > 0 || safeGoal !== undefined ? Math.min(...values, safeGoal ?? Infinity) : 0
  const hi = values.length > 0 || safeGoal !== undefined ? Math.max(...values, safeGoal ?? -Infinity) : 10
  const pad = (hi - lo) * 0.15 || 1
  const domain: [number, number] = variant === "bar" ? [0, Math.ceil(hi * 1.16)] : [Math.floor(lo - pad), Math.ceil(hi + pad)]
  const common = { data: safeData, margin: { left: 2, right: 10, top: 14, bottom: 0 } }
  const axes = (
    <>
      <CartesianGrid vertical={false} strokeDasharray="3 3" />
      <XAxis dataKey={safeX} tickLine={false} axisLine={false} tickMargin={8} fontSize={11} interval="preserveStartEnd" minTickGap={16} />
      <YAxis tickLine={false} axisLine={false} width={44} fontSize={11} domain={domain} />
      <ChartTooltip cursor={variant === "bar" ? { fill: "var(--muted)" } : true} content={<ChartTooltipContent indicator={variant === "bar" ? "dot" : "line"} />} />
      {safeGoal !== undefined && (
        <ReferenceLine
          y={safeGoal}
          stroke="var(--muted-foreground)"
          strokeOpacity={0.35}
          strokeDasharray="4 4"
          label={{
            value: `Goal ${safeGoal}${safeUnit ? ` ${safeUnit}` : ""}`,
            position: "insideTopLeft",
            dy: -16,
            fontSize: 10,
            fill: "var(--muted-foreground)",
            fillOpacity: 0.7,
          }}
        />
      )}
      {safeSeries.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
    </>
  )
  return (
    <ChartContainer config={config} className={cn("aspect-auto h-full min-h-48 w-full min-w-0 max-w-full flex-1 overflow-hidden", className)}>
      {variant === "bar" ? (
        <BarChart {...common}>
          {axes}
          {safeSeries.map((s) => (
            <Bar key={s.key} dataKey={s.key} fill={`var(--color-${s.key})`} radius={[5, 5, 2, 2]} maxBarSize={36} />
          ))}
        </BarChart>
      ) : variant === "area" ? (
        <AreaChart {...common}>
          <defs>
            {safeSeries.map((s) => (
              <linearGradient key={s.key} id={`fill-${uid}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={`var(--color-${s.key})`} stopOpacity={0.35} />
                <stop offset="95%" stopColor={`var(--color-${s.key})`} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          {axes}
          {safeSeries.map((s) => (
            <Area key={s.key} dataKey={s.key} type="monotone" stroke={`var(--color-${s.key})`} strokeWidth={2} fill={`url(#fill-${uid}-${s.key})`} />
          ))}
        </AreaChart>
      ) : (
        <LineChart {...common}>
          {axes}
          {safeSeries.map((s, i) => (
            <Line key={s.key} dataKey={s.key} type="monotone" stroke={`var(--color-${s.key})`} strokeWidth={i === 0 ? 2.25 : 1.5} strokeDasharray={i === 0 ? undefined : "5 4"} dot={i === 0 ? { r: 3, fill: "var(--background)", strokeWidth: 2 } : false} />
          ))}
        </LineChart>
      )}
    </ChartContainer>
  )
}
