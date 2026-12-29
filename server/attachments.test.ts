import { afterAll, beforeEach, describe, expect, setSystemTime, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  ATTACHMENT_MAX_UPLOAD_BYTES,
  ATTACHMENT_PREVIEW_MAX_BYTES,
  ATTACHMENT_TEXT_PREVIEW_MAX_BYTES,
} from "../src/lib/types"
import {
  PREVIEW_CSP,
  resolvePreviewContentType,
  sanitizeContentDispositionFilename,
  sniffBinaryMime,
  trimIncompleteUtf8Tail,
} from "./attachments"

const tempDir = mkdtempSync(join(tmpdir(), "confucius-attachments-"))
const prevDbPath = process.env.CONFUCIUS_DB_PATH
const prevDataDir = process.env.DATA_DIR

// Isolate SQLite DB and attachment directory for this test suite.
const g = globalThis as typeof globalThis & {
  __confuciusDb?: { close?: () => void }
  __confuciusMigrated?: boolean
  __confuciusMigratedVersion?: number
}
g.__confuciusDb?.close?.()
delete g.__confuciusDb
delete g.__confuciusMigrated
delete g.__confuciusMigratedVersion

process.env.CONFUCIUS_DB_PATH = join(tempDir, "test.db")
process.env.DATA_DIR = tempDir

const db = await import("./db")
const service = await import("./service")
const { validatePush } = await import("./validate")
const previewHandler = (await import("./routes/api/attachments/[id]/preview.get")).default
const downloadHandler = (await import("./routes/api/attachments/[id]/index.get")).default

// Minimal valid magic-byte headers for binary formats.
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const GIF_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00])
const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])
const PDF_BYTES = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n")
const HTML_BYTES = new TextEncoder().encode("<!doctype html><html><body><script>alert(1)</script></body></html>")
const SVG_BYTES = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>')

function makeEvent(url: string, id: string, token?: string) {
  const headers: Record<string, string> = {}
  if (token) headers.authorization = `Bearer ${token}`
  return {
    req: new Request(url, { method: "GET", headers }),
    context: { params: { id } },
  } as any
}

const callPreview = (id: string, token?: string) =>
  previewHandler(makeEvent(`http://localhost/api/attachments/${id}/preview`, id, token)) as Promise<Response>

const callDownload = (id: string, token?: string) =>
  downloadHandler(makeEvent(`http://localhost/api/attachments/${id}`, id, token)) as Promise<Response>

beforeEach(() => {
  db.wipeEverything()
})

afterAll(() => {
  g.__confuciusDb?.close?.()
  delete g.__confuciusDb
  delete g.__confuciusMigrated
  delete g.__confuciusMigratedVersion
  if (prevDbPath === undefined) delete process.env.CONFUCIUS_DB_PATH
  else process.env.CONFUCIUS_DB_PATH = prevDbPath
  if (prevDataDir === undefined) delete process.env.DATA_DIR
  else process.env.DATA_DIR = prevDataDir
  rmSync(tempDir, { recursive: true, force: true })
})

describe("attachment MIME sniffing and sanitization helpers", () => {
  test("sniffs magic bytes for PNG, JPEG, GIF, WebP, and PDF", () => {
    expect(sniffBinaryMime(PNG_BYTES)).toBe("image/png")
    expect(sniffBinaryMime(JPEG_BYTES)).toBe("image/jpeg")
    expect(sniffBinaryMime(GIF_BYTES)).toBe("image/gif")
    expect(sniffBinaryMime(WEBP_BYTES)).toBe("image/webp")
    expect(sniffBinaryMime(PDF_BYTES)).toBe("application/pdf")
    expect(sniffBinaryMime(HTML_BYTES)).toBeNull()
    expect(sniffBinaryMime(SVG_BYTES)).toBeNull()
  })

  test("never allows text/html or image/svg+xml inline and downgrades spoofed binary MIME", () => {
    expect(resolvePreviewContentType("text/html", HTML_BYTES)).toEqual({
      contentType: "application/octet-stream",
      isText: false,
    })
    expect(resolvePreviewContentType("image/svg+xml", SVG_BYTES)).toEqual({
      contentType: "application/octet-stream",
      isText: false,
    })
    // HTML claiming to be PNG or PDF fails magic-byte check -> octet-stream
    expect(resolvePreviewContentType("image/png", HTML_BYTES)).toEqual({
      contentType: "application/octet-stream",
      isText: false,
    })
    expect(resolvePreviewContentType("application/pdf", SVG_BYTES)).toEqual({
      contentType: "application/octet-stream",
      isText: false,
    })
    // Binary with NUL byte claiming text/plain -> octet-stream
    expect(resolvePreviewContentType("text/plain", new Uint8Array([0x41, 0x00, 0x42]))).toEqual({
      contentType: "application/octet-stream",
      isText: false,
    })
  })

  test("sanitizes header-unsafe and non-ASCII filenames for Content-Disposition", () => {
    expect(sanitizeContentDispositionFilename('report "Q4"\r\nX-Injected: 1.pdf')).toBe("report _Q4___X-Injected: 1.pdf")
    expect(sanitizeContentDispositionFilename("summary—2026-🚀.png")).toBe("summary_2026-__.png")
    expect(sanitizeContentDispositionFilename("   ")).toBe("attachment")
  })

  test("trims incomplete trailing multi-byte UTF-8 sequence when slicing bytes", () => {
    // "é" is 2 bytes: 0xC3 0xA9; "🚀" is 4 bytes: 0xF0 0x9F 0x9A 0x80
    const full = new TextEncoder().encode("abc🚀")
    expect(full.byteLength).toBe(7)
    // Cut mid-emoji (5 bytes: a, b, c, 0xF0, 0x9F) -> trims back to "abc"
    const trimmed = trimIncompleteUtf8Tail(full.subarray(0, 5))
    expect(new TextDecoder().decode(trimmed)).toBe("abc")
    // Intact sequence stays untouched
    expect(new TextDecoder().decode(trimIncompleteUtf8Tail(full))).toBe("abc🚀")
  })
})

describe("GET /api/attachments/{id}/preview and download routes", () => {
  function setupPrincipals() {
    const setup = db.completeSetup({
      firstName: "Alex",
      lastName: "Rivers",
      agents: [{ name: "Sage" }, { name: "Atlas" }],
    })
    const sage = setup.agents[0]!
    const atlas = setup.agents[1]!
    return {
      ownerToken: setup.ownerToken,
      ownerPrincipal: { id: "owner", name: "Alex Rivers", role: "owner", agentId: "owner" } as const,
      sageToken: sage.token,
      sagePrincipal: { id: sage.id, name: sage.name, role: "agent", agentId: sage.id } as const,
      atlasToken: atlas.token,
      atlasPrincipal: { id: atlas.id, name: atlas.name, role: "agent", agentId: atlas.id } as const,
    }
  }

  test("serves safe headers per type and never serves HTML or SVG as active content", async () => {
    const { ownerToken, sagePrincipal } = setupPrincipals()

    const cases: {
      name: string
      mime: string
      bytes: Uint8Array
      expectedType: string
      isText?: boolean
    }[] = [
      { name: "shot.png", mime: "image/png", bytes: PNG_BYTES, expectedType: "image/png" },
      { name: "photo.jpg", mime: "image/jpeg", bytes: JPEG_BYTES, expectedType: "image/jpeg" },
      { name: "anim.gif", mime: "image/gif", bytes: GIF_BYTES, expectedType: "image/gif" },
      { name: "banner.webp", mime: "image/webp", bytes: WEBP_BYTES, expectedType: "image/webp" },
      { name: "invoice.pdf", mime: "application/pdf", bytes: PDF_BYTES, expectedType: "application/pdf" },
      {
        name: "run.log",
        mime: "text/plain",
        bytes: new TextEncoder().encode("line 1\nline 2\n"),
        expectedType: "text/plain; charset=utf-8",
        isText: true,
      },
      {
        name: "northwind.csv",
        mime: "text/csv",
        bytes: new TextEncoder().encode("card,hours\nNW-1,4\n"),
        expectedType: "text/csv; charset=utf-8",
        isText: true,
      },
      { name: "evil.html", mime: "text/html", bytes: HTML_BYTES, expectedType: "application/octet-stream" },
      { name: "vector.svg", mime: "image/svg+xml", bytes: SVG_BYTES, expectedType: "application/octet-stream" },
      { name: "spoofed.png", mime: "image/png", bytes: HTML_BYTES, expectedType: "application/octet-stream" },
      { name: "report—unicode.pdf", mime: "application/pdf", bytes: PDF_BYTES, expectedType: "application/pdf" },
    ]

    for (const c of cases) {
      const att = service.uploadAttachment(sagePrincipal, null, { name: c.name, mime: c.mime, data: c.bytes })
      const res = await callPreview(att.id, ownerToken)
      expect(res.status).toBe(200)
      expect(res.headers.get("content-type")).toBe(c.expectedType)
      expect(res.headers.get("content-disposition")).toStartWith("inline; filename=")
      expect(res.headers.get("x-content-type-options")).toBe("nosniff")
      expect(res.headers.get("content-security-policy")).toBe(PREVIEW_CSP)
      expect(res.headers.get("content-type")).not.toContain("text/html")
      expect(res.headers.get("content-type")).not.toContain("image/svg+xml")
      if (c.isText) {
        expect(res.headers.get("x-preview-truncated")).toBe("false")
        expect(res.headers.get("x-preview-total-bytes")).toBe(String(c.bytes.byteLength))
        expect(res.headers.get("x-preview-limit-bytes")).toBe(String(ATTACHMENT_TEXT_PREVIEW_MAX_BYTES))
      }
    }
  })

  test("enforces auth and allows cross-agent read access on preview and download", async () => {
    const { ownerToken, sageToken, sagePrincipal, atlasToken, atlasPrincipal } = setupPrincipals()

    const card = service.pushCard(
      sagePrincipal,
      validatePush({
        dedupe_key: "northwind-att-scope",
        title: "Northwind scope check",
        summary: "Verify attachment preview auth and cross-agent read access.",
      }),
    )
    const cardAtt = service.uploadAttachment(sagePrincipal, card.id, {
      name: "card.png",
      mime: "image/png",
      data: PNG_BYTES,
    })
    const standaloneAtt = service.uploadAttachment(atlasPrincipal, null, {
      name: "atlas.txt",
      mime: "text/plain",
      data: new TextEncoder().encode("Atlas notes"),
    })

    // Unauthenticated -> 401
    expect((await callPreview(cardAtt.id)).status).toBe(401)
    expect((await callDownload(cardAtt.id)).status).toBe(401)

    // Owner sees all
    expect((await callPreview(cardAtt.id, ownerToken)).status).toBe(200)
    expect((await callPreview(standaloneAtt.id, ownerToken)).status).toBe(200)

    // Owning agent sees own card attachment and own standalone attachment
    expect((await callPreview(cardAtt.id, sageToken)).status).toBe(200)
    expect((await callPreview(standaloneAtt.id, atlasToken)).status).toBe(200)

    // Other authenticated agent can also preview and download read-only
    expect((await callPreview(cardAtt.id, atlasToken)).status).toBe(200)
    expect((await callDownload(cardAtt.id, atlasToken)).status).toBe(200)
    expect((await callPreview(standaloneAtt.id, sageToken)).status).toBe(200)
    expect((await callDownload(standaloneAtt.id, sageToken)).status).toBe(200)

    // Missing attachment still returns 404
    expect((await callPreview("att-does-not-exist", atlasToken)).status).toBe(404)
    expect((await callDownload("att-does-not-exist", atlasToken)).status).toBe(404)
  })

  test("refuses preview over 10 MB with 413 while full download still succeeds with attachment + nosniff", async () => {
    const { ownerToken, sagePrincipal } = setupPrincipals()

    const overTenMb = new Uint8Array(ATTACHMENT_PREVIEW_MAX_BYTES + 1)
    overTenMb.set(PNG_BYTES, 0)
    const att = service.uploadAttachment(sagePrincipal, null, {
      name: "huge.png",
      mime: "image/png",
      data: overTenMb,
    })

    const previewRes = await callPreview(att.id, ownerToken)
    expect(previewRes.status).toBe(413)
    const errJson = (await previewRes.json()) as { error: string }
    expect(errJson.error).toMatch(/10 MB/i)

    const downloadRes = await callDownload(att.id, ownerToken)
    expect(downloadRes.status).toBe(200)
    expect(downloadRes.headers.get("content-disposition")).toBe('attachment; filename="huge.png"')
    expect(downloadRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(downloadRes.headers.get("content-type")).toBe("image/png")
    const body = new Uint8Array(await downloadRes.arrayBuffer())
    expect(body.byteLength).toBe(ATTACHMENT_PREVIEW_MAX_BYTES + 1)
  })

  test("caps text and CSV previews at 64 KB with truncation headers and clean UTF-8 boundary", async () => {
    const { ownerToken, sagePrincipal } = setupPrincipals()

    // Fill past 64 KB with multi-byte UTF-8 lines so the boundary cuts cleanly.
    const row = "NW-1880,Northwind café summary,done\n"
    const repeats = Math.ceil((ATTACHMENT_TEXT_PREVIEW_MAX_BYTES + 4096) / new TextEncoder().encode(row).byteLength)
    const bigText = row.repeat(repeats)
    const bytes = new TextEncoder().encode(bigText)
    expect(bytes.byteLength).toBeGreaterThan(ATTACHMENT_TEXT_PREVIEW_MAX_BYTES)

    const att = service.uploadAttachment(sagePrincipal, null, {
      name: "export.csv",
      mime: "text/csv",
      data: bytes,
    })

    const res = await callPreview(att.id, ownerToken)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("x-preview-truncated")).toBe("true")
    expect(res.headers.get("x-preview-total-bytes")).toBe(String(bytes.byteLength))
    expect(res.headers.get("x-preview-limit-bytes")).toBe(String(ATTACHMENT_TEXT_PREVIEW_MAX_BYTES))
    const chunk = new Uint8Array(await res.arrayBuffer())
    expect(chunk.byteLength).toBeLessThanOrEqual(ATTACHMENT_TEXT_PREVIEW_MAX_BYTES)
    expect(chunk.byteLength).toBeGreaterThan(ATTACHMENT_TEXT_PREVIEW_MAX_BYTES - 4)
    // Strict UTF-8 decode must succeed without replacement errors.
    expect(() => new TextDecoder("utf-8", { fatal: true }).decode(chunk)).not.toThrow()
  })

  test("keeps the upload date on card attachments, not the card's creation date", () => {
    const { ownerPrincipal, sagePrincipal } = setupPrincipals()
    const at = (iso: string) => setSystemTime(new Date(iso))
    const dateOf = (id: string) => service.listAttachmentsFor(ownerPrincipal).find((a) => a.id === id)?.created_at
    try {
      at("2026-01-01T09:00:00.000Z")
      const card = service.pushCard(
        sagePrincipal,
        validatePush({ dedupe_key: "northwind-att-date", title: "Northwind dates", summary: "Check upload dates." }),
      )

      at("2026-01-05T09:00:00.000Z")
      const first = service.uploadAttachment(sagePrincipal, card.id, { name: "a.png", mime: "image/png", data: PNG_BYTES })
      expect(dateOf(first.id)).toBe("2026-01-05T09:00:00.000Z")
      expect(dateOf(first.id)).toBe(first.created_at)

      // Later card writes rewrite the attachment rows; the date must survive them.
      at("2026-01-09T09:00:00.000Z")
      const second = service.uploadAttachment(sagePrincipal, card.id, { name: "b.png", mime: "image/png", data: PNG_BYTES })
      service.postChat(ownerPrincipal, card.id, "Thanks", [{ name: "note.txt", mime: "text/plain" }])
      at("2026-01-12T09:00:00.000Z")
      const saved = service.postChat(sagePrincipal, card.id, "Welcome")

      expect(dateOf(first.id)).toBe("2026-01-05T09:00:00.000Z")
      expect(dateOf(second.id)).toBe("2026-01-09T09:00:00.000Z")
      // A file named only in a chat message takes the message's date.
      expect(saved.chat[0]!.attachments![0]!.created_at).toBe("2026-01-09T09:00:00.000Z")
    } finally {
      setSystemTime()
    }
  })

  test("enforces 25 MB max upload limit in uploadAttachment with 413", () => {
    const { sagePrincipal } = setupPrincipals()
    const tooBig = new Uint8Array(ATTACHMENT_MAX_UPLOAD_BYTES + 1)
    let caught: any
    try {
      service.uploadAttachment(sagePrincipal, null, {
        name: "massive.bin",
        mime: "application/octet-stream",
        data: tooBig,
      })
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(Error)
    expect(caught.status).toBe(413)
    expect(caught.message).toMatch(/25 MB/i)
  })
})
