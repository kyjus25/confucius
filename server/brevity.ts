// Advisory brevity checks for cards on POST/PATCH responses.
// Pure, non-throwing, non-blocking: never rejects a card and never persists
// warnings. Inspects top-level fields, top-level components[], and accordion
// item bodies (the one nested-content check; nested item.blocks remain exempt).

import type { Block } from "../src/lib/types"

export const BREVITY_MAX_WARNINGS = 10
export const TITLE_WARN_CHARS = 80
export const SUMMARY_WARN_CHARS = 240
export const SUMMARY_MAX_SENTENCES = 2
export const CALLOUT_TITLE_WARN_CHARS = 60
export const CALLOUT_BODY_WARN_CHARS = 140
export const TEXT_BODY_SHORT_CHARS = 280
export const TEXT_BODY_MAX_CHARS = 600
export const ACCORDION_BODY_WARN_CHARS = 2000
export const RECOMMENDATION_WARN_CHARS = 200
export const WAITING_ON_WARN_CHARS = 80
export const CHANGE_NOTE_WARN_CHARS = 120
export const PROSE_BLOCKS_WARN_AT = 3

const STRUCTURED_OR_ACCORDION_TYPES = new Set<string>([
  "accordion",
  "key_points",
  "stat_row",
  "badge_row",
  "metric",
])

const PROSE_BLOCK_TYPES = new Set<string>(["text", "callout", "quote"])

// 7-40 hex chars as a standalone word (e.g. a commit sha or hex id), excluding
// issue-style tokens prefixed with '#'.
const HASH_TOKEN_RE = /(?<![a-zA-Z0-9_#])[0-9a-f]{7,40}(?![a-zA-Z0-9_])/i

// ISO calendar date (YYYY-MM-DD), including date prefixes on ISO timestamps.
const ISO_DATE_RE = /(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/

// Common abbreviations whose trailing dot does not end a sentence.
const ABBREV_RE = /\b(?:e\.g|i\.e|vs|etc|mr|mrs|ms|dr|prof|sr|jr|st|no|fig|approx)\./gi

export interface BrevityCardInput {
  title?: string | null
  summary?: string | null
  recommendation?: string | null
  waiting_on?: string | null
  change_note?: string | null
  components?: readonly Block[] | null
}

/** Counts sentences while ignoring URLs, decimals, version numbers, filenames,
 * and common abbreviations. */
export function countSentences(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  const cleaned = trimmed
    .replace(/https?:\/\/\S+/gi, "URL")
    .replace(ABBREV_RE, "ABBR")
  const parts = cleaned
    .split(/[.!?]+["')\]]*(?:\s+|$)/)
    .map((s) => s.trim())
    .filter(Boolean)
  return parts.length
}

function trimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

export function brevityWarnings(card: BrevityCardInput | null | undefined): string[] {
  if (!card || typeof card !== "object") return []

  const warnings: string[] = []
  const push = (msg: string) => {
    if (warnings.length < BREVITY_MAX_WARNINGS) warnings.push(msg)
  }

  // Title checks
  const title = trimmedString(card.title)
  if (title.length > TITLE_WARN_CHARS) {
    push(
      `title is ${title.length} chars (aim <=60, guidance <=${TITLE_WARN_CHARS}); keep it short and move details to components.`,
    )
  }
  if (title && HASH_TOKEN_RE.test(title)) {
    push(
      `title contains a hash-like token; move commit hashes and run IDs to accordion, key_value, or links.`,
    )
  }
  if (title && ISO_DATE_RE.test(title)) {
    push(
      `title contains an ISO date; omit dates unless the date is the point, and use deadline or calendar events.`,
    )
  }

  // Summary checks
  const summary = trimmedString(card.summary)
  if (summary.length > SUMMARY_WARN_CHARS) {
    push(
      `summary is ${summary.length} chars (aim <=200, hard cap 280); keep current state only and move detail to accordion items.`,
    )
  }
  const sentences = countSentences(summary)
  if (sentences > SUMMARY_MAX_SENTENCES) {
    push(
      `summary has ${sentences} sentences (aim 1-2); keep current state only and move detail to accordion items.`,
    )
  }

  // Scalar field guidance
  const recommendation = trimmedString(card.recommendation)
  if (recommendation.length > RECOMMENDATION_WARN_CHARS) {
    push(
      `recommendation is ${recommendation.length} chars (aim <=${RECOMMENDATION_WARN_CHARS}); state the recommendation and brief reason only.`,
    )
  }

  const waitingOn = trimmedString(card.waiting_on)
  if (waitingOn.length > WAITING_ON_WARN_CHARS) {
    push(
      `waiting_on is ${waitingOn.length} chars (aim <=${WAITING_ON_WARN_CHARS}); name who or what is blocking in one short phrase.`,
    )
  }

  const changeNote = trimmedString(card.change_note)
  if (changeNote.length > CHANGE_NOTE_WARN_CHARS) {
    push(
      `change_note is ${changeNote.length} chars (aim <=${CHANGE_NOTE_WARN_CHARS}); keep it to a one-line summary of what changed.`,
    )
  }

  // Top-level component checks, plus accordion item body length check
  // (nested item.blocks remain exempt).
  const components = Array.isArray(card.components) ? card.components : []
  const hasStructuredOrAccordion = components.some(
    (b) => b && typeof b === "object" && STRUCTURED_OR_ACCORDION_TYPES.has(b.type),
  )

  let proseCount = 0

  for (let i = 0; i < components.length; i++) {
    const block = components[i]
    if (!block || typeof block !== "object" || typeof block.type !== "string") continue

    if (PROSE_BLOCK_TYPES.has(block.type)) proseCount++

    if (block.type === "callout") {
      const calloutTitle = trimmedString(block.title)
      const calloutBody = trimmedString(block.body)
      if (calloutTitle.length > CALLOUT_TITLE_WARN_CHARS) {
        push(
          `components[${i}] (callout) title is ${calloutTitle.length} chars (aim <=${CALLOUT_TITLE_WARN_CHARS}); callout is one line, move detail to key_points or accordion.`,
        )
      }
      if (calloutBody.length > CALLOUT_BODY_WARN_CHARS) {
        push(
          `components[${i}] (callout) body is ${calloutBody.length} chars (aim <=${CALLOUT_BODY_WARN_CHARS}); callout is one line, move detail to key_points or accordion.`,
        )
      }
    } else if (block.type === "text") {
      const bodyLen = trimmedString(block.body).length
      if (bodyLen > TEXT_BODY_MAX_CHARS) {
        push(
          `components[${i}] (text) body is ${bodyLen} chars (over ${TEXT_BODY_MAX_CHARS}); move detail to accordion items and use structured components.`,
        )
      } else if (bodyLen > TEXT_BODY_SHORT_CHARS && !hasStructuredOrAccordion) {
        push(
          `components[${i}] (text) body is ${bodyLen} chars (aim <=${TEXT_BODY_SHORT_CHARS}); move detail to accordion items or use structured components (stat_row, badge_row, metric, key_points).`,
        )
      }
    } else if (block.type === "accordion" && Array.isArray(block.items)) {
      for (let j = 0; j < block.items.length; j++) {
        const item = block.items[j]
        if (!item || typeof item !== "object") continue
        const bodyLen = trimmedString(item.body).length
        if (bodyLen > ACCORDION_BODY_WARN_CHARS) {
          const label = trimmedString(item.title)
          const ref = label ? `components[${i}].items[${j}] ("${label}")` : `components[${i}].items[${j}]`
          push(
            `${ref} accordion body is ${bodyLen} chars (aim <=${ACCORDION_BODY_WARN_CHARS}); trim to brief bullets and link out (link_list) to full logs or docs.`,
          )
        }
      }
    }
  }

  if (proseCount >= PROSE_BLOCKS_WARN_AT) {
    push(
      `card has ${proseCount} top-level prose blocks (text/callout/quote); consolidate into key_points or accordion items.`,
    )
  }

  return warnings
}
