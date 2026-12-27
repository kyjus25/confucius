import {
  ACCORDION_TITLE_MAX_CHARS,
  SUMMARY_MAX_CHARS,
  type AccordionBlockItem,
  type Block,
  type BlockType,
  type ContentBlock,
} from "./types"

/** Target display length when deriving a short summary from a legacy long summary. */
export const DISPLAY_SUMMARY_MAX_CHARS = 200

/** Text blocks longer than this automatically collapse into an accordion in detail view. */
export const LONG_TEXT_BLOCK_THRESHOLD = 600

/** Compact visual blocks allowed on the DashboardCard face; heavy blocks live in detail/drawer. */
export const DASHBOARD_FACE_BLOCK_TYPES: ReadonlySet<BlockType> = new Set<BlockType>([
  "stat_row",
  "metric",
  "badge_row",
  "callout",
  "progress",
  "chart",
  "checklist",
  "timeline",
  "agenda",
  "calendar",
  "map",
  "countdown",
])

export interface DerivedDisplaySummary {
  short: string
  overflow?: string
  truncated: boolean
}

export interface PreparedCardDetail {
  shortSummary: string
  summaryTruncated: boolean
  primaryBlocks: ContentBlock[]
  accordionItems: AccordionBlockItem[]
}

export interface DashboardFaceView {
  shortSummary: string
  faceBlocks: ContentBlock[]
  hiddenDetailCount: number
}

const ABBREVIATIONS = new Set(["e.g.", "i.e.", "vs.", "etc.", "dr.", "mr.", "mrs.", "ms.", "st.", "no."])

/** Strip block-level markdown markers and collapse newlines for single/two-line card faces. */
export function toInlineSummaryText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim().replace(/^(?:#{1,4}\s+|>\s+|[-*]\s+|\d+\.\s+)/, ""))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
}

function findSentenceBreak(text: string, minLen: number, maxLen: number): number {
  const limit = Math.min(text.length, maxLen)
  for (let i = minLen; i < limit; i++) {
    const ch = text[i]
    if (ch !== "." && ch !== "!" && ch !== "?") continue
    const next = text[i + 1]
    if (next !== undefined && !/\s/.test(next)) continue

    if (ch === ".") {
      // Avoid splitting decimals like "6.8" or version numbers like "v1.2"
      if (i > 0 && /\d/.test(text[i - 1]) && i + 1 < text.length && /\d/.test(text[i + 1])) continue
      const wordMatch = text.slice(0, i + 1).match(/([A-Za-z.]+)$/)
      if (wordMatch && ABBREVIATIONS.has(wordMatch[1].toLowerCase())) continue
    }
    return i + 1
  }
  return -1
}

function truncateAtWordBoundary(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text
  const slice = text.slice(0, maxLen)
  const lastSpace = slice.lastIndexOf(" ")
  const cut = (lastSpace >= 40 ? slice.slice(0, lastSpace) : slice).replace(/[\s,;:\-]+$/, "")
  return `${cut}...`
}

/** Derive a concise display summary for cards.
 * Compliant summaries (<= 280 chars) stay intact. Legacy stored summaries (> 280 chars)
 * derive a short display lead (first paragraph/sentence or <= 200 chars at a word boundary)
 * and return the remainder for automatic display in a collapsed "Details" accordion. */
export function deriveDisplaySummary(summary: string): DerivedDisplaySummary {
  const trimmed = summary.trim()
  if (!trimmed) return { short: "", truncated: false }
  if (trimmed.length <= SUMMARY_MAX_CHARS) {
    return { short: trimmed, truncated: false }
  }

  // Prefer a clean first paragraph if it fits within the display budget.
  const paraIdx = trimmed.indexOf("\n\n")
  if (paraIdx >= 25 && paraIdx <= DISPLAY_SUMMARY_MAX_CHARS) {
    const short = trimmed.slice(0, paraIdx).trim()
    const overflow = trimmed.slice(paraIdx).trim()
    return { short, overflow: overflow || undefined, truncated: true }
  }

  // Otherwise prefer the first sentence boundary within the display budget.
  const sentenceEnd = findSentenceBreak(trimmed, 30, DISPLAY_SUMMARY_MAX_CHARS)
  if (sentenceEnd > 0) {
    const short = trimmed.slice(0, sentenceEnd).trim()
    const overflow = trimmed.slice(sentenceEnd).trim()
    return { short, overflow: overflow || undefined, truncated: true }
  }

  // Fallback: word-boundary truncation; keep full original text in overflow so Details reads cleanly.
  const inlineLead = toInlineSummaryText(trimmed)
  const short = truncateAtWordBoundary(inlineLead, DISPLAY_SUMMARY_MAX_CHARS)
  return { short, overflow: trimmed, truncated: true }
}

function normalizeForMatch(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase()
}

/** Check whether an explicit accordion block already covers the overflow text. */
export function isOverflowCoveredByAccordions(overflow: string, components: Block[]): boolean {
  const normOverflow = normalizeForMatch(overflow)
  if (!normOverflow) return true
  const probe = normOverflow.slice(0, Math.min(80, normOverflow.length))
  for (const block of components) {
    if (block.type !== "accordion") continue
    for (const item of block.items) {
      if (item.body && normalizeForMatch(item.body).includes(probe)) return true
      if (item.blocks) {
        for (const nested of item.blocks) {
          if (nested.type === "text" && normalizeForMatch(nested.body).includes(probe)) return true
        }
      }
    }
  }
  return false
}

function extractLeadingHeading(body: string): { title?: string; body: string } {
  const match = body.trimStart().match(/^#{1,3}\s+([^\n]+)\n+([\s\S]+)$/)
  if (!match) return { body }
  const cleanTitle = match[1]
    .replace(/[*`]/g, "")
    .replace(/\s+#+$/, "")
    .trim()
    .slice(0, ACCORDION_TITLE_MAX_CHARS)
  if (!cleanTitle) return { body }
  return { title: cleanTitle, body: match[2].trim() }
}

/** Partition a card's summary and components for Detail/Drawer/Expanded views:
 * - Short summary at the top
 * - Key blocks in primaryBlocks
 * - Collapsed accordionItems: automatic "Details" from legacy long summaries (when uncovered),
 *   auto-collapsed long text blocks (> 600 chars), and explicit accordion blocks. */
export function prepareCardDetail(summary: string, components: Block[]): PreparedCardDetail {
  const derived = deriveDisplaySummary(summary)
  const primaryBlocks: ContentBlock[] = []
  const syntheticItems: AccordionBlockItem[] = []
  const explicitItems: AccordionBlockItem[] = []
  let detailsUntitledCount = 0

  const nextDetailsTitle = (): string => {
    detailsUntitledCount += 1
    if (detailsUntitledCount === 1) return "Details"
    if (detailsUntitledCount === 2) return "More details"
    return `Details ${detailsUntitledCount}`
  }

  if (derived.overflow && !isOverflowCoveredByAccordions(derived.overflow, components)) {
    syntheticItems.push({ title: nextDetailsTitle(), body: derived.overflow })
  }

  for (const block of components) {
    if (block.type === "accordion") {
      explicitItems.push(...block.items)
      continue
    }
    if (block.type === "text" && block.body.trim().length > LONG_TEXT_BLOCK_THRESHOLD) {
      const extracted = extractLeadingHeading(block.body)
      syntheticItems.push({
        title: extracted.title ?? nextDetailsTitle(),
        body: extracted.body,
      })
      continue
    }
    primaryBlocks.push(block)
  }

  return {
    shortSummary: derived.short,
    summaryTruncated: derived.truncated,
    primaryBlocks,
    accordionItems: [...syntheticItems, ...explicitItems],
  }
}

/** Partition a card for the compact DashboardCard face:
 * - Short inline summary (max 2 lines in UI)
 * - Only glanceable blocks (stat_row, metric, badge_row, callout, progress, chart, checklist, agenda, calendar, map, countdown)
 * - Count of detail-only sections (accordion items, heavy blocks, legacy summary overflow). */
export function partitionDashboardFace(summary: string, components: Block[]): DashboardFaceView {
  const derived = deriveDisplaySummary(summary)
  const faceBlocks: ContentBlock[] = []
  let hiddenDetailCount = 0

  if (derived.overflow && !isOverflowCoveredByAccordions(derived.overflow, components)) {
    hiddenDetailCount += 1
  }

  for (const block of components) {
    if (block.type === "accordion") {
      hiddenDetailCount += block.items.length
    } else if (DASHBOARD_FACE_BLOCK_TYPES.has(block.type)) {
      faceBlocks.push(block)
    } else {
      hiddenDetailCount += 1
    }
  }

  return {
    shortSummary: toInlineSummaryText(derived.short),
    faceBlocks,
    hiddenDetailCount,
  }
}
