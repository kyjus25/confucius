// Recharts chart block, split into its own chunk: recharts is the
// single heaviest dependency in the app, so it loads only when a
// chart block scrolls near the viewport (see LazyChartBlock in
// blocks.tsx), never in the initial bundle.

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"
import type { Block } from "@/lib/types"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"

export function ChartBlock({ variant, series, data, x, goal, unit }: Extract<Block, { type: "chart" }>) {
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
