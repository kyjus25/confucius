// Hand-rolled payload validation (no validation dependency). Shapes mirror
// src/lib/types.ts; tunables follow PRD sections 5–6. Unknown component
// block types are rejected so agents fix payloads instead of rendering
// broken cards.

import { badRequest } from "./errors"
import { answerDisplayLabel } from "../src/lib/response"
import { parseSearchParams, type ParsedSearchParams } from "../src/lib/search"
import { isKnownAgent } from "./db"
import { validateOutboundUrl } from "./outbound-url"
import {
  extractIdempotencyKey,
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IDEMPOTENCY_KEY_MIN_LENGTH,
  IDEMPOTENCY_WINDOW_HOURS,
  validateIdempotencyKey,
} from "./idempotency"
import {
  ACCORDION_BODY_MAX_CHARS,
  ACCORDION_MAX_ITEMS,
  ACCORDION_TITLE_MAX_CHARS,
  ATTACHMENT_MAX_UPLOAD_BYTES,
  ATTACHMENT_PREVIEW_MAX_BYTES,
  ATTACHMENT_TEXT_PREVIEW_MAX_BYTES,
  BADGE_LABEL_MAX_CHARS,
  BADGE_ROW_MAX_ITEMS,
  BEFORE_AFTER_BODY_MAX_CHARS,
  BEFORE_AFTER_CAPTION_MAX_CHARS,
  BEFORE_AFTER_LABEL_MAX_CHARS,
  BLOCK_ID_MAX_CHARS,
  BLOCK_ID_PATTERN,
  CALENDAR_DETAIL_MAX_CHARS,
  CALENDAR_LABEL_MAX_CHARS,
  CALENDAR_MAX_DAYS,
  CALENDAR_TITLE_MAX_CHARS,
  CALENDAR_UNIT_MAX_CHARS,
  COUNTDOWN_LABEL_MAX_CHARS,
  COUNTDOWN_NOTE_MAX_CHARS,
  DASHBOARD_ORDER_MAX,
  DASHBOARD_ORDER_MIN,
  DASHBOARD_SECTION_MAX_CHARS,
  DASHBOARD_SPANS,
  DASHBOARD_WIDGET_KINDS,
  DIFF_LANGUAGE_MAX_CHARS,
  DIFF_LINE_TEXT_MAX_CHARS,
  DIFF_MAX_LINES,
  DIFF_TITLE_MAX_CHARS,
  DIVIDER_LABEL_MAX_CHARS,
  FILE_ATTACHMENT_ID_MAX_CHARS,
  FORM_FIELD_LABEL_MAX_CHARS,
  FORM_MAX_FIELDS,
  FORM_MIN_FIELDS,
  FORM_PLACEHOLDER_MAX_CHARS,
  FORM_SELECT_MAX_OPTIONS,
  FORM_SELECT_MIN_OPTIONS,
  FORM_SELECT_OPTION_MAX_CHARS,
  FORM_TEXT_ANSWER_MAX_CHARS,
  FORM_TITLE_MAX_CHARS,
  GALLERY_ALT_MAX_CHARS,
  GALLERY_CAPTION_MAX_CHARS,
  GALLERY_MAX_IMAGES,
  GALLERY_TITLE_MAX_CHARS,
  KEY_POINTS_ITEM_MAX_CHARS,
  KEY_POINTS_MAX_ITEMS,
  KEY_POINTS_TITLE_MAX_CHARS,
  LINK_KINDS,
  MAP_ADDRESS_MAX_CHARS,
  MAP_HREF_MAX_CHARS,
  MAP_LABEL_MAX_CHARS,
  MAP_QUERY_MAX_CHARS,
  METRIC_DELTA_MAX_CHARS,
  METRIC_LABEL_MAX_CHARS,
  METRIC_NOTE_MAX_CHARS,
  METRIC_VALUE_MAX_CHARS,
  POLL_MAX_OPTIONS,
  POLL_MIN_OPTIONS,
  POLL_OPTION_DETAIL_MAX_CHARS,
  POLL_OPTION_LABEL_MAX_CHARS,
  POLL_QUESTION_MAX_CHARS,
  PREVIEW_SAFE_MIMES,
  QUOTE_AUTHOR_MAX_CHARS,
  QUOTE_BODY_MAX_CHARS,
  QUOTE_SOURCE_HREF_MAX_CHARS,
  QUOTE_SOURCE_LABEL_MAX_CHARS,
  RELATION_CARD_ID_MAX_CHARS,
  RELATION_KINDS,
  RELATIONS_MAX_ITEMS,
  SCHEMA_VERSION,
  STEPS_DETAIL_MAX_CHARS,
  STEPS_MAX_ITEMS,
  STEPS_TITLE_MAX_CHARS,
  SUMMARY_MAX_CHARS,
  WEBHOOK_EVENT_MAX_CHARS,
  WEBHOOK_LABEL_MAX_CHARS,
  WEBHOOK_MAX_EVENTS,
  WEBHOOK_URL_MAX_CHARS,
  type AccordionBlock,
  type AccordionBlockItem,
  type Answer,
  type Attachment,
  type BadgeTone,
  type BeforeAfterImage,
  type BeforeAfterSide,
  type Block,
  type CalendarBlock,
  type CalendarBlockDay,
  type CalendarTone,
  type Card,
  type CardRelationInput,
  type ContentBlock,
  type DashboardLayout,
  type DashboardSpan,
  type DashboardWidgetKind,
  type DiffLine,
  type DiffLineKind,
  type FormBlock,
  type FormField,
  type FormFieldType,
  type FormSubmissionPayload,
  type GalleryImage,
  type Link,
  type LinkKind,
  type PollBlock,
  type PollOption,
  type PollSubmissionPayload,
  type Question,
  type RelationKind,
  type StepStatus,
  type Tone,
} from "../src/lib/types"
import { isValidHttpsUrl, isValidQuoteHref, parseIsoDateMs } from "../src/components/blocks/block-helpers"

export {
  ACCORDION_BODY_MAX_CHARS,
  ACCORDION_MAX_ITEMS,
  ACCORDION_TITLE_MAX_CHARS,
  ATTACHMENT_MAX_UPLOAD_BYTES,
  ATTACHMENT_PREVIEW_MAX_BYTES,
  ATTACHMENT_TEXT_PREVIEW_MAX_BYTES,
  BADGE_LABEL_MAX_CHARS,
  BADGE_ROW_MAX_ITEMS,
  BEFORE_AFTER_BODY_MAX_CHARS,
  BEFORE_AFTER_CAPTION_MAX_CHARS,
  BEFORE_AFTER_LABEL_MAX_CHARS,
  BLOCK_ID_MAX_CHARS,
  BLOCK_ID_PATTERN,
  CALENDAR_DETAIL_MAX_CHARS,
  CALENDAR_LABEL_MAX_CHARS,
  CALENDAR_MAX_DAYS,
  CALENDAR_TITLE_MAX_CHARS,
  CALENDAR_UNIT_MAX_CHARS,
  COUNTDOWN_LABEL_MAX_CHARS,
  COUNTDOWN_NOTE_MAX_CHARS,
  DASHBOARD_ORDER_MAX,
  DASHBOARD_ORDER_MIN,
  DASHBOARD_SECTION_MAX_CHARS,
  DASHBOARD_SPANS,
  DASHBOARD_WIDGET_KINDS,
  DIFF_LANGUAGE_MAX_CHARS,
  DIFF_LINE_TEXT_MAX_CHARS,
  DIFF_MAX_LINES,
  DIFF_TITLE_MAX_CHARS,
  DIVIDER_LABEL_MAX_CHARS,
  FILE_ATTACHMENT_ID_MAX_CHARS,
  FORM_FIELD_LABEL_MAX_CHARS,
  FORM_MAX_FIELDS,
  FORM_MIN_FIELDS,
  FORM_PLACEHOLDER_MAX_CHARS,
  FORM_SELECT_MAX_OPTIONS,
  FORM_SELECT_MIN_OPTIONS,
  FORM_SELECT_OPTION_MAX_CHARS,
  FORM_TEXT_ANSWER_MAX_CHARS,
  FORM_TITLE_MAX_CHARS,
  GALLERY_ALT_MAX_CHARS,
  GALLERY_CAPTION_MAX_CHARS,
  GALLERY_MAX_IMAGES,
  GALLERY_TITLE_MAX_CHARS,
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IDEMPOTENCY_KEY_MIN_LENGTH,
  IDEMPOTENCY_WINDOW_HOURS,
  KEY_POINTS_ITEM_MAX_CHARS,
  KEY_POINTS_MAX_ITEMS,
  KEY_POINTS_TITLE_MAX_CHARS,
  MAP_ADDRESS_MAX_CHARS,
  MAP_HREF_MAX_CHARS,
  MAP_LABEL_MAX_CHARS,
  MAP_QUERY_MAX_CHARS,
  METRIC_DELTA_MAX_CHARS,
  METRIC_LABEL_MAX_CHARS,
  METRIC_NOTE_MAX_CHARS,
  METRIC_VALUE_MAX_CHARS,
  POLL_MAX_OPTIONS,
  POLL_MIN_OPTIONS,
  POLL_OPTION_DETAIL_MAX_CHARS,
  POLL_OPTION_LABEL_MAX_CHARS,
  POLL_QUESTION_MAX_CHARS,
  PREVIEW_SAFE_MIMES,
  QUOTE_AUTHOR_MAX_CHARS,
  QUOTE_BODY_MAX_CHARS,
  QUOTE_SOURCE_HREF_MAX_CHARS,
  QUOTE_SOURCE_LABEL_MAX_CHARS,
  RELATION_CARD_ID_MAX_CHARS,
  RELATION_KINDS,
  RELATIONS_MAX_ITEMS,
  STEPS_DETAIL_MAX_CHARS,
  STEPS_MAX_ITEMS,
  STEPS_TITLE_MAX_CHARS,
  SUMMARY_MAX_CHARS,
  WEBHOOK_EVENT_MAX_CHARS,
  WEBHOOK_LABEL_MAX_CHARS,
  WEBHOOK_MAX_EVENTS,
  WEBHOOK_URL_MAX_CHARS,
  extractIdempotencyKey,
  validateIdempotencyKey,
}

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

export function reqString(body: Record<string, unknown>, field: string): string {
  const v = body[field]
  if (typeof v !== "string" || !v.trim()) throw badRequest(`Missing or empty field: ${field}`)
  return v
}

export function validateSummary(body: Record<string, unknown>): string {
  const v = reqString(body, "summary")
  const len = v.trim().length
  if (len > SUMMARY_MAX_CHARS) {
    throw badRequest(
      `Field summary must be at most ${SUMMARY_MAX_CHARS} characters (got ${len}). Keep summary to 1-2 short lines and put details in an accordion block in components[].`,
    )
  }
  return v
}

export function optString(body: Record<string, unknown>, field: string): string | undefined {
  const v = body[field]
  if (v === undefined || v === null) return undefined
  if (typeof v !== "string") throw badRequest(`Field ${field} must be a string`)
  return v
}

export function validateOptionalBaseUpdatedAt(body: Record<string, unknown>): string | undefined {
  const raw = body.base_updated_at
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== "string" || !raw.trim()) {
    throw badRequest("Field base_updated_at must be a non-empty string")
  }
  return raw.trim()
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

export function assertNoSelfRelations(cardId: string, relations: readonly CardRelationInput[]): void {
  const id = cardId.trim()
  if (!id) return
  for (let i = 0; i < relations.length; i++) {
    if (relations[i].card_id === id) {
      throw badRequest(`relations[${i}]: card cannot relate to itself ("${id}")`)
    }
  }
}

/** Validate declared card-to-card relations. Unknown target card_ids are
 * allowed (agents may push cards before targets exist; UI renders missing
 * targets gracefully). Self-relations are rejected, duplicates are deduped,
 * unknown keys are rejected, and entries are capped at RELATIONS_MAX_ITEMS. */
export function validateRelations(raw: unknown, opts?: { selfCardId?: string }): CardRelationInput[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw badRequest("Field relations must be an array")
  if (raw.length > RELATIONS_MAX_ITEMS) {
    throw badRequest(`Field relations may have at most ${RELATIONS_MAX_ITEMS} entries (got ${raw.length})`)
  }
  const selfId = opts?.selfCardId?.trim() || undefined
  const seen = new Set<string>()
  const out: CardRelationInput[] = []
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    const itemPath = `relations[${i}]`
    if (!isRecord(item)) throw badRequest(`${itemPath} must be an object with card_id and kind`)
    rejectUnknownKeys(item, ["card_id", "kind"], itemPath)
    const card_id = reqBoundedString(item, "card_id", RELATION_CARD_ID_MAX_CHARS, itemPath)
    if (typeof item.kind !== "string" || !(RELATION_KINDS as readonly string[]).includes(item.kind)) {
      throw badRequest(`${itemPath}: kind must be one of: ${RELATION_KINDS.join(", ")}`)
    }
    const kind = item.kind as RelationKind
    if (selfId && card_id === selfId) {
      throw badRequest(`${itemPath}: card cannot relate to itself ("${selfId}")`)
    }
    const key = `${card_id}:${kind}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ card_id, kind })
  }
  return out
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
  "divider", "badge_row", "before_after", "metric", "steps", "key_points", "calendar", "map", "countdown", "diff", "gallery", "poll", "form",
  "accordion",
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
  divider: [],
  badge_row: ["badges"],
  before_after: ["before", "after"],
  metric: ["label", "value"],
  steps: ["items"],
  key_points: ["items"],
  calendar: ["days"],
  map: ["label"],
  countdown: ["label", "target"],
  diff: ["lines"],
  gallery: ["images"],
  poll: ["id", "question", "options"],
  form: ["id", "fields"],
  accordion: ["items"],
}

const TONES: readonly Tone[] = ["ok", "warn", "bad", "neutral"]
const BADGE_TONES: readonly BadgeTone[] = ["ok", "warn", "bad", "neutral", "info"]
const STEP_STATUSES: readonly StepStatus[] = ["done", "current", "todo"]
const DIFF_LINE_KINDS: readonly DiffLineKind[] = ["add", "remove", "context"]
const FORM_FIELD_TYPES: readonly FormFieldType[] = ["text", "select", "date"]

function rejectUnknownKeys(obj: Record<string, unknown>, allowed: readonly string[], path: string): void {
  const unknown = Object.keys(obj).filter((k) => !allowed.includes(k))
  if (unknown.length > 0) {
    throw badRequest(`${path}: unknown field(s) ${unknown.map((k) => `"${k}"`).join(", ")}. Allowed: ${allowed.join(", ")}`)
  }
}

function reqBoundedString(obj: Record<string, unknown>, field: string, maxChars: number, path: string): string {
  const raw = obj[field]
  if (typeof raw !== "string" || !raw.trim()) {
    throw badRequest(`${path}: missing or empty ${field}`)
  }
  const trimmed = raw.trim()
  if (trimmed.length > maxChars) {
    throw badRequest(`${path}: ${field} must be at most ${maxChars} characters (got ${trimmed.length})`)
  }
  return trimmed
}

function optBoundedString(obj: Record<string, unknown>, field: string, maxChars: number, path: string): string | undefined {
  const raw = obj[field]
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== "string") {
    throw badRequest(`${path}: ${field} must be a string`)
  }
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (trimmed.length > maxChars) {
    throw badRequest(`${path}: ${field} must be at most ${maxChars} characters (got ${trimmed.length})`)
  }
  return trimmed
}

function validateFileBlock(b: Record<string, unknown>, path: string): Extract<ContentBlock, { type: "file" }> {
  const blockPath = `${path} (file)`
  rejectUnknownKeys(b, ["type", "attachment_id"], blockPath)
  const attachment_id = reqBoundedString(b, "attachment_id", FILE_ATTACHMENT_ID_MAX_CHARS, blockPath)
  return { type: "file", attachment_id }
}

function validateDividerBlock(b: Record<string, unknown>, path: string): Extract<ContentBlock, { type: "divider" }> {
  const blockPath = `${path} (divider)`
  rejectUnknownKeys(b, ["type", "label"], blockPath)
  const label = optBoundedString(b, "label", DIVIDER_LABEL_MAX_CHARS, blockPath)
  return label !== undefined ? { type: "divider", label } : { type: "divider" }
}

function validateBadgeRowBlock(b: Record<string, unknown>, path: string): Extract<ContentBlock, { type: "badge_row" }> {
  const blockPath = `${path} (badge_row)`
  rejectUnknownKeys(b, ["type", "badges"], blockPath)
  const rawBadges = b.badges
  if (!Array.isArray(rawBadges) || rawBadges.length === 0) {
    throw badRequest(`${blockPath}: badges must be a non-empty array (1-${BADGE_ROW_MAX_ITEMS} items)`)
  }
  if (rawBadges.length > BADGE_ROW_MAX_ITEMS) {
    throw badRequest(`${blockPath}: badges may have at most ${BADGE_ROW_MAX_ITEMS} entries (got ${rawBadges.length})`)
  }
  const badges = rawBadges.map((raw, j) => {
    const itemPath = `${blockPath}.badges[${j}]`
    if (!isRecord(raw)) throw badRequest(`${itemPath} must be an object with label and optional tone`)
    rejectUnknownKeys(raw, ["label", "tone"], itemPath)
    const label = reqBoundedString(raw, "label", BADGE_LABEL_MAX_CHARS, itemPath)
    let tone: BadgeTone | undefined
    if (raw.tone !== undefined && raw.tone !== null) {
      if (typeof raw.tone !== "string" || !BADGE_TONES.includes(raw.tone as BadgeTone)) {
        throw badRequest(`${itemPath}: tone must be one of: ${BADGE_TONES.join(", ")}`)
      }
      tone = raw.tone as BadgeTone
    }
    return tone !== undefined ? { label, tone } : { label }
  })
  return { type: "badge_row", badges }
}

function validateBeforeAfterSide(raw: unknown, sidePath: string): BeforeAfterSide {
  if (!isRecord(raw)) {
    throw badRequest(`${sidePath} must be an object with body and/or image`)
  }
  rejectUnknownKeys(raw, ["label", "body", "image"], sidePath)
  const label = optBoundedString(raw, "label", BEFORE_AFTER_LABEL_MAX_CHARS, sidePath)
  let body: string | undefined
  if (raw.body !== undefined && raw.body !== null) {
    if (typeof raw.body !== "string") throw badRequest(`${sidePath}: body must be a string`)
    if (raw.body.length > BEFORE_AFTER_BODY_MAX_CHARS) {
      throw badRequest(`${sidePath}: body must be at most ${BEFORE_AFTER_BODY_MAX_CHARS} characters (got ${raw.body.length})`)
    }
    if (raw.body.trim().length > 0) body = raw.body
  }
  let image: BeforeAfterImage | undefined
  if (raw.image !== undefined && raw.image !== null) {
    const imgPath = `${sidePath}.image`
    if (!isRecord(raw.image)) throw badRequest(`${imgPath} must be an object with src and alt strings`)
    rejectUnknownKeys(raw.image, ["src", "alt", "caption"], imgPath)
    const src = reqBoundedString(raw.image, "src", 2048, imgPath)
    const alt = reqBoundedString(raw.image, "alt", BEFORE_AFTER_CAPTION_MAX_CHARS, imgPath)
    const caption = optBoundedString(raw.image, "caption", BEFORE_AFTER_CAPTION_MAX_CHARS, imgPath)
    image = caption !== undefined ? { src, alt, caption } : { src, alt }
  }
  if (!body && !image) {
    throw badRequest(`${sidePath}: must include a non-empty body or image`)
  }
  const side: BeforeAfterSide = {}
  if (label !== undefined) side.label = label
  if (body !== undefined) side.body = body
  if (image !== undefined) side.image = image
  return side
}

function validateBeforeAfterBlock(b: Record<string, unknown>, path: string): Extract<ContentBlock, { type: "before_after" }> {
  const blockPath = `${path} (before_after)`
  rejectUnknownKeys(b, ["type", "before", "after"], blockPath)
  return {
    type: "before_after",
    before: validateBeforeAfterSide(b.before, `${blockPath}.before`),
    after: validateBeforeAfterSide(b.after, `${blockPath}.after`),
  }
}

function validateMetricBlock(b: Record<string, unknown>, path: string): Extract<ContentBlock, { type: "metric" }> {
  const blockPath = `${path} (metric)`
  rejectUnknownKeys(b, ["type", "label", "value", "delta", "tone", "note"], blockPath)
  const label = reqBoundedString(b, "label", METRIC_LABEL_MAX_CHARS, blockPath)
  const value = reqBoundedString(b, "value", METRIC_VALUE_MAX_CHARS, blockPath)
  const delta = optBoundedString(b, "delta", METRIC_DELTA_MAX_CHARS, blockPath)
  const note = optBoundedString(b, "note", METRIC_NOTE_MAX_CHARS, blockPath)
  let tone: Tone | undefined
  if (b.tone !== undefined && b.tone !== null) {
    if (typeof b.tone !== "string" || !TONES.includes(b.tone as Tone)) {
      throw badRequest(`${blockPath}: tone must be one of: ${TONES.join(", ")}`)
    }
    tone = b.tone as Tone
  }
  const out: Extract<ContentBlock, { type: "metric" }> = { type: "metric", label, value }
  if (delta !== undefined) out.delta = delta
  if (tone !== undefined) out.tone = tone
  if (note !== undefined) out.note = note
  return out
}

function validateStepsBlock(b: Record<string, unknown>, path: string): Extract<ContentBlock, { type: "steps" }> {
  const blockPath = `${path} (steps)`
  rejectUnknownKeys(b, ["type", "items"], blockPath)
  const rawItems = b.items
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw badRequest(`${blockPath}: items must be a non-empty array (1-${STEPS_MAX_ITEMS} items)`)
  }
  if (rawItems.length > STEPS_MAX_ITEMS) {
    throw badRequest(`${blockPath}: items may have at most ${STEPS_MAX_ITEMS} entries (got ${rawItems.length})`)
  }
  const items = rawItems.map((raw, j) => {
    const itemPath = `${blockPath}.items[${j}]`
    if (!isRecord(raw)) throw badRequest(`${itemPath} must be an object with title and optional detail/status`)
    rejectUnknownKeys(raw, ["title", "detail", "status"], itemPath)
    const title = reqBoundedString(raw, "title", STEPS_TITLE_MAX_CHARS, itemPath)
    const detail = optBoundedString(raw, "detail", STEPS_DETAIL_MAX_CHARS, itemPath)
    let status: StepStatus | undefined
    if (raw.status !== undefined && raw.status !== null) {
      if (typeof raw.status !== "string" || !STEP_STATUSES.includes(raw.status as StepStatus)) {
        throw badRequest(`${itemPath}: status must be one of: ${STEP_STATUSES.join(", ")}`)
      }
      status = raw.status as StepStatus
    }
    const item: Extract<ContentBlock, { type: "steps" }>["items"][number] = { title }
    if (detail !== undefined) item.detail = detail
    if (status !== undefined) item.status = status
    return item
  })
  return { type: "steps", items }
}

function validateKeyPointsBlock(b: Record<string, unknown>, path: string): Extract<ContentBlock, { type: "key_points" }> {
  const blockPath = `${path} (key_points)`
  rejectUnknownKeys(b, ["type", "title", "items"], blockPath)
  const title = optBoundedString(b, "title", KEY_POINTS_TITLE_MAX_CHARS, blockPath)
  const rawItems = b.items
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw badRequest(`${blockPath}: items must be a non-empty array (1-${KEY_POINTS_MAX_ITEMS} items)`)
  }
  if (rawItems.length > KEY_POINTS_MAX_ITEMS) {
    throw badRequest(`${blockPath}: items may have at most ${KEY_POINTS_MAX_ITEMS} entries (got ${rawItems.length})`)
  }
  const items = rawItems.map((raw, j) => {
    const itemPath = `${blockPath}.items[${j}]`
    if (typeof raw !== "string" || !raw.trim()) {
      throw badRequest(`${itemPath} must be a non-empty string`)
    }
    const trimmed = raw.trim()
    if (trimmed.length > KEY_POINTS_ITEM_MAX_CHARS) {
      throw badRequest(`${itemPath} must be at most ${KEY_POINTS_ITEM_MAX_CHARS} characters (got ${trimmed.length})`)
    }
    return trimmed
  })
  return title !== undefined ? { type: "key_points", title, items } : { type: "key_points", items }
}

function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T12:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function validateCalendarBlock(
  b: Record<string, unknown>,
  path: string,
  seenInteractiveIds: Set<string>,
): CalendarBlock {
  const blockPath = `${path} (calendar)`
  rejectUnknownKeys(b, ["type", "month", "title", "unit", "days"], blockPath)

  let month: string | undefined
  if (b.month !== undefined && b.month !== null) {
    if (typeof b.month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month.trim())) {
      throw badRequest(`${blockPath}: month must be a YYYY-MM string`)
    }
    month = b.month.trim()
  }

  const title = optBoundedString(b, "title", CALENDAR_TITLE_MAX_CHARS, blockPath)
  const unit = optBoundedString(b, "unit", CALENDAR_UNIT_MAX_CHARS, blockPath)

  const rawDays = b.days
  if (!Array.isArray(rawDays)) {
    throw badRequest(`${blockPath}: days must be an array`)
  }
  if (rawDays.length > CALENDAR_MAX_DAYS) {
    throw badRequest(`${blockPath}: days may have at most ${CALENDAR_MAX_DAYS} entries (got ${rawDays.length})`)
  }
  if (rawDays.length === 0 && !month) {
    throw badRequest(`${blockPath}: month is required when days is empty`)
  }

  const seenDates = new Set<string>()
  const days: CalendarBlockDay[] = rawDays.map((raw, j) => {
    const itemPath = `${blockPath}.days[${j}]`
    if (!isRecord(raw)) {
      throw badRequest(`${itemPath} must be an object with date and optional value/label/tone/detail/blocks`)
    }
    rejectUnknownKeys(raw, ["date", "value", "label", "tone", "detail", "blocks"], itemPath)

    if (typeof raw.date !== "string" || !isValidCalendarDate(raw.date.trim())) {
      throw badRequest(`${itemPath}: date must be a valid YYYY-MM-DD calendar date`)
    }
    const date = raw.date.trim()
    if (seenDates.has(date)) {
      throw badRequest(`${itemPath}: duplicate date "${date}"`)
    }
    seenDates.add(date)

    let value: number | undefined
    if (raw.value !== undefined && raw.value !== null) {
      if (typeof raw.value !== "number" || !Number.isFinite(raw.value)) {
        throw badRequest(`${itemPath}: value must be a finite number`)
      }
      value = raw.value
    }

    const label = optBoundedString(raw, "label", CALENDAR_LABEL_MAX_CHARS, itemPath)

    let tone: CalendarTone | undefined
    if (raw.tone !== undefined && raw.tone !== null) {
      if (typeof raw.tone !== "string" || !BADGE_TONES.includes(raw.tone as BadgeTone)) {
        throw badRequest(`${itemPath}: tone must be one of: ${BADGE_TONES.join(", ")}`)
      }
      tone = raw.tone as CalendarTone
    }

    const detail = optBoundedString(raw, "detail", CALENDAR_DETAIL_MAX_CHARS, itemPath)

    let blocks: ContentBlock[] | undefined
    if (raw.blocks !== undefined && raw.blocks !== null) {
      if (!Array.isArray(raw.blocks)) throw badRequest(`${itemPath}: blocks must be an array`)
      if (raw.blocks.length > 0) {
        blocks = validateBlocksInternal(
          raw.blocks,
          { allowAccordion: false, allowCalendar: false },
          `${itemPath}.blocks`,
          seenInteractiveIds,
        ) as ContentBlock[]
      }
    }

    const day: CalendarBlockDay = { date }
    if (value !== undefined) day.value = value
    if (label !== undefined) day.label = label
    if (tone !== undefined) day.tone = tone
    if (detail !== undefined) day.detail = detail
    if (blocks !== undefined) day.blocks = blocks
    return day
  })

  const out: CalendarBlock = { type: "calendar", days }
  if (month !== undefined) out.month = month
  if (title !== undefined) out.title = title
  if (unit !== undefined) out.unit = unit
  return out
}

function validateMapBlock(b: Record<string, unknown>, path: string): Extract<ContentBlock, { type: "map" }> {
  const blockPath = `${path} (map)`
  rejectUnknownKeys(b, ["type", "label", "address", "query", "lat", "lng", "href"], blockPath)
  const label = reqBoundedString(b, "label", MAP_LABEL_MAX_CHARS, blockPath)
  const address = optBoundedString(b, "address", MAP_ADDRESS_MAX_CHARS, blockPath)
  const query = optBoundedString(b, "query", MAP_QUERY_MAX_CHARS, blockPath)
  const href = optBoundedString(b, "href", MAP_HREF_MAX_CHARS, blockPath)
  if (href !== undefined && !isValidHttpsUrl(href)) {
    throw badRequest(`${blockPath}: href must be a valid https URL`)
  }

  const hasLat = b.lat !== undefined && b.lat !== null
  const hasLng = b.lng !== undefined && b.lng !== null
  if (hasLat !== hasLng) {
    throw badRequest(`${blockPath}: lat and lng must both be provided or both omitted`)
  }

  let lat: number | undefined
  let lng: number | undefined
  if (hasLat && hasLng) {
    if (typeof b.lat !== "number" || !Number.isFinite(b.lat) || b.lat < -90 || b.lat > 90) {
      throw badRequest(`${blockPath}: lat must be a finite number between -90 and 90`)
    }
    if (typeof b.lng !== "number" || !Number.isFinite(b.lng) || b.lng < -180 || b.lng > 180) {
      throw badRequest(`${blockPath}: lng must be a finite number between -180 and 180`)
    }
    lat = b.lat
    lng = b.lng
  }

  if (!query && !address && (lat === undefined || lng === undefined)) {
    throw badRequest(`${blockPath}: must include at least one of query, address, or lat+lng`)
  }

  const out: Extract<ContentBlock, { type: "map" }> = { type: "map", label }
  if (address !== undefined) out.address = address
  if (query !== undefined) out.query = query
  if (lat !== undefined && lng !== undefined) {
    out.lat = lat
    out.lng = lng
  }
  if (href !== undefined) out.href = href
  return out
}

function validateCountdownBlock(b: Record<string, unknown>, path: string): Extract<ContentBlock, { type: "countdown" }> {
  const blockPath = `${path} (countdown)`
  rejectUnknownKeys(b, ["type", "label", "target", "start", "note"], blockPath)
  const label = reqBoundedString(b, "label", COUNTDOWN_LABEL_MAX_CHARS, blockPath)

  if (typeof b.target !== "string" || !b.target.trim()) {
    throw badRequest(`${blockPath}: target must be a valid ISO date or datetime`)
  }
  const target = b.target.trim()
  const parsedTarget = parseIsoDateMs(target)
  if (!parsedTarget) {
    throw badRequest(`${blockPath}: target must be a valid ISO date or datetime`)
  }

  let start: string | undefined
  if (b.start !== undefined && b.start !== null) {
    if (typeof b.start !== "string" || !b.start.trim()) {
      throw badRequest(`${blockPath}: start must be a valid ISO date or datetime`)
    }
    const candidate = b.start.trim()
    const parsedStart = parseIsoDateMs(candidate)
    if (!parsedStart) {
      throw badRequest(`${blockPath}: start must be a valid ISO date or datetime`)
    }
    if (parsedStart.ms >= parsedTarget.ms) {
      throw badRequest(`${blockPath}: start must be before target`)
    }
    start = candidate
  }

  const note = optBoundedString(b, "note", COUNTDOWN_NOTE_MAX_CHARS, blockPath)
  const out: Extract<ContentBlock, { type: "countdown" }> = { type: "countdown", label, target }
  if (start !== undefined) out.start = start
  if (note !== undefined) out.note = note
  return out
}

function validateQuoteBlock(b: Record<string, unknown>, path: string): Extract<ContentBlock, { type: "quote" }> {
  const blockPath = `${path} (quote)`
  rejectUnknownKeys(b, ["type", "body", "author", "source"], blockPath)
  const body = reqBoundedString(b, "body", QUOTE_BODY_MAX_CHARS, blockPath)
  const author = reqBoundedString(b, "author", QUOTE_AUTHOR_MAX_CHARS, blockPath)

  const sourcePath = `${blockPath}.source`
  if (!isRecord(b.source)) {
    throw badRequest(`${sourcePath} must be an object with label and href strings`)
  }
  rejectUnknownKeys(b.source, ["label", "href", "kind"], sourcePath)
  const label = reqBoundedString(b.source, "label", QUOTE_SOURCE_LABEL_MAX_CHARS, sourcePath)
  const href = reqBoundedString(b.source, "href", QUOTE_SOURCE_HREF_MAX_CHARS, sourcePath)
  if (!isValidQuoteHref(href)) {
    throw badRequest(`${sourcePath}: href must be an https URL or a root-relative path (/...)`)
  }
  let kind: LinkKind | undefined
  if (b.source.kind !== undefined && b.source.kind !== null) {
    if (typeof b.source.kind !== "string" || !(LINK_KINDS as readonly string[]).includes(b.source.kind)) {
      throw badRequest(`${sourcePath}: kind must be one of: ${LINK_KINDS.join(", ")}`)
    }
    kind = b.source.kind as LinkKind
  }
  const source: Link = kind !== undefined ? { label, href, kind } : { label, href }
  return { type: "quote", body, author, source }
}

function validateDiffBlock(b: Record<string, unknown>, path: string): Extract<ContentBlock, { type: "diff" }> {
  const blockPath = `${path} (diff)`
  rejectUnknownKeys(b, ["type", "title", "language", "lines"], blockPath)
  const title = optBoundedString(b, "title", DIFF_TITLE_MAX_CHARS, blockPath)
  const language = optBoundedString(b, "language", DIFF_LANGUAGE_MAX_CHARS, blockPath)
  const rawLines = b.lines
  if (!Array.isArray(rawLines) || rawLines.length === 0) {
    throw badRequest(`${blockPath}: lines must be a non-empty array (1-${DIFF_MAX_LINES} lines)`)
  }
  if (rawLines.length > DIFF_MAX_LINES) {
    throw badRequest(`${blockPath}: lines may have at most ${DIFF_MAX_LINES} entries (got ${rawLines.length})`)
  }
  const lines: DiffLine[] = rawLines.map((raw, j) => {
    const itemPath = `${blockPath}.lines[${j}]`
    if (!isRecord(raw)) throw badRequest(`${itemPath} must be an object with kind and text`)
    rejectUnknownKeys(raw, ["kind", "text"], itemPath)
    if (typeof raw.kind !== "string" || !DIFF_LINE_KINDS.includes(raw.kind as DiffLineKind)) {
      throw badRequest(`${itemPath}: kind must be one of: ${DIFF_LINE_KINDS.join(", ")}`)
    }
    if (typeof raw.text !== "string") {
      throw badRequest(`${itemPath}: text must be a string`)
    }
    if (raw.text.length > DIFF_LINE_TEXT_MAX_CHARS) {
      throw badRequest(`${itemPath}: text must be at most ${DIFF_LINE_TEXT_MAX_CHARS} characters (got ${raw.text.length})`)
    }
    return { kind: raw.kind as DiffLineKind, text: raw.text }
  })
  const out: Extract<ContentBlock, { type: "diff" }> = { type: "diff", lines }
  if (title !== undefined) out.title = title
  if (language !== undefined) out.language = language
  return out
}

const GALLERY_RASTER_DATA_URI = /^data:image\/(png|jpeg|gif|webp)(?:;[a-z0-9.+-]+=[a-z0-9.+-]+)*(?:;base64)?,.+$/i
const GALLERY_SVG_DATA_URI = /^data:image\/svg\+xml\b/i
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/

function validateGalleryImageSrc(raw: unknown, itemPath: string): string {
  if (typeof raw !== "string" || !raw.trim()) {
    throw badRequest(`${itemPath}: missing or empty src`)
  }
  const trimmed = raw.trim()
  if (CONTROL_CHARS.test(trimmed)) {
    throw badRequest(`${itemPath}: src contains invalid control characters`)
  }
  if (GALLERY_SVG_DATA_URI.test(trimmed)) {
    throw badRequest(
      `${itemPath}: src data:image/svg+xml is rejected (script risk). Allowed: https://, http://, root-relative /, or data:image/(png|jpeg|gif|webp)`,
    )
  }
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
      throw badRequest(
        `${itemPath}: src must use https://, http://, root-relative /, or data:image/(png|jpeg|gif|webp)`,
      )
    }
    return trimmed
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      if ((parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.hostname) {
        return trimmed
      }
    } catch {
      // Fall through to error below
    }
    throw badRequest(
      `${itemPath}: src must be a valid https:// or http:// URL`,
    )
  }
  if (GALLERY_RASTER_DATA_URI.test(trimmed)) {
    return trimmed
  }
  throw badRequest(
    `${itemPath}: src must use https://, http://, root-relative /, or data:image/(png|jpeg|gif|webp)`,
  )
}

function validateGalleryBlock(b: Record<string, unknown>, path: string): Extract<ContentBlock, { type: "gallery" }> {
  const blockPath = `${path} (gallery)`
  rejectUnknownKeys(b, ["type", "title", "images"], blockPath)
  const title = optBoundedString(b, "title", GALLERY_TITLE_MAX_CHARS, blockPath)
  const rawImages = b.images
  if (!Array.isArray(rawImages) || rawImages.length === 0) {
    throw badRequest(`${blockPath}: images must be a non-empty array (1-${GALLERY_MAX_IMAGES} images)`)
  }
  if (rawImages.length > GALLERY_MAX_IMAGES) {
    throw badRequest(`${blockPath}: images may have at most ${GALLERY_MAX_IMAGES} entries (got ${rawImages.length})`)
  }
  const images: GalleryImage[] = rawImages.map((raw, j) => {
    const itemPath = `${blockPath}.images[${j}]`
    if (!isRecord(raw)) throw badRequest(`${itemPath} must be an object with src, alt, and optional caption`)
    rejectUnknownKeys(raw, ["src", "alt", "caption"], itemPath)
    const src = validateGalleryImageSrc(raw.src, itemPath)
    const alt = reqBoundedString(raw, "alt", GALLERY_ALT_MAX_CHARS, itemPath)
    const caption = optBoundedString(raw, "caption", GALLERY_CAPTION_MAX_CHARS, itemPath)
    return caption !== undefined ? { src, alt, caption } : { src, alt }
  })
  return title !== undefined ? { type: "gallery", title, images } : { type: "gallery", images }
}

function reqSlugId(obj: Record<string, unknown>, field: string, path: string): string {
  const raw = obj[field]
  if (typeof raw !== "string" || !BLOCK_ID_PATTERN.test(raw)) {
    throw badRequest(
      `${path}: ${field} must match ^[a-z0-9][a-z0-9_-]{0,${BLOCK_ID_MAX_CHARS - 1}}$ (lowercase slug, 1-${BLOCK_ID_MAX_CHARS} chars)`,
    )
  }
  return raw
}

function optBoolean(obj: Record<string, unknown>, field: string, path: string): boolean | undefined {
  const raw = obj[field]
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== "boolean") {
    throw badRequest(`${path}: ${field} must be a boolean`)
  }
  return raw
}

function registerInteractiveBlockId(id: string, seenInteractiveIds: Set<string>, path: string): void {
  if (seenInteractiveIds.has(id)) {
    throw badRequest(`${path}: duplicate poll/form block id "${id}" on the same card`)
  }
  seenInteractiveIds.add(id)
}

function validatePollBlock(b: Record<string, unknown>, path: string, seenInteractiveIds: Set<string>): PollBlock {
  const blockPath = `${path} (poll)`
  rejectUnknownKeys(b, ["type", "id", "question", "options", "allow_change"], blockPath)
  const id = reqSlugId(b, "id", blockPath)
  registerInteractiveBlockId(id, seenInteractiveIds, blockPath)
  const question = reqBoundedString(b, "question", POLL_QUESTION_MAX_CHARS, blockPath)
  const allowChange = optBoolean(b, "allow_change", blockPath)
  const rawOptions = b.options
  if (!Array.isArray(rawOptions) || rawOptions.length < POLL_MIN_OPTIONS) {
    throw badRequest(`${blockPath}: options must be an array with ${POLL_MIN_OPTIONS}-${POLL_MAX_OPTIONS} items`)
  }
  if (rawOptions.length > POLL_MAX_OPTIONS) {
    throw badRequest(`${blockPath}: options may have at most ${POLL_MAX_OPTIONS} entries (got ${rawOptions.length})`)
  }
  const seenOptionIds = new Set<string>()
  const options: PollOption[] = rawOptions.map((raw, j) => {
    const optPath = `${blockPath}.options[${j}]`
    if (!isRecord(raw)) throw badRequest(`${optPath} must be an object with id, label, and optional detail`)
    rejectUnknownKeys(raw, ["id", "label", "detail"], optPath)
    const optId = reqSlugId(raw, "id", optPath)
    if (seenOptionIds.has(optId)) {
      throw badRequest(`${optPath}: duplicate option id "${optId}" within poll "${id}"`)
    }
    seenOptionIds.add(optId)
    const label = reqBoundedString(raw, "label", POLL_OPTION_LABEL_MAX_CHARS, optPath)
    const detail = optBoundedString(raw, "detail", POLL_OPTION_DETAIL_MAX_CHARS, optPath)
    return detail !== undefined ? { id: optId, label, detail } : { id: optId, label }
  })
  const out: PollBlock = { type: "poll", id, question, options }
  if (allowChange !== undefined) out.allow_change = allowChange
  return out
}

function validateFormBlock(b: Record<string, unknown>, path: string, seenInteractiveIds: Set<string>): FormBlock {
  const blockPath = `${path} (form)`
  rejectUnknownKeys(b, ["type", "id", "title", "fields"], blockPath)
  const id = reqSlugId(b, "id", blockPath)
  registerInteractiveBlockId(id, seenInteractiveIds, blockPath)
  const title = optBoundedString(b, "title", FORM_TITLE_MAX_CHARS, blockPath)
  const rawFields = b.fields
  if (!Array.isArray(rawFields) || rawFields.length < FORM_MIN_FIELDS) {
    throw badRequest(`${blockPath}: fields must be an array with ${FORM_MIN_FIELDS}-${FORM_MAX_FIELDS} items`)
  }
  if (rawFields.length > FORM_MAX_FIELDS) {
    throw badRequest(`${blockPath}: fields may have at most ${FORM_MAX_FIELDS} entries (got ${rawFields.length})`)
  }
  const seenFieldIds = new Set<string>()
  const fields: FormField[] = rawFields.map((raw, j) => {
    const fieldPath = `${blockPath}.fields[${j}]`
    if (!isRecord(raw)) throw badRequest(`${fieldPath} must be an object with id, label, and type`)
    rejectUnknownKeys(raw, ["id", "label", "type", "required", "options", "placeholder", "maxLength"], fieldPath)
    const fieldId = reqSlugId(raw, "id", fieldPath)
    if (seenFieldIds.has(fieldId)) {
      throw badRequest(`${fieldPath}: duplicate field id "${fieldId}" within form "${id}"`)
    }
    seenFieldIds.add(fieldId)
    const label = reqBoundedString(raw, "label", FORM_FIELD_LABEL_MAX_CHARS, fieldPath)
    if (typeof raw.type !== "string" || !FORM_FIELD_TYPES.includes(raw.type as FormFieldType)) {
      throw badRequest(`${fieldPath}: type must be one of: ${FORM_FIELD_TYPES.join(", ")}`)
    }
    const type = raw.type as FormFieldType
    const required = optBoolean(raw, "required", fieldPath)
    const placeholder = optBoundedString(raw, "placeholder", FORM_PLACEHOLDER_MAX_CHARS, fieldPath)

    let options: string[] | undefined
    if (type === "select") {
      const rawOpts = raw.options
      if (!Array.isArray(rawOpts) || rawOpts.length < FORM_SELECT_MIN_OPTIONS) {
        throw badRequest(`${fieldPath}: select options must be an array with ${FORM_SELECT_MIN_OPTIONS}-${FORM_SELECT_MAX_OPTIONS} items`)
      }
      if (rawOpts.length > FORM_SELECT_MAX_OPTIONS) {
        throw badRequest(`${fieldPath}: select options may have at most ${FORM_SELECT_MAX_OPTIONS} entries (got ${rawOpts.length})`)
      }
      const seenOptValues = new Set<string>()
      options = rawOpts.map((opt, k) => {
        const optPath = `${fieldPath}.options[${k}]`
        if (typeof opt !== "string" || !opt.trim()) {
          throw badRequest(`${optPath} must be a non-empty string`)
        }
        const trimmed = opt.trim()
        if (trimmed.length > FORM_SELECT_OPTION_MAX_CHARS) {
          throw badRequest(`${optPath} must be at most ${FORM_SELECT_OPTION_MAX_CHARS} characters (got ${trimmed.length})`)
        }
        if (seenOptValues.has(trimmed)) {
          throw badRequest(`${optPath}: duplicate select option "${trimmed}"`)
        }
        seenOptValues.add(trimmed)
        return trimmed
      })
    } else if (raw.options !== undefined && raw.options !== null) {
      throw badRequest(`${fieldPath}: options is only allowed on select fields`)
    }

    let maxLength: number | undefined
    if (raw.maxLength !== undefined && raw.maxLength !== null) {
      if (type !== "text") {
        throw badRequest(`${fieldPath}: maxLength is only allowed on text fields`)
      }
      if (typeof raw.maxLength !== "number" || !Number.isInteger(raw.maxLength) || raw.maxLength < 1 || raw.maxLength > FORM_TEXT_ANSWER_MAX_CHARS) {
        throw badRequest(`${fieldPath}: maxLength must be an integer between 1 and ${FORM_TEXT_ANSWER_MAX_CHARS}`)
      }
      maxLength = raw.maxLength
    }

    const field: FormField = { id: fieldId, label, type }
    if (required !== undefined) field.required = required
    if (options !== undefined) field.options = options
    if (placeholder !== undefined) field.placeholder = placeholder
    if (maxLength !== undefined) field.maxLength = maxLength
    return field
  })
  const out: FormBlock = { type: "form", id, fields }
  if (title !== undefined) out.title = title
  return out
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

function validateAccordionBlock(b: Record<string, unknown>, path: string, seenInteractiveIds: Set<string>): AccordionBlock {
  const rawItems = b.items
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw badRequest(`${path} (accordion): items must be a non-empty array (1-${ACCORDION_MAX_ITEMS} items)`)
  }
  if (rawItems.length > ACCORDION_MAX_ITEMS) {
    throw badRequest(`${path} (accordion): items may have at most ${ACCORDION_MAX_ITEMS} entries (got ${rawItems.length})`)
  }
  const items: AccordionBlockItem[] = rawItems.map((raw, j) => {
    const itemPath = `${path} (accordion).items[${j}]`
    if (!isRecord(raw)) throw badRequest(`${itemPath} must be an object with title and body and/or blocks`)
    if (typeof raw.title !== "string" || !raw.title.trim()) {
      throw badRequest(`${itemPath}: missing or empty title`)
    }
    const title = raw.title.trim()
    if (title.length > ACCORDION_TITLE_MAX_CHARS) {
      throw badRequest(`${itemPath}: title must be at most ${ACCORDION_TITLE_MAX_CHARS} characters (got ${title.length})`)
    }
    let body: string | undefined
    if (raw.body !== undefined && raw.body !== null) {
      if (typeof raw.body !== "string") throw badRequest(`${itemPath}: body must be a string`)
      if (raw.body.length > ACCORDION_BODY_MAX_CHARS) {
        throw badRequest(`${itemPath}: body must be at most ${ACCORDION_BODY_MAX_CHARS} characters (got ${raw.body.length})`)
      }
      if (raw.body.trim().length > 0) body = raw.body
    }
    let blocks: ContentBlock[] | undefined
    if (raw.blocks !== undefined && raw.blocks !== null) {
      if (!Array.isArray(raw.blocks)) throw badRequest(`${itemPath}: blocks must be an array`)
      if (raw.blocks.length > 0) {
        blocks = validateBlocksInternal(
          raw.blocks,
          { allowAccordion: false, allowCalendar: true },
          `${itemPath}.blocks`,
          seenInteractiveIds,
        ) as ContentBlock[]
      }
    }
    if (!body && (!blocks || blocks.length === 0)) {
      throw badRequest(`${itemPath}: must include a non-empty body or at least one block`)
    }
    const item: AccordionBlockItem = { title }
    if (body !== undefined) item.body = body
    if (blocks !== undefined) item.blocks = blocks
    return item
  })
  return { type: "accordion", items }
}

function validateBlocksInternal(
  raw: unknown,
  opts: { allowAccordion: boolean; allowCalendar: boolean },
  path: string,
  seenInteractiveIds: Set<string>,
): Block[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw badRequest(`Field ${path} must be an array`)
  return raw.map((b, i) => {
    const entryPath = `${path}[${i}]`
    if (!isRecord(b) || typeof b.type !== "string") throw badRequest(`${entryPath} must be a block object with a type`)
    if (b.type === "accordion" && !opts.allowAccordion) {
      throw badRequest(`${entryPath}: nested accordion blocks are not allowed`)
    }
    if (b.type === "calendar" && !opts.allowCalendar) {
      throw badRequest(`${entryPath}: nested calendar blocks are not allowed`)
    }
    if (!(BLOCK_TYPES as readonly string[]).includes(b.type)) {
      const known = BLOCK_TYPES.filter(
        (t) => (opts.allowAccordion || t !== "accordion") && (opts.allowCalendar || t !== "calendar"),
      )
      throw badRequest(`${entryPath}: unknown block type "${b.type}". Known types: ${known.join(", ")}`)
    }
    for (const key of BLOCK_REQUIRED_KEYS[b.type as (typeof BLOCK_TYPES)[number]])
      if (!(key in b)) throw badRequest(`${entryPath} (${b.type}): missing required field "${key}"`)
    if (b.type === "accordion") return validateAccordionBlock(b, entryPath, seenInteractiveIds)
    if (b.type === "file") return validateFileBlock(b, entryPath)
    if (b.type === "divider") return validateDividerBlock(b, entryPath)
    if (b.type === "badge_row") return validateBadgeRowBlock(b, entryPath)
    if (b.type === "before_after") return validateBeforeAfterBlock(b, entryPath)
    if (b.type === "metric") return validateMetricBlock(b, entryPath)
    if (b.type === "steps") return validateStepsBlock(b, entryPath)
    if (b.type === "key_points") return validateKeyPointsBlock(b, entryPath)
    if (b.type === "calendar") return validateCalendarBlock(b, entryPath, seenInteractiveIds)
    if (b.type === "map") return validateMapBlock(b, entryPath)
    if (b.type === "countdown") return validateCountdownBlock(b, entryPath)
    if (b.type === "quote") return validateQuoteBlock(b, entryPath)
    if (b.type === "diff") return validateDiffBlock(b, entryPath)
    if (b.type === "gallery") return validateGalleryBlock(b, entryPath)
    if (b.type === "poll") return validatePollBlock(b, entryPath, seenInteractiveIds)
    if (b.type === "form") return validateFormBlock(b, entryPath, seenInteractiveIds)
    if (b.type === "callout") return { ...b, tone: normalizeCalloutTone(b.tone, i) } as unknown as Block
    return b as unknown as Block
  })
}

export function validateBlocks(raw: unknown): Block[] {
  return validateBlocksInternal(raw, { allowAccordion: true, allowCalendar: true }, "components", new Set())
}

/** Find a poll or form block by id across top-level components, accordion-nested, and calendar-nested blocks. */
export function findInteractiveBlock(components: Block[], blockId: string): PollBlock | FormBlock | null {
  for (const b of components) {
    if ((b.type === "poll" || b.type === "form") && b.id === blockId) return b
    if (b.type === "accordion" && Array.isArray(b.items)) {
      for (const item of b.items) {
        if (!Array.isArray(item.blocks)) continue
        for (const nested of item.blocks) {
          if ((nested.type === "poll" || nested.type === "form") && nested.id === blockId) return nested
          if (nested.type === "calendar" && Array.isArray(nested.days)) {
            for (const day of nested.days) {
              if (!Array.isArray(day.blocks)) continue
              for (const dayBlock of day.blocks) {
                if ((dayBlock.type === "poll" || dayBlock.type === "form") && dayBlock.id === blockId) return dayBlock
              }
            }
          }
        }
      }
    }
    if (b.type === "calendar" && Array.isArray(b.days)) {
      for (const day of b.days) {
        if (!Array.isArray(day.blocks)) continue
        for (const nested of day.blocks) {
          if ((nested.type === "poll" || nested.type === "form") && nested.id === blockId) return nested
        }
      }
    }
  }
  return null
}

/** Validate a real calendar date in YYYY-MM-DD format (rejects impossible dates like 2026-02-29). */
export function isValidIsoDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T12:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export function validatePollSubmission(block: PollBlock, body: Record<string, unknown>): PollSubmissionPayload {
  if (body.kind !== undefined && body.kind !== null && body.kind !== "poll") {
    throw badRequest(`Block "${block.id}" is a poll, not "${String(body.kind)}"`)
  }
  if ("answers" in body) {
    throw badRequest(`Block "${block.id}" is a poll; submit {optionId} instead of answers`)
  }
  rejectUnknownKeys(body, ["kind", "optionId"], `poll "${block.id}" submit`)
  const optionId = reqString(body, "optionId").trim()
  const option = block.options.find((o) => o.id === optionId)
  if (!option) {
    throw badRequest(`Unknown optionId "${optionId}" for poll "${block.id}"`)
  }
  return { optionId: option.id, optionLabel: option.label }
}

export function validateFormSubmission(block: FormBlock, body: Record<string, unknown>): FormSubmissionPayload {
  if (body.kind !== undefined && body.kind !== null && body.kind !== "form") {
    throw badRequest(`Block "${block.id}" is a form, not "${String(body.kind)}"`)
  }
  if ("optionId" in body) {
    throw badRequest(`Block "${block.id}" is a form; submit {answers} instead of optionId`)
  }
  rejectUnknownKeys(body, ["kind", "answers"], `form "${block.id}" submit`)
  const rawAnswers = body.answers
  if (!isRecord(rawAnswers)) {
    throw badRequest(`Field answers must be an object mapping field ids to values`)
  }
  const fieldIds = new Set(block.fields.map((f) => f.id))
  const unknownFields = Object.keys(rawAnswers).filter((k) => !fieldIds.has(k))
  if (unknownFields.length > 0) {
    throw badRequest(
      `form "${block.id}" answers: unknown field(s) ${unknownFields.map((k) => `"${k}"`).join(", ")}`,
    )
  }
  const normalized: Record<string, string> = {}
  for (const field of block.fields) {
    const raw = rawAnswers[field.id]
    if (raw === undefined || raw === null) {
      if (field.required) throw badRequest(`Missing required field "${field.id}"`)
      continue
    }
    if (typeof raw !== "string") {
      throw badRequest(`Field "${field.id}" must be a string`)
    }
    const val = raw.trim()
    if (!val) {
      if (field.required) throw badRequest(`Missing required field "${field.id}"`)
      continue
    }
    if (field.type === "text") {
      const limit = field.maxLength ?? FORM_TEXT_ANSWER_MAX_CHARS
      if (val.length > limit) {
        throw badRequest(`Field "${field.id}" must be at most ${limit} characters (got ${val.length})`)
      }
    } else if (field.type === "select") {
      if (!field.options?.includes(val)) {
        throw badRequest(`Field "${field.id}" must be one of: ${(field.options ?? []).join(", ")}`)
      }
    } else if (field.type === "date") {
      if (!isValidIsoDateOnly(val)) {
        throw badRequest(`Field "${field.id}" must be a real YYYY-MM-DD date`)
      }
    }
    normalized[field.id] = val
  }
  return { answers: normalized }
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

const MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i

export function validateAttachments(raw: unknown, from: string): Attachment[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw badRequest("Field attachments must be an array")
  return raw.map((a, i) => {
    if (!isRecord(a) || typeof a.name !== "string" || !a.name.trim() || typeof a.mime !== "string")
      throw badRequest(`attachments[${i}] must have name and mime strings`)
    const baseMime = a.mime.split(";")[0].trim().toLowerCase()
    if (!MIME_PATTERN.test(baseMime))
      throw badRequest(`attachments[${i}]: invalid mime "${a.mime}"`)
    return {
      id: typeof a.id === "string" && a.id ? a.id : `att-${Math.random().toString(36).slice(2, 10)}`,
      name: a.name,
      size: typeof a.size === "string" ? a.size : "",
      mime: baseMime as Attachment["mime"],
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

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:[Zz]|([+-])(\d{2}):(\d{2}))?$/

function isValidYmdDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const check = new Date(Date.UTC(year, month - 1, day))
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  )
}

/** Date fields (expires_at, deadline, calendar-event start_at/end_at,
 * and the deprecated event_at/event_end alias): real ISO date
 * (YYYY-MM-DD, that calendar day) or ISO datetime. null clears the
 * field; undefined leaves it alone on update. */
export function optDateField(body: Record<string, unknown>, field: string): string | null | undefined {
  const v = body[field]
  if (v === undefined) return undefined
  if (v === null) return null
  if (typeof v !== "string" || !v.trim()) throw badRequest(`Field ${field} must be an ISO date/datetime string or null`)
  const value = v.trim()
  const dateOnly = ISO_DATE_RE.exec(value)
  if (dateOnly) {
    const [, y, m, d] = dateOnly
    if (!isValidYmdDate(Number(y), Number(m), Number(d)))
      throw badRequest(`Field ${field} must be an ISO date/datetime string or null`)
    return value
  }
  const dt = ISO_DATETIME_RE.exec(value)
  if (!dt) throw badRequest(`Field ${field} must be an ISO date/datetime string or null`)
  const year = Number(dt[1])
  const month = Number(dt[2])
  const day = Number(dt[3])
  const hour = Number(dt[4])
  const minute = Number(dt[5])
  const second = dt[6] !== undefined ? Number(dt[6]) : 0
  const tzHour = dt[9] !== undefined ? Number(dt[9]) : 0
  const tzMin = dt[10] !== undefined ? Number(dt[10]) : 0
  if (
    !isValidYmdDate(year, month, day) ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    tzHour > 23 ||
    tzMin > 59
  ) {
    throw badRequest(`Field ${field} must be an ISO date/datetime string or null`)
  }
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime()))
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

/** Validate optional Dashboard layout hints for track cards.
 * Passing null explicitly clears stored layout hints back to content inference. */
export function validateDashboardLayout(raw: unknown): DashboardLayout | null | undefined {
  if (raw === undefined) return undefined
  if (raw === null) return null
  if (!isRecord(raw)) {
    throw badRequest("Field dashboard must be an object with section, span, widget, and/or order (or null to clear)")
  }
  rejectUnknownKeys(raw, ["section", "span", "widget", "order"], "dashboard")
  const out: DashboardLayout = {}
  if (raw.section !== undefined && raw.section !== null) {
    if (typeof raw.section !== "string") {
      throw badRequest("dashboard.section must be a non-empty string")
    }
    const section = raw.section.trim()
    if (!section) {
      throw badRequest("dashboard.section must be a non-empty string")
    }
    if (/[\x00-\x1f\x7f]/.test(section)) {
      throw badRequest("dashboard.section must be a single-line string")
    }
    if (section.length > DASHBOARD_SECTION_MAX_CHARS) {
      throw badRequest(`dashboard.section must be at most ${DASHBOARD_SECTION_MAX_CHARS} characters (got ${section.length})`)
    }
    out.section = section
  }
  if (raw.span !== undefined && raw.span !== null) {
    if (typeof raw.span !== "string" || !(DASHBOARD_SPANS as readonly string[]).includes(raw.span)) {
      throw badRequest(`dashboard.span must be one of: ${DASHBOARD_SPANS.join(", ")}`)
    }
    out.span = raw.span as DashboardSpan
  }
  if (raw.widget !== undefined && raw.widget !== null) {
    if (typeof raw.widget !== "string" || !(DASHBOARD_WIDGET_KINDS as readonly string[]).includes(raw.widget)) {
      throw badRequest(`dashboard.widget must be one of: ${DASHBOARD_WIDGET_KINDS.join(", ")}`)
    }
    out.widget = raw.widget as DashboardWidgetKind
  }
  if (raw.order !== undefined && raw.order !== null) {
    if (
      typeof raw.order !== "number" ||
      !Number.isInteger(raw.order) ||
      raw.order < DASHBOARD_ORDER_MIN ||
      raw.order > DASHBOARD_ORDER_MAX
    ) {
      throw badRequest(`dashboard.order must be an integer between ${DASHBOARD_ORDER_MIN} and ${DASHBOARD_ORDER_MAX}`)
    }
    out.order = raw.order
  }
  if (out.section === undefined && out.span === undefined && out.widget === undefined && out.order === undefined) {
    throw badRequest("Field dashboard must set at least one of: section, span, widget, order (or pass null to clear)")
  }
  return out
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
  expires_at?: string | null
  deadline?: string | null
  /** Deprecated alias: syncs one linked calendar event (see guide).
   * New code creates events via /api/calendar-events. */
  event_at?: string | null
  event_end?: string | null
  dedupe_key: string
  change_note?: string
  links: Card["links"]
  relates_to: Card["relates_to"]
  relations: CardRelationInput[]
  dashboard?: DashboardLayout | null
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
    summary: validateSummary(body),
    recommendation: optString(body, "recommendation"),
    waiting_on: optString(body, "waiting_on"),
    urgency: urgencyField(body),
    tags: stringArray(body, "tags"),
    expires_at: optDateField(body, "expires_at"),
    deadline: optDateField(body, "deadline"),
    event_at: optDateField(body, "event_at"),
    event_end: optDateField(body, "event_end"),
    dedupe_key,
    change_note: optString(body, "change_note"),
    links: linkArray(body, "links"),
    relates_to: linkArray(body, "relates_to"),
    relations: validateRelations(body.relations),
    dashboard: validateDashboardLayout(body.dashboard),
    components: validateBlocks(body.components),
    questions: validateQuestionsForSeverity(body),
    provenance,
    attachments: validateAttachments(body.attachments, source_agent ?? "owner"),
    provided: Object.keys(body).filter((k) => k !== "idempotency_key"),
  }
}

/** PATCH /api/cards/:id body: subset of push fields + change_note. */
export function validatePatch(body: Record<string, unknown>, cardId?: string): Partial<PushPayload> & { change_note?: string } {
  const patch: Partial<PushPayload> & { change_note?: string } = {}
  const maybe = <K extends keyof PushPayload>(key: K, value: PushPayload[K] | undefined) => {
    if (value !== undefined) patch[key] = value
  }
  if (body.title !== undefined) maybe("title", reqString(body, "title"))
  if (body.summary !== undefined) maybe("summary", validateSummary(body))
  if (body.intent !== undefined || body.kind !== undefined) maybe("intent", intentField(body))
  if (body.urgency !== undefined) maybe("urgency", urgencyField(body))
  if (body.tags !== undefined) maybe("tags", stringArray(body, "tags"))
  if (body.components !== undefined) maybe("components", validateBlocks(body.components))
  if (body.questions !== undefined) maybe("questions", validateQuestions(body.questions))
  if (body.links !== undefined) maybe("links", linkArray(body, "links"))
  if (body.relates_to !== undefined) maybe("relates_to", linkArray(body, "relates_to"))
  if (body.relations !== undefined) maybe("relations", validateRelations(body.relations, { selfCardId: cardId }))
  if (body.dashboard !== undefined) patch.dashboard = validateDashboardLayout(body.dashboard)
  for (const f of ["short_title", "recommendation", "waiting_on"] as const)
    if (body[f] !== undefined) maybe(f, optString(body, f))
  for (const f of ["expires_at", "deadline", "event_at", "event_end"] as const)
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

// --- Webhooks ----------------------------------------------------------------

const WEBHOOK_EVENT_RE = /^[a-z0-9][a-z0-9._-]*$/i

/** Webhook destination URLs must use https; http is allowed for exact
 * loopback hosts (localhost, 127.0.0.1, ::1) by default, or for private/LAN
 * hosts when CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1. Embedded credentials are
 * rejected for every scheme. Shares validation with assertEnrollableWakeUrl. */
export function validateWebhookUrl(
  raw: unknown,
  opts?: { allowLanHttp?: boolean },
): string {
  if (typeof raw !== "string" || !raw.trim()) throw badRequest("Webhook URL is required")
  return validateOutboundUrl(raw, {
    label: "Webhook URL",
    maxLength: WEBHOOK_URL_MAX_CHARS,
    allowLanHttp: opts?.allowLanHttp,
  })
}

export function validateWebhookEvents(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw badRequest("Field events must be a non-empty array of event names")
  }
  if (raw.length > WEBHOOK_MAX_EVENTS) {
    throw badRequest(`Field events must have at most ${WEBHOOK_MAX_EVENTS} items`)
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (typeof item !== "string" || !item.trim()) {
      throw badRequest(`events[${i}] must be a non-empty string`)
    }
    const trimmed = item.trim()
    if (trimmed.length > WEBHOOK_EVENT_MAX_CHARS) {
      throw badRequest(`events[${i}] must be at most ${WEBHOOK_EVENT_MAX_CHARS} characters`)
    }
    if (!WEBHOOK_EVENT_RE.test(trimmed)) {
      throw badRequest(`events[${i}] contains invalid characters (use letters, digits, '.', '_', or '-')`)
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed)
      out.push(trimmed)
    }
  }
  return out
}

function validateWebhookLabel(raw: unknown): string {
  if (raw === undefined || raw === null) return ""
  if (typeof raw !== "string") throw badRequest("Field label must be a string")
  const trimmed = raw.trim()
  if (trimmed.length > WEBHOOK_LABEL_MAX_CHARS) {
    throw badRequest(`Field label must be at most ${WEBHOOK_LABEL_MAX_CHARS} characters`)
  }
  return trimmed
}

export interface WebhookCreatePayload {
  label: string
  url: string
  events: string[]
  enabled: boolean
}

export interface WebhookPatchPayload {
  label?: string
  url?: string
  events?: string[]
  enabled?: boolean
}

const WEBHOOK_MUTABLE_KEYS = ["label", "url", "events", "enabled"] as const

export function validateWebhookCreate(body: Record<string, unknown>): WebhookCreatePayload {
  rejectUnknownKeys(body, WEBHOOK_MUTABLE_KEYS, "webhook")
  const label = validateWebhookLabel(body.label)
  const url = validateWebhookUrl(body.url)
  const events = validateWebhookEvents(body.events)
  let enabled = true
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") throw badRequest("Field enabled must be a boolean")
    enabled = body.enabled
  }
  return { label, url, events, enabled }
}

export function validateWebhookPatch(body: Record<string, unknown>): WebhookPatchPayload {
  rejectUnknownKeys(body, WEBHOOK_MUTABLE_KEYS, "webhook")
  const patch: WebhookPatchPayload = {}
  if (body.label !== undefined) patch.label = validateWebhookLabel(body.label)
  if (body.url !== undefined) patch.url = validateWebhookUrl(body.url)
  if (body.events !== undefined) patch.events = validateWebhookEvents(body.events)
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") throw badRequest("Field enabled must be a boolean")
    patch.enabled = body.enabled
  }
  return patch
}

// --- Search ------------------------------------------------------------------

export function validateSearchParams(
  input: URLSearchParams | Record<string, string | number | undefined | null>,
): ParsedSearchParams {
  const parsed = parseSearchParams(input)
  if (!parsed.ok) throw badRequest(parsed.error)
  return parsed.value
}
