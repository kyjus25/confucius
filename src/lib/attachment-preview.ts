import {
  ATTACHMENT_PREVIEW_MAX_BYTES,
  ATTACHMENT_TEXT_PREVIEW_MAX_BYTES,
  ATTACHMENT_TEXT_PREVIEW_MAX_LINES,
} from "./types"

export type AttachmentPreviewKind = "image" | "pdf" | "text" | "other"

const SAFE_IMAGE_MIMES = new Set<string>([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
])

const SAFE_TEXT_MIMES = new Set<string>(["text/plain", "text/csv"])

/** Normalize a MIME string safely (handles legacy/unknown/empty values without throwing). */
export function normalizeMime(mime: unknown): string {
  if (typeof mime !== "string") return ""
  return mime.split(";")[0].trim().toLowerCase()
}

/**
 * Select the inline preview branch for an attachment MIME type.
 * Strictly mirrors the server preview allowlist:
 * - image/png|jpeg|gif|webp -> "image" (SVG is deliberately "other")
 * - application/pdf -> "pdf"
 * - text/plain|text/csv -> "text" (HTML is deliberately "other")
 * - everything else (unknown/legacy/empty/binary) -> "other"
 */
export function getAttachmentPreviewKind(mime: unknown): AttachmentPreviewKind {
  const base = normalizeMime(mime)
  if (SAFE_IMAGE_MIMES.has(base)) return "image"
  if (base === "application/pdf") return "pdf"
  if (SAFE_TEXT_MIMES.has(base)) return "text"
  return "other"
}

export function attachmentPreviewUrl(id: unknown): string {
  const safeId = typeof id === "string" ? id : ""
  return `/api/attachments/${encodeURIComponent(safeId)}/preview`
}

export function attachmentDownloadUrl(id: unknown): string {
  const safeId = typeof id === "string" ? id : ""
  return `/api/attachments/${encodeURIComponent(safeId)}`
}

/** Parse formatted attachment sizes like "84 KB", "12.4 MB", "512 B" into approximate bytes. */
export function parseAttachmentSizeBytes(size: unknown): number | null {
  if (typeof size !== "string") return null
  const m = /^\s*(\d+(?:\.\d+)?)\s*(B|KB|MB|GB)\s*$/i.exec(size)
  if (!m) return null
  const value = Number(m[1])
  if (!Number.isFinite(value) || value < 0) return null
  const unit = m[2].toUpperCase()
  if (unit === "B") return Math.round(value)
  if (unit === "KB") return Math.round(value * 1024)
  if (unit === "MB") return Math.round(value * 1024 * 1024)
  if (unit === "GB") return Math.round(value * 1024 * 1024 * 1024)
  return null
}

/** True when the formatted size string clearly exceeds the 10 MB inline preview cap. */
export function isOverPreviewSizeLimit(size: unknown): boolean {
  const bytes = parseAttachmentSizeBytes(size)
  return bytes !== null && bytes > ATTACHMENT_PREVIEW_MAX_BYTES
}

export interface TextPreviewSlice {
  text: string
  shownLines: number
  totalLinesInChunk: number
  lineTruncated: boolean
  byteTruncated: boolean
  truncated: boolean
}

/**
 * Slice fetched text/csv preview content to at most maxLines and maxChars
 * so large or single-line files never overwhelm the card layout.
 */
export function sliceTextPreview(
  rawText: string,
  opts?: { maxLines?: number; maxChars?: number; byteTruncated?: boolean },
): TextPreviewSlice {
  const maxLines = opts?.maxLines ?? ATTACHMENT_TEXT_PREVIEW_MAX_LINES
  const maxChars = opts?.maxChars ?? ATTACHMENT_TEXT_PREVIEW_MAX_BYTES
  const normalized = rawText.replace(/\r\n?/g, "\n")

  let byteTruncated = Boolean(opts?.byteTruncated)
  let bounded = normalized
  if (bounded.length > maxChars) {
    bounded = bounded.slice(0, maxChars)
    byteTruncated = true
  }

  // Drop a single trailing newline so line counts match visible lines.
  const withoutTrailingNewline = bounded.endsWith("\n") ? bounded.slice(0, -1) : bounded
  const lines = withoutTrailingNewline === "" ? [] : withoutTrailingNewline.split("\n")
  const lineTruncated = lines.length > maxLines
  const visible = lineTruncated ? lines.slice(0, maxLines) : lines

  return {
    text: visible.join("\n"),
    shownLines: visible.length,
    totalLinesInChunk: lines.length,
    lineTruncated,
    byteTruncated,
    truncated: lineTruncated || byteTruncated,
  }
}

/** Concise truncation note for text previews (no em dashes). */
export function formatTextTruncationNote(slice: TextPreviewSlice): string | null {
  if (!slice.truncated) return null
  if (slice.lineTruncated && slice.byteTruncated) {
    return `Showing first ${slice.shownLines} lines (64 KB preview limit)`
  }
  if (slice.lineTruncated) {
    return `Showing first ${slice.shownLines} of ${slice.totalLinesInChunk} lines`
  }
  return "Preview truncated at 64 KB"
}

/**
 * Read at most maxBytes from a Fetch Response body stream client-side,
 * cancelling the stream as soon as the cap is reached.
 */
export async function readBoundedTextStream(
  res: Response,
  maxBytes = ATTACHMENT_TEXT_PREVIEW_MAX_BYTES,
): Promise<{ text: string; byteTruncated: boolean }> {
  const headerTruncated = res.headers.get("x-preview-truncated") === "true"
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer())
    const over = buf.byteLength > maxBytes
    const slice = over ? buf.subarray(0, maxBytes) : buf
    return {
      text: new TextDecoder("utf-8", { fatal: false }).decode(slice),
      byteTruncated: headerTruncated || over,
    }
  }

  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let exceeded = false
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      const remaining = maxBytes - total
      if (value.byteLength > remaining) {
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining))
          total += remaining
        }
        exceeded = true
        await reader.cancel().catch(() => undefined)
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }

  const combined = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }

  return {
    text: new TextDecoder("utf-8", { fatal: false }).decode(combined),
    byteTruncated: headerTruncated || exceeded,
  }
}
