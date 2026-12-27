// Safe attachment preview & download helpers.
// Preview enforces:
//   - Auth & scoping identical to download (owner sees all; agent only own)
//   - 10 MB inline preview cap (413 Payload Too Large; full download still works)
//   - Content-Type allowlist + magic-byte verification for PNG/JPEG/GIF/WebP/PDF
//   - Unlisted or spoofed files served as application/octet-stream
//   - 64 KB server-side byte cap for text/plain and text/csv with truncation headers
//   - Strict headers: inline disposition, nosniff, CSP default-src 'none'; sandbox

import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs"
import type { Principal } from "./db"
import { notFound, payloadTooLarge } from "./errors"
import { getAttachment, getCard, type StoredAttachment } from "./store"
import {
  ATTACHMENT_PREVIEW_MAX_BYTES,
  ATTACHMENT_TEXT_PREVIEW_MAX_BYTES,
  PREVIEW_SAFE_MIMES,
  type PreviewSafeMime,
} from "../src/lib/types"

export const PREVIEW_CSP = "default-src 'none'; sandbox"

type SniffedBinaryMime = "image/png" | "image/jpeg" | "image/gif" | "image/webp" | "application/pdf"

const BINARY_PREVIEW_MIMES = new Set<string>([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/pdf",
])

const TEXT_PREVIEW_MIMES = new Set<string>(["text/plain", "text/csv"])

/** Normalize a MIME type by stripping parameters (e.g. "; charset=utf-8") and lowercasing. */
export function normalizeMimeType(mime: string | undefined | null): string {
  if (typeof mime !== "string") return ""
  return mime.split(";")[0].trim().toLowerCase()
}

/** Sniff magic bytes for supported binary preview formats (PNG, JPEG, GIF, WebP, PDF). */
export function sniffBinaryMime(bytes: Uint8Array): SniffedBinaryMime | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png"
  }

  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg"
  }

  // GIF: "GIF87a" or "GIF89a"
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return "image/gif"
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp"
  }

  // PDF: "%PDF-"
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return "application/pdf"
  }

  return null
}

/**
 * Determine the safe Content-Type to serve from GET /api/attachments/{id}/preview.
 * - Claimed MIME must be on PREVIEW_SAFE_MIMES (never promotes text/html, image/svg+xml, etc.).
 * - Binary preview types (png/jpeg/gif/webp/pdf) MUST match sniffed magic bytes.
 * - Text preview types (text/plain, text/csv) reject NUL bytes in the inspected prefix.
 * - Everything else falls back to application/octet-stream.
 */
export function resolvePreviewContentType(
  claimedMime: string | undefined | null,
  headBytes: Uint8Array,
): { contentType: string; isText: boolean } {
  const claimed = normalizeMimeType(claimedMime)
  if (!(PREVIEW_SAFE_MIMES as readonly string[]).includes(claimed)) {
    return { contentType: "application/octet-stream", isText: false }
  }

  if (BINARY_PREVIEW_MIMES.has(claimed)) {
    const sniffed = sniffBinaryMime(headBytes)
    if (!sniffed) {
      return { contentType: "application/octet-stream", isText: false }
    }
    if (claimed === "application/pdf") {
      return sniffed === "application/pdf"
        ? { contentType: "application/pdf", isText: false }
        : { contentType: "application/octet-stream", isText: false }
    }
    // Claimed an allowlisted raster image type; require sniffed raster image match.
    return sniffed.startsWith("image/")
      ? { contentType: sniffed, isText: false }
      : { contentType: "application/octet-stream", isText: false }
  }

  if (TEXT_PREVIEW_MIMES.has(claimed)) {
    // Reject obvious binary payloads masquerading as text.
    const checkLen = Math.min(headBytes.length, 512)
    for (let i = 0; i < checkLen; i++) {
      if (headBytes[i] === 0x00) {
        return { contentType: "application/octet-stream", isText: false }
      }
    }
    return { contentType: `${claimed as PreviewSafeMime}; charset=utf-8`, isText: true }
  }

  return { contentType: "application/octet-stream", isText: false }
}

/** Sanitize filename for ASCII Content-Disposition header (prevent header injection and non-Latin1 throws). */
export function sanitizeContentDispositionFilename(name: string): string {
  const cleaned = (typeof name === "string" ? name : "")
    .replace(/[^\x20-\x7e]|["\\;]/g, "_")
    .trim()
    .slice(0, 180)
  return cleaned || "attachment"
}

/** Trim an incomplete trailing multi-byte UTF-8 sequence when truncating raw bytes. */
export function trimIncompleteUtf8Tail<T extends Uint8Array>(buf: T): T {
  if (buf.length === 0) return buf
  // Walk back up to 3 continuation bytes (10xxxxxx) to find the leading byte.
  let i = buf.length - 1
  let cont = 0
  while (i >= 0 && cont < 3 && (buf[i] & 0xc0) === 0x80) {
    i--
    cont++
  }
  if (i < 0) return buf
  const lead = buf[i]
  let expectedLen = 1
  if ((lead & 0x80) === 0x00) expectedLen = 1
  else if ((lead & 0xe0) === 0xc0) expectedLen = 2
  else if ((lead & 0xf0) === 0xe0) expectedLen = 3
  else if ((lead & 0xf8) === 0xf0) expectedLen = 4
  else return buf.subarray(0, i) as T // stray continuation byte

  const actualLen = buf.length - i
  return (actualLen < expectedLen ? buf.subarray(0, i) : buf) as T
}

/** Read at most maxBytes from the start of a file without loading the entire file into memory. */
function readPrefixBytes(filePath: string, maxBytes: number): Uint8Array<ArrayBuffer> {
  if (maxBytes <= 0) return new Uint8Array(new ArrayBuffer(0))
  const fd = openSync(filePath, "r")
  try {
    const buf = new Uint8Array(new ArrayBuffer(maxBytes))
    let offset = 0
    while (offset < maxBytes) {
      const n = readSync(fd, buf, offset, maxBytes - offset, offset)
      if (n <= 0) break
      offset += n
    }
    return buf.subarray(0, offset)
  } finally {
    closeSync(fd)
  }
}

/** Load an attachment from SQLite and verify on-disk presence and principal auth/scoping. */
export function loadAuthorizedAttachment(p: Principal, id: string): StoredAttachment & { storage_path: string } {
  const att = getAttachment(id)
  if (!att || !att.storage_path || !existsSync(att.storage_path)) {
    throw notFound("Attachment not found")
  }
  const card = att.card_id ? getCard(att.card_id) : null
  if (p.role === "agent" && card?.source_agent !== p.agentId && att.from !== p.agentId) {
    throw notFound("Attachment not found")
  }
  return att as StoredAttachment & { storage_path: string }
}

/** Build the download response for GET /api/attachments/{id}. */
export function buildDownloadResponse(att: StoredAttachment & { storage_path: string }): Response {
  const safeName = sanitizeContentDispositionFilename(att.name)
  const mime = normalizeMimeType(att.mime) || "application/octet-stream"
  return new Response(readFileSync(att.storage_path), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
    },
  })
}

/** Build the safe inline preview response for GET /api/attachments/{id}/preview. */
export function buildPreviewResponse(att: StoredAttachment & { storage_path: string }): Response {
  const totalBytes = statSync(att.storage_path).size
  if (totalBytes > ATTACHMENT_PREVIEW_MAX_BYTES) {
    throw payloadTooLarge("Attachment exceeds the 10 MB inline preview limit; download the file instead")
  }

  const head = readPrefixBytes(att.storage_path, Math.min(totalBytes, 512))
  const { contentType, isText } = resolvePreviewContentType(att.mime, head)
  const safeName = sanitizeContentDispositionFilename(att.name)

  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Content-Disposition": `inline; filename="${safeName}"`,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": PREVIEW_CSP,
    "Cache-Control": "private, max-age=60",
  }

  if (isText) {
    const truncated = totalBytes > ATTACHMENT_TEXT_PREVIEW_MAX_BYTES
    const rawSlice = truncated
      ? trimIncompleteUtf8Tail(readPrefixBytes(att.storage_path, ATTACHMENT_TEXT_PREVIEW_MAX_BYTES))
      : readFileSync(att.storage_path)
    headers["X-Preview-Truncated"] = truncated ? "true" : "false"
    headers["X-Preview-Total-Bytes"] = String(totalBytes)
    headers["X-Preview-Limit-Bytes"] = String(ATTACHMENT_TEXT_PREVIEW_MAX_BYTES)
    return new Response(rawSlice, { headers })
  }

  return new Response(readFileSync(att.storage_path), { headers })
}
