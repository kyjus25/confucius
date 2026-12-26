// Hand-rolled payload validation (no validation dependency). Shapes mirror
// src/lib/types.ts; tunables follow PRD sections 5–6. Unknown component
// block types are rejected so agents fix payloads instead of rendering
// broken cards.

import { badRequest } from "./errors"
import { answerDisplayLabel } from "../src/lib/response"
import { isKnownAgent } from "./db"
import { SCHEMA_VERSION, type Answer, type Attachment, type Block, type Question, type Card } from "../src/lib/types"

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

export function reqString(body: Record<string, unknown>, field: string): string {
  const v = body[field]
  if (typeof v !== "string" || !v.trim()) throw badRequest(`Missing or empty field: ${field}`)
  return v
}

export function optString(body: Record<string, unknown>, field: string): string | undefined {
  const v = body[field]
  if (v === undefined || v === null) return undefined
  if (typeof v !== "string") throw badRequest(`Field ${field} must be a string`)
  return v
}

function enumField<T extends string>(body: Record<string, unknown>, field: string, allowed: readonly T[], fallback?: T): T {
  const v = body[field]
  if (v === undefined || v === null) {
    if (fallback) return fallback
    throw badRequest(`Missing field: ${field}`)
  }
  if (!allowed.includes(v as T)) throw badRequest(`Field ${field} must be one of: ${allowed.join(", ")}`)
  return v as T
}

function stringArray(body: Record<string, unknown>, field: string): string[] {
  const v = body[field]
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw badRequest(`Field ${field} must be an array of strings`)
  return v as string[]
}

function linkArray(body: Record<string, unknown>, field: string): Card["links"] {
  const v = body[field]
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) throw badRequest(`Field ${field} must be an array`)
  return v.map((raw, i) => {
    if (!isRecord(raw) || typeof raw.label !== "string" || typeof raw.href !== "string")
      throw badRequest(`Field ${field}[${i}] must have label and href strings`)
    return { label: raw.label, href: raw.href, kind: typeof raw.kind === "string" ? (raw.kind as Card["links"][number]["kind"]) : undefined }
  })
}

// --- Component vocabulary (PRD section 6) ----------------------------------
// Required top-level keys per block type; deep cell validation is the
// renderer's job. Unknown types are rejected at push time.

export const BLOCK_TYPES = [
  "text", "stat_row", "table", "timeline", "checklist", "diff_summary", "quote", "progress",
  "key_value", "image", "link_list", "callout", "chart", "comparison", "code", "results", "agenda", "file",
] as const

const BLOCK_REQUIRED_KEYS: Record<(typeof BLOCK_TYPES)[number], string[]> = {
  text: ["body"],
  stat_row: ["stats"],
  table: ["columns", "rows"],
  timeline: ["events"],
  checklist: ["items"],
  diff_summary: ["files"],
  quote: ["body", "author", "source"],
  progress: ["label", "value", "max"],
  key_value: ["items"],
  image: ["src", "alt"],
  link_list: ["links"],
  callout: ["tone", "title"],
  chart: ["variant", "series", "data", "x"],
  comparison: ["columns", "rows"],
  code: ["code"],
  results: ["rows"],
  agenda: ["items"],
  file: ["attachment_id"],
}

const CALLOUT_TONES = ["info", "warn", "risk", "money", "deadline"] as const
// The generic Tone vocabulary (ok/warn/bad/neutral) collides with callout
// tones; accept those aliases and store the canonical tone. Anything else
// is rejected so the pushing agent fixes its payload instead of storing a
// card the renderer cannot style.
const CALLOUT_TONE_ALIASES: Record<string, (typeof CALLOUT_TONES)[number]> = {
  bad: "risk",
  error: "risk",
  danger: "risk",
  warning: "warn",
  ok: "info",
  success: "info",
  neutral: "info",
}

export function normalizeCalloutTone(raw: unknown, index = 0): (typeof CALLOUT_TONES)[number] {
  if (typeof raw === "string") {
    if ((CALLOUT_TONES as readonly string[]).includes(raw)) return raw as (typeof CALLOUT_TONES)[number]
    const alias = CALLOUT_TONE_ALIASES[raw]
    if (alias) return alias
  }
  throw badRequest(
    `components[${index}] (callout): tone must be one of: ${CALLOUT_TONES.join(", ")} (aliases bad/error/danger, warning, ok/success/neutral also accepted)`,
  )
}

export function validateBlocks(raw: unknown): Block[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw badRequest("Field components must be an array")
  return raw.map((b, i) => {
    if (!isRecord(b) || typeof b.type !== "string") throw badRequest(`components[${i}] must be a block object with a type`)
    if (!(BLOCK_TYPES as readonly string[]).includes(b.type))
      throw badRequest(`components[${i}]: unknown block type "${b.type}". Known types: ${BLOCK_TYPES.join(", ")}`)
    for (const key of BLOCK_REQUIRED_KEYS[b.type as (typeof BLOCK_TYPES)[number]])
      if (!(key in b)) throw badRequest(`components[${i}] (${b.type}): missing required field "${key}"`)
    if (b.type === "callout") b.tone = normalizeCalloutTone(b.tone, i)
    return b as unknown as Block
  })
}

export function validateQuestions(raw: unknown): Question[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw badRequest("Field questions must be an array")
  return raw.map((q, i) => {
    if (!isRecord(q) || typeof q.id !== "string" || typeof q.prompt !== "string" || !Array.isArray(q.options))
      throw badRequest(`questions[${i}] must have id, prompt and options[]`)
    const options = q.options.map((o, j) => {
      if (!isRecord(o) || typeof o.id !== "string" || typeof o.label !== "string")
        throw badRequest(`questions[${i}].options[${j}] must have id and label strings`)
      return o as unknown as Question["options"][number]
    })
    return { id: q.id, prompt: q.prompt, options }
  })
}

const ATTACHMENT_MIMES = ["text/csv", "image/png", "application/pdf", "text/plain"]

export function validateAttachments(raw: unknown, from: string): Attachment[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw badRequest("Field attachments must be an array")
  return raw.map((a, i) => {
    if (!isRecord(a) || typeof a.name !== "string" || typeof a.mime !== "string")
      throw badRequest(`attachments[${i}] must have name and mime strings`)
    if (!ATTACHMENT_MIMES.includes(a.mime))
      throw badRequest(`attachments[${i}]: unsupported mime "${a.mime}". Allowed: ${ATTACHMENT_MIMES.join(", ")}`)
    return {
      id: typeof a.id === "string" && a.id ? a.id : `att-${Math.random().toString(36).slice(2, 10)}`,
      name: a.name,
      size: typeof a.size === "string" ? a.size : "",
      mime: a.mime as Attachment["mime"],
      from: (typeof a.from === "string" ? a.from : from) as Attachment["from"],
    }
  })
}

/** Schema N / N-1 (PRD 5.13): reject newer majors and anything older than N-1. */
export function validateSchemaVersion(raw: unknown): number {
  if (raw === undefined || raw === null) return SCHEMA_VERSION
  const v = Number(raw)
  if (!Number.isInteger(v) || v > SCHEMA_VERSION || v < SCHEMA_VERSION - 1)
    throw badRequest(`Unsupported schema_version ${String(raw)} (accepts ${SCHEMA_VERSION} / ${SCHEMA_VERSION - 1})`)
  return SCHEMA_VERSION
}

/** Date fields (deadline, calendar-event start_at/end_at, and the
 * deprecated event_at/event_end alias): ISO date (YYYY-MM-DD, that
 * calendar day) or datetime. null clears the field; undefined leaves
 * it alone on update. */
export function optDateField(body: Record<string, unknown>, field: string): string | null | undefined {
  const v = body[field]
  if (v === undefined) return undefined
  if (v === null) return null
  if (typeof v !== "string" || !v.trim()) throw badRequest(`Field ${field} must be an ISO date/datetime string or null`)
  const value = v.trim()
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
  const parsed = dateOnly ? new Date(`${value}T12:00:00Z`) : new Date(value)
  if (Number.isNaN(parsed.getTime()) || (dateOnly && parsed.toISOString().slice(0, 10) !== value))
    throw badRequest(`Field ${field} must be an ISO date/datetime string or null`)
  return value
}

// --- Calendar events ---------------------------------------------------------

export interface CalendarEventPayload {
  card_id: string | null
  /** Inline card shorthand: create/reuse a notification card for this
   * event in the same call (provenance required by the model). */
  card?: Record<string, unknown>
  title: string
  start_at: string
  end_at?: string
}

export type CalendarEventPatch = Partial<Omit<CalendarEventPayload, "end_at" | "card_id">> & { end_at?: string | null; card_id?: string | null }

/** Canonical snake_case wins; camelCase/short aliases are accepted on
 * input so cardId/start/end payloads work too. */
function aliased(body: Record<string, unknown>, canonical: string, ...aliases: string[]): Record<string, unknown> {
  if (body[canonical] !== undefined) return body
  for (const a of aliases) if (body[a] !== undefined) return { ...body, [canonical]: body[a] }
  return body
}

function eventFields(body: Record<string, unknown>): Record<string, unknown> {
  let b = aliased(body, "card_id", "cardId", "reference_id", "referenceId", "ticket_id")
  b = aliased(b, "start_at", "start", "starts_at", "startsAt")
  b = aliased(b, "end_at", "end", "ends_at", "endsAt")
  return b
}

/** end_at must not precede start_at. A date-only end means the end of
 * that calendar day; a date-only start means its beginning. */
export function assertEventRange(startAt: string, endAt?: string | null): void {
  if (!endAt) return
  const start = new Date(startAt.length === 10 ? `${startAt}T00:00:00` : startAt).getTime()
  const end = new Date(endAt.length === 10 ? `${endAt}T23:59:59` : endAt).getTime()
  if (end < start) throw badRequest("end_at must not be before start_at")
}

export function validateCalendarEventCreate(body: Record<string, unknown>): CalendarEventPayload {
  const b = eventFields(body)
  const start_at = optDateField(b, "start_at")
  if (!start_at) throw badRequest("Missing or empty field: start_at")
  const end_at = optDateField(b, "end_at") ?? undefined
  assertEventRange(start_at, end_at)
  const card_id = b.card_id == null || b.card_id === "" ? null : reqString(b, "card_id")
  const card = isRecord(b.card) ? b.card : undefined
  if (!card_id && !card)
    throw badRequest("Calendar events require a card: pass card_id, or inline card {dedupe_key,title,summary,provenance} to create a note card in the same call")
  return {
    card_id,
    card,
    title: reqString(b, "title").trim(),
    start_at,
    end_at,
  }
}

export function validateCalendarEventPatch(body: Record<string, unknown>): CalendarEventPatch {
  const b = eventFields(body)
  const patch: CalendarEventPatch = {}
  if (b.card_id !== undefined) {
    if (b.card_id == null || b.card_id === "") throw badRequest("card_id is required: every calendar event belongs to a card")
    patch.card_id = reqString(b, "card_id")
  }
  if (b.title !== undefined) patch.title = reqString(b, "title").trim()
  if (b.start_at !== undefined) {
    const start_at = optDateField(b, "start_at")
    if (!start_at) throw badRequest("Field start_at must be an ISO date/datetime string")
    patch.start_at = start_at
  }
  if (b.end_at !== undefined) patch.end_at = optDateField(b, "end_at")
  if (Object.keys(patch).length === 0)
    throw badRequest("Patch must set at least one of: card_id, title, start_at, end_at")
  return patch
}

/** intent is canonical; legacy kind accepted and mapped. */
const LEGACY_INTENT: Record<string, Card["intent"]> = { decision: "decide", attention: "act", fyi: "know", dashboard: "track" }
export function intentField(body: Record<string, unknown>): Card["intent"] {
  const raw = body.intent ?? body.kind
  if (raw === undefined) return "decide"
  const v = LEGACY_INTENT[raw as string] ?? raw
  if (!["decide","act","know","track","note"].includes(v as string))
    throw badRequest('Field intent must be one of: decide, act, know, track, note')
  return v as Card["intent"]
}

export function urgencyField(body: Record<string, unknown>): Card["urgency"] {
  const raw = body.urgency
  if (raw === undefined) return "today"
  const v = raw === "now" ? "urgent" : raw === "whenever" ? "normal" : raw
  if (!["urgent","today","normal"].includes(v as string)) throw badRequest('Field urgency must be one of: urgent, today, normal')
  return v as Card["urgency"]
}

export interface PushPayload {
  schema_version: number
  source_agent?: string
  intent: Card["intent"]
  title: string
  short_title?: string
  summary: string
  recommendation?: string
  waiting_on?: string
  urgency: Card["urgency"]
  tags: string[]
  expires_at?: string
  deadline?: string | null
  /** Deprecated alias: syncs one linked calendar event (see guide).
   * New code creates events via /api/calendar-events. */
  event_at?: string | null
  event_end?: string | null
  dedupe_key: string
  change_note?: string
  links: Card["links"]
  relates_to: Card["relates_to"]
  components: Block[]
  questions: Question[]
  provenance?: Card["provenance"]
  attachments: Attachment[]
  /** Body keys actually present — create-or-update applies only these on update. */
  provided: string[]
}

/** POST /api/cards body (create-or-update). source_agent is optional only
 * when dedupe_key resolves to exactly one existing card (update path). */
function validateQuestionsForSeverity(body: Record<string, unknown>): Question[] {
  const qs = validateQuestions(body.questions)
  if (qs.length && intentField(body) !== "decide")
    throw badRequest("Questions only make sense on decide cards; use intent \"decide\" or drop questions")
  return qs
}

export function validatePush(body: Record<string, unknown>): PushPayload {
  const dedupe_key = reqString(body, "dedupe_key")
  const source_agent = optString(body, "source_agent")
  if (source_agent !== undefined && !isKnownAgent(source_agent)) throw badRequest(`Unknown source_agent "${source_agent}"`)
  const provenanceRaw = body.provenance
  const provenance =
    provenanceRaw === undefined || provenanceRaw === null
      ? undefined
      : isRecord(provenanceRaw) && typeof provenanceRaw.basis === "string" && typeof provenanceRaw.infoAge === "string"
        ? (provenanceRaw as unknown as Card["provenance"])
        : (() => {
            throw badRequest("Field provenance must have basis and infoAge strings")
          })()
  return {
    schema_version: validateSchemaVersion(body.schema_version),
    source_agent,
    intent: intentField(body),
    title: reqString(body, "title"),
    short_title: optString(body, "short_title"),
    summary: reqString(body, "summary"),
    recommendation: optString(body, "recommendation"),
    waiting_on: optString(body, "waiting_on"),
    urgency: urgencyField(body),
    tags: stringArray(body, "tags"),
    expires_at: optString(body, "expires_at"),
    deadline: optDateField(body, "deadline"),
    event_at: optDateField(body, "event_at"),
    event_end: optDateField(body, "event_end"),
    dedupe_key,
    change_note: optString(body, "change_note"),
    links: linkArray(body, "links"),
    relates_to: linkArray(body, "relates_to"),
    components: validateBlocks(body.components),
    questions: validateQuestionsForSeverity(body),
    provenance,
    attachments: validateAttachments(body.attachments, source_agent ?? "owner"),
    provided: Object.keys(body),
  }
}

/** PATCH /api/cards/:id body: subset of push fields + change_note. */
export function validatePatch(body: Record<string, unknown>): Partial<PushPayload> & { change_note?: string } {
  const patch: Partial<PushPayload> & { change_note?: string } = {}
  const maybe = <K extends keyof PushPayload>(key: K, value: PushPayload[K] | undefined) => {
    if (value !== undefined) patch[key] = value
  }
  if (body.title !== undefined) maybe("title", reqString(body, "title"))
  if (body.summary !== undefined) maybe("summary", reqString(body, "summary"))
  if (body.intent !== undefined || body.kind !== undefined) maybe("intent", intentField(body))
  if (body.urgency !== undefined) maybe("urgency", urgencyField(body))
  if (body.tags !== undefined) maybe("tags", stringArray(body, "tags"))
  if (body.components !== undefined) maybe("components", validateBlocks(body.components))
  if (body.questions !== undefined) maybe("questions", validateQuestions(body.questions))
  if (body.links !== undefined) maybe("links", linkArray(body, "links"))
  if (body.relates_to !== undefined) maybe("relates_to", linkArray(body, "relates_to"))
  for (const f of ["short_title", "recommendation", "waiting_on", "expires_at"] as const)
    if (body[f] !== undefined) maybe(f, optString(body, f))
  for (const f of ["deadline", "event_at", "event_end"] as const)
    if (body[f] !== undefined) patch[f] = optDateField(body, f)
  if (body.provenance !== undefined) {
    const p = body.provenance
    if (!isRecord(p) || typeof p.basis !== "string" || typeof p.infoAge !== "string")
      throw badRequest("Field provenance must have basis and infoAge strings")
    maybe("provenance", p as unknown as Card["provenance"])
  }
  if (body.change_note !== undefined) patch.change_note = optString(body, "change_note")
  if (body.schema_version !== undefined) patch.schema_version = validateSchemaVersion(body.schema_version)
  return patch
}

// --- Answers -----------------------------------------------------------------

export function validateAnswers(card: Card, raw: unknown): Answer[] {
  if (!Array.isArray(raw) || raw.length === 0) throw badRequest("Field answers must be a non-empty array")
  const byId = new Map(card.questions.map((q) => [q.id, q]))
  return raw.map((a, i) => {
    if (!isRecord(a) || typeof a.questionId !== "string" || typeof a.optionId !== "string" || typeof a.optionLabel !== "string")
      throw badRequest(`answers[${i}] must have questionId, optionId and optionLabel strings`)
    const q = byId.get(a.questionId)
    if (!q) throw badRequest(`answers[${i}]: unknown questionId "${a.questionId}"`)
    const value = a.value === undefined || a.value === null ? undefined : String(a.value)
    if (a.optionId === "custom") {
      if (!value?.trim()) throw badRequest(`answers[${i}]: Custom answers require a value`)
    } else {
      const opt = q.options.find((o) => o.id === a.optionId)
      if (!opt) throw badRequest(`answers[${i}]: unknown optionId "${a.optionId}" for question "${q.id}"`)
      if (opt.input && !value?.trim()) throw badRequest(`answers[${i}]: option "${opt.id}" requires an input value`)
      if (opt.input?.type === "number" && value !== undefined && Number.isNaN(Number(value)))
        throw badRequest(`answers[${i}]: input value must be a number`)
    }
    const answer = { questionId: a.questionId, prompt: typeof a.prompt === "string" ? a.prompt : q.prompt, optionId: a.optionId, optionLabel: a.optionLabel, value }
    return { ...answer, displayLabel: answerDisplayLabel(answer) }
  })
}
