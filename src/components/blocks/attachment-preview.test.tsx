import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "bun:test"
import type { Attachment } from "@/lib/types"
import { AccordionBlock, BlockView } from "./blocks"
import { AttachmentDetailRow, AttachmentPreview } from "./attachment-preview"

describe("AttachmentPreview renderer branches", () => {
  test("renders lazy image preview with enlarge button, Open, and Download actions", () => {
    const att: Attachment = {
      id: "att-img-1",
      name: "checkout-390.png",
      size: "48 KB",
      mime: "image/png",
      from: "wren",
    }
    const html = renderToStaticMarkup(<AttachmentPreview attachment={att} />)
    expect(html).toContain("<img")
    expect(html).toContain('loading="lazy"')
    expect(html).toContain('src="/api/attachments/att-img-1/preview"')
    expect(html).toContain('aria-label="Enlarge checkout-390.png"')
    expect(html).toContain('href="/api/attachments/att-img-1/preview"')
    expect(html).toContain('href="/api/attachments/att-img-1"')
    expect(html).toContain("Open")
    expect(html).toContain("Download")
  })

  test("renders sandboxed iframe preview for application/pdf", () => {
    const att: Attachment = {
      id: "att-pdf-1",
      name: "northwind-invoice.pdf",
      size: "84 KB",
      mime: "application/pdf",
      from: "sage",
    }
    const html = renderToStaticMarkup(<AttachmentPreview attachment={att} />)
    expect(html).toContain("<iframe")
    expect(html).toContain('src="/api/attachments/att-pdf-1/preview"')
    expect(html).toContain('sandbox=""')
    expect(html).toContain('href="/api/attachments/att-pdf-1/preview"')
    expect(html).toContain('href="/api/attachments/att-pdf-1"')
  })

  test("renders mono pre excerpt and truncation note for text/csv previews", () => {
    const att: Attachment = {
      id: "att-csv-1",
      name: "northwind-week-50.csv",
      size: "3 KB",
      mime: "text/csv",
      from: "atlas",
    }
    const manyRows = Array.from({ length: 24 }, (_, i) => `NW-${1880 + i},done`).join("\n")
    const html = renderToStaticMarkup(
      <AttachmentPreview attachment={att} override={{ inlineText: manyRows }} />,
    )
    expect(html).toContain("<pre")
    expect(html).toContain("NW-1880,done")
    expect(html).not.toContain("NW-1903,done")
    expect(html).toContain("Showing first 20 of 24 lines")
    expect(html).not.toContain("—")
  })

  test("keeps icon + download row for HTML, SVG, and unknown/legacy MIME types without crashing", () => {
    for (const mime of ["text/html", "image/svg+xml", "application/zip", undefined as unknown as string]) {
      const att = {
        id: "att-other",
        name: "bundle.bin",
        size: "24 KB",
        mime,
        from: "orin",
      } as Attachment
      const html = renderToStaticMarkup(<AttachmentPreview attachment={att} />)
      expect(html).not.toContain("<img")
      expect(html).not.toContain("<iframe")
      expect(html).not.toContain("/preview")
      expect(html).toContain('href="/api/attachments/att-other"')
      expect(html).toContain("Download")
    }
  })

  test("falls back to download row when attachment exceeds 10 MB preview limit", () => {
    const att: Attachment = {
      id: "att-big",
      name: "recording.png",
      size: "14.2 MB",
      mime: "image/png",
      from: "sage",
    }
    const html = renderToStaticMarkup(<AttachmentPreview attachment={att} />)
    expect(html).not.toContain("<img")
    expect(html).not.toContain("/preview")
    expect(html).toContain("Over 10 MB preview limit")
    expect(html).toContain('href="/api/attachments/att-big"')
  })

  test("FileBlock renders safely in BlockView, inside AccordionBlock, and AttachmentDetailRow", () => {
    const att: Attachment = {
      id: "att-acc-1",
      name: "diff-capture.webp",
      size: "62 KB",
      mime: "image/webp",
      from: "wren",
    }
    const fileHtml = renderToStaticMarkup(
      <BlockView block={{ type: "file", attachment_id: "att-acc-1" }} context={{ attachments: [att] }} />,
    )
    expect(fileHtml).toContain('src="/api/attachments/att-acc-1/preview"')

    const missingHtml = renderToStaticMarkup(
      <BlockView block={{ type: "file", attachment_id: "att-missing" }} context={{ attachments: [] }} />,
    )
    expect(missingHtml).toContain("att-missing")
    expect(missingHtml).toContain("not found")

    const accordionHtml = renderToStaticMarkup(
      <AccordionBlock
        items={[{ title: "Evidence", blocks: [{ type: "file", attachment_id: "att-acc-1" }] }]}
        context={{ attachments: [att] }}
      />,
    )
    expect(accordionHtml).toContain("Evidence")

    const detailRowHtml = renderToStaticMarkup(<AttachmentDetailRow attachment={att} />)
    expect(detailRowHtml).toContain("<img")
    expect(detailRowHtml).toContain('src="/api/attachments/att-acc-1/preview"')
    expect(detailRowHtml).toContain('href="/api/attachments/att-acc-1"')
  })
})
