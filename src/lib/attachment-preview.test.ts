import { describe, expect, test } from "bun:test"
import {
  attachmentDownloadUrl,
  attachmentPreviewUrl,
  formatTextTruncationNote,
  getAttachmentPreviewKind,
  isOverPreviewSizeLimit,
  parseAttachmentSizeBytes,
  readBoundedTextStream,
  sliceTextPreview,
} from "./attachment-preview"

describe("getAttachmentPreviewKind", () => {
  test("maps allowlisted MIME types to image, pdf, and text branches", () => {
    expect(getAttachmentPreviewKind("image/png")).toBe("image")
    expect(getAttachmentPreviewKind("IMAGE/JPEG")).toBe("image")
    expect(getAttachmentPreviewKind("image/gif")).toBe("image")
    expect(getAttachmentPreviewKind("image/webp")).toBe("image")
    expect(getAttachmentPreviewKind("application/pdf")).toBe("pdf")
    expect(getAttachmentPreviewKind("text/plain")).toBe("text")
    expect(getAttachmentPreviewKind("text/plain; charset=utf-8")).toBe("text")
    expect(getAttachmentPreviewKind("text/csv")).toBe("text")
  })

  test("routes HTML, SVG, unknown, and legacy/non-string MIME values safely to other", () => {
    expect(getAttachmentPreviewKind("text/html")).toBe("other")
    expect(getAttachmentPreviewKind("image/svg+xml")).toBe("other")
    expect(getAttachmentPreviewKind("application/octet-stream")).toBe("other")
    expect(getAttachmentPreviewKind("application/zip")).toBe("other")
    expect(getAttachmentPreviewKind("")).toBe("other")
    expect(getAttachmentPreviewKind(undefined)).toBe("other")
    expect(getAttachmentPreviewKind(null)).toBe("other")
    expect(getAttachmentPreviewKind(42)).toBe("other")
  })
})

describe("size limit helpers and URLs", () => {
  test("parses formatted size strings and detects >10 MB preview cap", () => {
    expect(parseAttachmentSizeBytes("512 B")).toBe(512)
    expect(parseAttachmentSizeBytes("84 KB")).toBe(84 * 1024)
    expect(parseAttachmentSizeBytes("10 MB")).toBe(10 * 1024 * 1024)
    expect(isOverPreviewSizeLimit("10 MB")).toBe(false)
    expect(isOverPreviewSizeLimit("10.1 MB")).toBe(true)
    expect(isOverPreviewSizeLimit("1.2 GB")).toBe(true)
    expect(isOverPreviewSizeLimit("unknown")).toBe(false)
    expect(isOverPreviewSizeLimit(undefined)).toBe(false)
  })

  test("builds encoded preview and download URLs safely", () => {
    expect(attachmentPreviewUrl("att-123")).toBe("/api/attachments/att-123/preview")
    expect(attachmentDownloadUrl("att-123")).toBe("/api/attachments/att-123")
    expect(attachmentPreviewUrl(undefined)).toBe("/api/attachments//preview")
  })
})

describe("text preview slicing and bounded stream reader", () => {
  test("caps line count and formats concise truncation notes without em dashes", () => {
    const lines = Array.from({ length: 25 }, (_, i) => `row-${i + 1}`)
    const sliced = sliceTextPreview(lines.join("\n"), { maxLines: 20 })
    expect(sliced.shownLines).toBe(20)
    expect(sliced.totalLinesInChunk).toBe(25)
    expect(sliced.lineTruncated).toBe(true)
    expect(sliced.byteTruncated).toBe(false)
    expect(sliced.truncated).toBe(true)

    const note = formatTextTruncationNote(sliced)
    expect(note).toBe("Showing first 20 of 25 lines")
    expect(note).not.toContain("—")

    const byteOnly = sliceTextPreview("line 1\nline 2", { maxLines: 20, byteTruncated: true })
    expect(formatTextTruncationNote(byteOnly)).toBe("Preview truncated at 64 KB")

    const both = sliceTextPreview(lines.join("\n"), { maxLines: 20, byteTruncated: true })
    expect(formatTextTruncationNote(both)).toBe("Showing first 20 lines (64 KB preview limit)")
  })

  test("readBoundedTextStream stops reading past maxBytes and respects X-Preview-Truncated header", async () => {
    const encoder = new TextEncoder()
    let pulls = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++
        if (pulls > 10) {
          controller.close()
          return
        }
        controller.enqueue(encoder.encode("abcdefghij")) // 10 bytes per chunk
      },
    })
    const res = new Response(stream, {
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    })

    const out = await readBoundedTextStream(res, 25)
    expect(out.text).toBe("abcdefghijabcdefghijabcde")
    expect(out.byteTruncated).toBe(true)
    expect(pulls).toBeLessThan(10)

    const smallRes = new Response("hello", {
      headers: { "Content-Type": "text/plain", "X-Preview-Truncated": "true" },
    })
    const smallOut = await readBoundedTextStream(smallRes, 1024)
    expect(smallOut).toEqual({ text: "hello", byteTruncated: true })
  })
})
