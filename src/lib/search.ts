import {
  CARD_INTENTS,
  CARD_STATUSES,
  SEARCH_AGE_VALUES,
  SEARCH_DEFAULT_LIMIT,
  SEARCH_MAX_LIMIT,
  SEARCH_QUERY_MAX_CHARS,
  type CardIntent,
  type CardStatus,
  type SearchAge,
} from "./types"

export interface SearchFilterState {
  q: string
  agent: string
  intent: CardIntent | ""
  status: string
  age: SearchAge
  from: string
  to: string
}

export const EMPTY_SEARCH_FILTERS: SearchFilterState = {
  q: "",
  agent: "",
  intent: "",
  status: "",
  age: "any",
  from: "",
  to: "",
}

export interface ParsedSearchParams {
  q: string
  agent?: string
  intent?: CardIntent
  statuses?: CardStatus[]
  age: SearchAge
  from?: string
  fromMs?: number
  to?: string
  toMs?: number
  limit: number
}

export type ParseSearchResult =
  | { ok: true; value: ParsedSearchParams }
  | { ok: false; error: string }

const LEGACY_INTENT_MAP: Record<string, CardIntent> = {
  decision: "decide",
  attention: "act",
  fyi: "know",
  dashboard: "track",
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/
const ISO_DATETIME_PREFIX_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/

export function parseSearchDateBound(
  raw: string,
  field: "from" | "to",
): { ok: true; value: string; ms: number } | { ok: false; error: string } {
  const value = raw.trim()
  if (DATE_ONLY_RE.test(value)) {
    const check = new Date(`${value}T12:00:00Z`)
    if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== value) {
      return { ok: false, error: `Field ${field} must be a valid ISO date (YYYY-MM-DD) or datetime` }
    }
    const ms = Date.parse(field === "from" ? `${value}T00:00:00.000Z` : `${value}T23:59:59.999Z`)
    return { ok: true, value, ms }
  }
  if (!ISO_DATETIME_PREFIX_RE.test(value)) {
    return { ok: false, error: `Field ${field} must be a valid ISO date (YYYY-MM-DD) or datetime` }
  }
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) {
    return { ok: false, error: `Field ${field} must be a valid ISO date (YYYY-MM-DD) or datetime` }
  }
  // Verify the calendar date portion didn't silently overflow (e.g. 2026-02-31T00:00:00Z).
  const datePart = value.slice(0, 10)
  const dateCheck = new Date(`${datePart}T12:00:00Z`)
  if (Number.isNaN(dateCheck.getTime()) || dateCheck.toISOString().slice(0, 10) !== datePart) {
    return { ok: false, error: `Field ${field} must be a valid ISO date (YYYY-MM-DD) or datetime` }
  }
  return { ok: true, value, ms }
}

type SearchParamInput = URLSearchParams | Record<string, string | number | undefined | null>

function readParam(input: SearchParamInput, key: string): string | undefined {
  if (input instanceof URLSearchParams) {
    const v = input.get(key)
    return v === null ? undefined : v
  }
  const v = input[key]
  if (v === undefined || v === null) return undefined
  return String(v)
}

export function parseSearchParams(input: SearchParamInput): ParseSearchResult {
  const rawQ = readParam(input, "q") ?? ""
  const q = rawQ.trim()
  if (q.length > SEARCH_QUERY_MAX_CHARS) {
    return { ok: false, error: `Field q must be at most ${SEARCH_QUERY_MAX_CHARS} characters` }
  }

  const rawAgent = readParam(input, "agent") ?? readParam(input, "source_agent")
  const agent = rawAgent?.trim() ? rawAgent.trim() : undefined
  if (agent && agent.length > 120) {
    return { ok: false, error: "Field agent must be at most 120 characters" }
  }

  const rawIntent = readParam(input, "intent") ?? readParam(input, "kind")
  let intent: CardIntent | undefined
  if (rawIntent !== undefined && rawIntent.trim() !== "") {
    const normalized = rawIntent.trim().toLowerCase()
    const mapped = LEGACY_INTENT_MAP[normalized] ?? normalized
    if (!(CARD_INTENTS as readonly string[]).includes(mapped)) {
      return { ok: false, error: `Invalid intent "${rawIntent.trim()}". Must be one of: ${CARD_INTENTS.join(", ")}` }
    }
    intent = mapped as CardIntent
  }

  const rawStatus = readParam(input, "status")
  let statuses: CardStatus[] | undefined
  if (rawStatus !== undefined && rawStatus.trim() !== "") {
    const parts = rawStatus
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
    if (parts.length === 0) {
      return { ok: false, error: `Invalid status "${rawStatus}". Must be one of: ${CARD_STATUSES.join(", ")}` }
    }
    const seen = new Set<CardStatus>()
    for (const part of parts) {
      if (!(CARD_STATUSES as readonly string[]).includes(part)) {
        return { ok: false, error: `Invalid status "${part}". Must be one of: ${CARD_STATUSES.join(", ")}` }
      }
      seen.add(part as CardStatus)
    }
    statuses = [...seen]
  }

  const rawAge = readParam(input, "age")
  let age: SearchAge = "any"
  if (rawAge !== undefined && rawAge.trim() !== "") {
    const normalized = rawAge.trim().toLowerCase()
    if (!(SEARCH_AGE_VALUES as readonly string[]).includes(normalized)) {
      return { ok: false, error: `Invalid age "${rawAge.trim()}". Must be one of: ${SEARCH_AGE_VALUES.join(", ")}` }
    }
    age = normalized as SearchAge
  }

  const rawFrom = readParam(input, "from")
  let from: string | undefined
  let fromMs: number | undefined
  if (rawFrom !== undefined && rawFrom.trim() !== "") {
    const parsed = parseSearchDateBound(rawFrom, "from")
    if (!parsed.ok) return parsed
    from = parsed.value
    fromMs = parsed.ms
  }

  const rawTo = readParam(input, "to")
  let to: string | undefined
  let toMs: number | undefined
  if (rawTo !== undefined && rawTo.trim() !== "") {
    const parsed = parseSearchDateBound(rawTo, "to")
    if (!parsed.ok) return parsed
    to = parsed.value
    toMs = parsed.ms
  }

  if (fromMs !== undefined && toMs !== undefined && toMs < fromMs) {
    return { ok: false, error: "Field to must not be before from" }
  }

  const rawLimit = readParam(input, "limit")
  let limit = SEARCH_DEFAULT_LIMIT
  if (rawLimit !== undefined && rawLimit.trim() !== "") {
    const trimmed = rawLimit.trim()
    if (!/^\d+$/.test(trimmed)) {
      return { ok: false, error: `Field limit must be a positive integer (max ${SEARCH_MAX_LIMIT})` }
    }
    const parsed = Number.parseInt(trimmed, 10)
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      return { ok: false, error: `Field limit must be a positive integer (max ${SEARCH_MAX_LIMIT})` }
    }
    limit = Math.min(parsed, SEARCH_MAX_LIMIT)
  }

  return {
    ok: true,
    value: { q, agent, intent, statuses, age, from, fromMs, to, toMs, limit },
  }
}

export function hasActiveSearchFilters(f: SearchFilterState): boolean {
  return Boolean(f.agent || f.intent || f.status || f.age !== "any" || f.from || f.to)
}

export function countActiveSearchFilters(f: SearchFilterState): number {
  let n = 0
  if (f.agent) n++
  if (f.intent) n++
  if (f.status) n++
  if (f.age !== "any") n++
  if (f.from) n++
  if (f.to) n++
  return n
}

export function buildSearchQueryString(
  filters: Partial<SearchFilterState> & { limit?: number },
): string {
  const sp = new URLSearchParams()
  const q = filters.q?.trim()
  if (q) sp.set("q", q)
  if (filters.agent?.trim()) sp.set("agent", filters.agent.trim())
  if (filters.intent) sp.set("intent", filters.intent)
  if (filters.status?.trim()) sp.set("status", filters.status.trim())
  if (filters.age && filters.age !== "any") sp.set("age", filters.age)
  if (filters.from?.trim()) sp.set("from", filters.from.trim())
  if (filters.to?.trim()) sp.set("to", filters.to.trim())
  if (filters.limit !== undefined) sp.set("limit", String(filters.limit))
  return sp.toString()
}
