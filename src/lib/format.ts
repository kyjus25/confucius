export const NOW = Date.now()

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export const STALE_AFTER_MS = 7 * DAY

export function ago(minutes: number) {
  return new Date(NOW - minutes * MIN).toISOString()
}
export function hoursAgo(h: number) {
  return ago(h * 60)
}
export function daysAgo(d: number) {
  return ago(d * 24 * 60)
}
export function fromNow(minutes: number) {
  return new Date(NOW + minutes * MIN).toISOString()
}

export function relative(iso: string, now = Date.now()) {
  const diff = now - new Date(iso).getTime()
  const future = diff < 0
  const abs = Math.abs(diff)
  let out: string
  if (abs < MIN) out = "just now"
  else if (abs < HOUR) out = `${Math.round(abs / MIN)}m`
  else if (abs < DAY) out = `${Math.round(abs / HOUR)}h`
  else if (abs < 30 * DAY) out = `${Math.round(abs / DAY)}d`
  else out = `${Math.round(abs / (30 * DAY))}mo`
  if (out === "just now") return out
  return future ? `in ${out}` : `${out} ago`
}

export function shortAge(iso: string, now = Date.now()) {
  return relative(iso, now).replace(" ago", "")
}

export function clock(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
}

export function dateTime(iso: string) {
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}

export function dayLabel(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const y = new Date()
  y.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return "Today"
  if (d.toDateString() === y.toDateString()) return "Yesterday"
  return d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })
}

export function isStale(iso: string, now = Date.now()) {
  return now - new Date(iso).getTime() > STALE_AFTER_MS
}

export function ageMs(iso: string, now = Date.now()) {
  return now - new Date(iso).getTime()
}

/** Parse a ticket deadline: date-only means that calendar day (local),
 * not UTC midnight, so it lands on the right calendar square. */
export function parseDeadline(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return new Date(value)
}

export function deadlineLabel(value: string, now = Date.now()): string {
  const d = parseDeadline(value)
  if (Number.isNaN(d.getTime())) return value
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
  const when = d.toLocaleDateString([], { month: "short", day: "numeric", ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) })
  const suffix = dateOnly ? "" : ` ${clock(value)}`
  // Day-granularity distance so "due today/tomorrow" reads naturally.
  const startOf = (t: number) => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime() }
  const days = Math.round((startOf(d.getTime()) - startOf(now)) / DAY)
  if (days < 0) return `Due ${when}${suffix} (${-days}d overdue)`
  if (days === 0) return `Due today${suffix}`
  if (days === 1) return `Due tomorrow${suffix}`
  return `Due ${when}${suffix}`
}

export function deadlineTone(value: string, now = Date.now()): "overdue" | "near" | "later" {
  const d = parseDeadline(value).getTime()
  if (Number.isNaN(d)) return "later"
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
  const due = dateOnly ? d + DAY - 1 : d
  if (due < now) return "overdue"
  if (due - now <= 3 * DAY) return "near"
  return "later"
}

export function eventLabel(start: string, end?: string): string {
  const d = parseDeadline(start)
  if (Number.isNaN(d.getTime())) return start
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(start)
  const day = d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) })
  let out = dateOnly ? day : `${day} · ${clock(start)}`
  if (end) {
    const e = parseDeadline(end)
    if (!Number.isNaN(e.getTime())) {
      const endDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(end)
      out += e.toDateString() === d.toDateString()
        ? (endDateOnly ? "" : `–${clock(end)}`)
        : ` – ${e.toLocaleDateString([], { month: "short", day: "numeric" })}${endDateOnly ? "" : ` ${clock(end)}`}`
    }
  }
  return out
}

/** The linked event a date chip should show: the next one that has
 * not ended yet, else the most recent past one. Events arrive
 * soonest-first from the API, but sort defensively. */
export function nextCalendarEvent<T extends { start_at: string; end_at?: string }>(
  events: readonly T[] | undefined,
  now = Date.now(),
): T | undefined {
  if (!events?.length) return undefined
  const sorted = [...events].sort((a, b) => parseDeadline(a.start_at).getTime() - parseDeadline(b.start_at).getTime())
  const endMs = (e: T) => {
    const end = e.end_at ?? e.start_at
    const ms = parseDeadline(end).getTime()
    return /^\d{4}-\d{2}-\d{2}$/.test(end) ? ms + DAY - 1 : ms
  }
  return sorted.find((e) => endMs(e) >= now) ?? sorted[sorted.length - 1]
}

/** Nearest scheduling date on a ticket (next linked event or
 * deadline), for sorting: soonest upcoming, else most recent past. */
export function ticketDateMs(
  t: { events?: readonly { start_at: string }[]; deadline?: string },
  now = Date.now(),
): number | null {
  const times = [...(t.events ?? []).map((e) => e.start_at), t.deadline]
    .filter(Boolean)
    .map((v) => parseDeadline(v as string).getTime())
    .filter((n) => !Number.isNaN(n))
  if (!times.length) return null
  const upcoming = times.filter((n) => n >= now)
  return upcoming.length ? Math.min(...upcoming) : Math.max(...times)
}
