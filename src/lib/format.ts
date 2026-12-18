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
