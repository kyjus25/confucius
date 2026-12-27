import type { CalendarBlockDay, CalendarTone } from "./types"

export const CALENDAR_WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const
const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const

const VALID_CALENDAR_TONES: ReadonlySet<string> = new Set<CalendarTone>(["ok", "warn", "bad", "neutral", "info"])

export interface ParsedYearMonth {
  year: number
  monthIndex: number // 0-based (0..11)
  monthKey: string // "YYYY-MM"
}

export type CalendarGridCell =
  | { kind: "blank"; key: string }
  | { kind: "day"; key: string; day: number; date: string }

export function parseYearMonth(ym: string | undefined): ParsedYearMonth | null {
  if (typeof ym !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return null
  const year = Number(ym.slice(0, 4))
  const monthIndex = Number(ym.slice(5, 7)) - 1
  return { year, monthIndex, monthKey: ym }
}

export function isRealDateKey(dateKey: string): boolean {
  if (typeof dateKey !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false
  const parsed = new Date(`${dateKey}T12:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateKey
}

export function formatDateKey(year: number, monthIndex: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

export function localTodayDateKey(now: Date = new Date()): string {
  return formatDateKey(now.getFullYear(), now.getMonth(), now.getDate())
}

/** Resolve which YYYY-MM grid to display: explicit month if valid, else first
 * valid day's month, else fallbackDate's local month. */
export function resolveCalendarMonth(
  month: string | undefined,
  days: readonly CalendarBlockDay[],
  fallbackDate: Date = new Date(),
): ParsedYearMonth {
  const explicit = parseYearMonth(month)
  if (explicit) return explicit
  for (const d of days) {
    if (d && typeof d === "object" && typeof d.date === "string" && isRealDateKey(d.date)) {
      const derived = parseYearMonth(d.date.slice(0, 7))
      if (derived) return derived
    }
  }
  const year = fallbackDate.getFullYear()
  const monthIndex = fallbackDate.getMonth()
  return {
    year,
    monthIndex,
    monthKey: `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}`,
  }
}

/** Build leading blanks (Sunday-first) followed by each day of the month. */
export function buildMonthGrid(year: number, monthIndex: number): CalendarGridCell[] {
  const firstDow = new Date(year, monthIndex, 1).getDay()
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const cells: CalendarGridCell[] = []
  for (let i = 0; i < firstDow; i++) {
    cells.push({ kind: "blank", key: `blank-${i}` })
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const date = formatDateKey(year, monthIndex, day)
    cells.push({ kind: "day", key: date, day, date })
  }
  return cells
}

/** Index valid in-month days by YYYY-MM-DD, ignoring out-of-month entries. */
export function indexMonthDays(monthKey: string, days: readonly CalendarBlockDay[]): Map<string, CalendarBlockDay> {
  const prefix = `${monthKey}-`
  const map = new Map<string, CalendarBlockDay>()
  for (const d of days) {
    if (d && typeof d === "object" && typeof d.date === "string" && d.date.startsWith(prefix) && isRealDateKey(d.date)) {
      map.set(d.date, d)
    }
  }
  return map
}

/** Default selected date: today if in month and present in days, else latest
 * in-month day with data, else null. */
export function getDefaultSelectedDate(
  monthKey: string,
  inMonthDays: ReadonlyMap<string, CalendarBlockDay>,
  todayKey: string,
): string | null {
  if (todayKey.startsWith(`${monthKey}-`) && inMonthDays.has(todayKey)) {
    return todayKey
  }
  let latest: string | null = null
  for (const date of inMonthDays.keys()) {
    if (latest === null || date > latest) {
      latest = date
    }
  }
  return latest
}

/** Toggle day selection: clicking the currently selected day deselects it. */
export function toggleSelectedDate(current: string | null, clicked: string): string | null {
  return current === clicked ? null : clicked
}

/** Safe tone lookup for rendering: unknown tones fall back to "neutral" so
 * corrupt or future payloads never crash the renderer. */
export function resolveCalendarTone(tone: unknown): CalendarTone | undefined {
  if (tone === undefined || tone === null) return undefined
  if (typeof tone === "string" && VALID_CALENDAR_TONES.has(tone)) {
    return tone as CalendarTone
  }
  return "neutral"
}

export function getMaxPositiveValue(days: Iterable<CalendarBlockDay>): number {
  let max = 0
  for (const d of days) {
    if (d && typeof d === "object" && typeof d.value === "number" && Number.isFinite(d.value) && d.value > max) {
      max = d.value
    }
  }
  return max
}

export function getHeatLevel(value: number | undefined, maxPositiveValue: number): 0 | 1 | 2 | 3 | 4 {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || maxPositiveValue <= 0) {
    return 0
  }
  const ratio = value / maxPositiveValue
  if (ratio <= 0.25) return 1
  if (ratio <= 0.55) return 2
  if (ratio <= 0.8) return 3
  return 4
}

/** Compact number for tight calendar cells (e.g. 8240 -> "8.2k", 10000 -> "10k"). */
export function formatCompactValue(value: number): string {
  if (!Number.isFinite(value)) return ""
  const sign = value < 0 ? "-" : ""
  const abs = Math.abs(value)
  if (abs >= 999_950) {
    const m = abs / 1_000_000
    const formatted = m >= 100 ? String(Math.round(m)) : String(Math.round(m * 10) / 10)
    return `${sign}${formatted}M`
  }
  if (abs >= 1_000) {
    const k = abs / 1_000
    const formatted = k >= 100 ? String(Math.round(k)) : String(Math.round(k * 10) / 10)
    return `${sign}${formatted}k`
  }
  if (Number.isInteger(abs)) return `${sign}${abs}`
  return `${sign}${Math.round(abs * 10) / 10}`
}

export function formatFullValue(value: number, unit?: string): string {
  if (!Number.isFinite(value)) return ""
  const num = value.toLocaleString("en-US", { maximumFractionDigits: 2 })
  const safeUnit = typeof unit === "string" && unit.trim() ? unit.trim() : undefined
  if (!safeUnit) return num
  return safeUnit === "%" ? `${num}%` : `${num} ${safeUnit}`
}

export function formatMonthHeading(year: number, monthIndex: number): string {
  return `${MONTH_NAMES[monthIndex] ?? ""} ${year}`.trim()
}

export function formatFullDayDate(dateKey: string): string {
  if (typeof dateKey !== "string" || !isRealDateKey(dateKey)) return typeof dateKey === "string" ? dateKey : ""
  const year = Number(dateKey.slice(0, 4))
  const monthIndex = Number(dateKey.slice(5, 7)) - 1
  const day = Number(dateKey.slice(8, 10))
  const dow = new Date(year, monthIndex, day).getDay()
  return `${WEEKDAY_SHORT[dow]}, ${MONTH_SHORT[monthIndex]} ${day}, ${year}`
}

export function buildDayAriaLabel(
  dateKey: string,
  dayData: CalendarBlockDay | undefined,
  unit: string | undefined,
  isToday: boolean,
): string {
  const parts: string[] = [formatFullDayDate(dateKey)]
  if (isToday) parts.push("today")
  if (!dayData || typeof dayData !== "object") {
    parts.push("no data")
    return parts.join(", ")
  }
  if (typeof dayData.value === "number" && Number.isFinite(dayData.value)) {
    parts.push(formatFullValue(dayData.value, unit))
  }
  if (typeof dayData.label === "string" && dayData.label.trim()) {
    parts.push(dayData.label)
  }
  return parts.join(", ")
}
