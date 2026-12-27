import { describe, expect, test } from "bun:test"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { Block } from "@/lib/types"
import {
  BlockView,
  Blocks,
  COUNTDOWN_BAD_MS,
  COUNTDOWN_DEFAULT_WINDOW_MS,
  COUNTDOWN_WARN_MS,
  DIFF_COLLAPSE_LINES,
  buildMapDirectionsUrl,
  countDiffLines,
  countdownState,
  formatMapCoords,
  isRenderableGallerySrc,
  normalizeDiffKind,
  stepGalleryIndex,
} from "./blocks"
import { DAY_MS, HOUR_MS, MINUTE_MS } from "./block-helpers"
import { sanitizeHref } from "@/lib/markdown"

describe("buildMapDirectionsUrl", () => {
  test("prefers valid https href over query, coords, and address", () => {
    expect(
      buildMapDirectionsUrl({
        href: "https://maps.northwind.example/route/hall",
        query: "Northwind Civic Hall",
        lat: 45.5231,
        lng: -122.6765,
        address: "410 Harbor Ridge Rd",
      }),
    ).toBe("https://maps.northwind.example/route/hall")
  })

  test("falls back to query, then lat+lng, then address when href is omitted or unsafe", () => {
    expect(
      buildMapDirectionsUrl({
        href: "javascript:alert(1)",
        query: "Northwind Civic Hall, Cedar Port",
        lat: 45.5231,
        lng: -122.6765,
        address: "410 Harbor Ridge Rd",
      }),
    ).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=Northwind%20Civic%20Hall%2C%20Cedar%20Port",
    )

    expect(
      buildMapDirectionsUrl({
        lat: 45.5231,
        lng: -122.6765,
        address: "410 Harbor Ridge Rd",
      }),
    ).toBe("https://www.google.com/maps/dir/?api=1&destination=45.5231%2C-122.6765")

    expect(buildMapDirectionsUrl({ lat: 0, lng: 0 })).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=0%2C0",
    )

    expect(buildMapDirectionsUrl({ address: "410 Harbor Ridge Rd, Cedar Port, OR 97014" })).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=410%20Harbor%20Ridge%20Rd%2C%20Cedar%20Port%2C%20OR%2097014",
    )
  })

  test("returns null safely for malformed or empty location inputs", () => {
    expect(buildMapDirectionsUrl({})).toBeNull()
    expect(buildMapDirectionsUrl({ href: "http://insecure.example/map" })).toBeNull()
    expect(buildMapDirectionsUrl({ lat: 95, lng: 10 })).toBeNull()
    expect(buildMapDirectionsUrl({ lat: Number.NaN, lng: 0 })).toBeNull()
  })

  test("formatMapCoords formats valid coords and ignores invalid ones", () => {
    expect(formatMapCoords(45.52312, -122.67648)).toBe("45.5231, -122.6765")
    expect(formatMapCoords(0, 0)).toBe("0.0000, 0.0000")
    expect(formatMapCoords(45.5, undefined)).toBeNull()
    expect(formatMapCoords(99, 0)).toBeNull()
  })
})

describe("countdownState", () => {
  const TARGET_ISO = "2027-01-15T12:00:00Z"
  const TARGET_MS = Date.parse(TARGET_ISO)

  test("escalates tones accurately across 7d, 24h, and overdue boundaries", () => {
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - COUNTDOWN_WARN_MS - 1).tone).toBe("neutral")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - COUNTDOWN_WARN_MS).tone).toBe("warn")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - COUNTDOWN_BAD_MS - 1).tone).toBe("warn")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - COUNTDOWN_BAD_MS).tone).toBe("bad")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS).tone).toBe("bad")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS + 1).tone).toBe("bad")
  })

  test("formats remaining and overdue durations cleanly", () => {
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - (3 * DAY_MS + 4 * HOUR_MS)).display).toBe("3d 4h")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - 7 * DAY_MS).display).toBe("7d")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - (12 * HOUR_MS + 5 * MINUTE_MS)).display).toBe("12h 05m")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - 45 * MINUTE_MS).display).toBe("45m")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - 25_000).display).toBe("<1m")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS).display).toBe("Due now")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS + 20_000).display).toBe("Overdue")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS + 45 * MINUTE_MS).display).toBe("Overdue by 45m")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS + 2 * HOUR_MS).display).toBe("Overdue by 2h")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS + 2 * HOUR_MS + 5 * MINUTE_MS).display).toBe("Overdue by 2h 05m")
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS + 3 * DAY_MS + 4 * HOUR_MS).display).toBe("Overdue by 3d 4h")
  })

  test("computes elapsed fraction when start is provided and clamps to [0, 1]", () => {
    const startIso = "2027-01-05T12:00:00Z" // 10 days before target
    const startMs = Date.parse(startIso)

    expect(countdownState(TARGET_ISO, startIso, startMs - DAY_MS).progress).toBe(0)
    expect(countdownState(TARGET_ISO, startIso, startMs).progress).toBe(0)
    expect(countdownState(TARGET_ISO, startIso, startMs + 2.5 * DAY_MS).progress).toBeCloseTo(0.25, 5)
    expect(countdownState(TARGET_ISO, startIso, startMs + 5 * DAY_MS).progress).toBeCloseTo(0.5, 5)
    expect(countdownState(TARGET_ISO, startIso, TARGET_MS).progress).toBe(1)
    expect(countdownState(TARGET_ISO, startIso, TARGET_MS + 2 * DAY_MS).progress).toBe(1)
  })

  test("uses documented 14-day default urgency window when start is omitted", () => {
    expect(COUNTDOWN_DEFAULT_WINDOW_MS).toBe(14 * DAY_MS)
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - 20 * DAY_MS).progress).toBe(0)
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - 14 * DAY_MS).progress).toBe(0)
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - 7 * DAY_MS).progress).toBeCloseTo(0.5, 5)
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS - 3.5 * DAY_MS).progress).toBeCloseTo(0.75, 5)
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS).progress).toBe(1)
    expect(countdownState(TARGET_ISO, undefined, TARGET_MS + HOUR_MS).progress).toBe(1)
  })

  test("handles date-only ISO strings deterministically and falls back safely on malformed input", () => {
    const targetDate = "2027-01-15"
    const now = Date.UTC(2027, 0, 12, 0, 0, 0) // 3 days before UTC midnight
    const s = countdownState(targetDate, undefined, now)
    expect(s.valid).toBe(true)
    expect(s.display).toBe("3d")
    expect(s.tone).toBe("warn")

    // Malformed legacy start >= target falls back to default window instead of NaN
    const badStart = countdownState(TARGET_ISO, "2027-01-20T00:00:00Z", TARGET_MS - 7 * DAY_MS)
    expect(badStart.valid).toBe(true)
    expect(badStart.progress).toBeCloseTo(0.5, 5)

    // Malformed legacy target never throws
    const invalid = countdownState("not-a-date", undefined, now)
    expect(invalid.valid).toBe(false)
    expect(invalid.tone).toBe("neutral")
    expect(invalid.progress).toBe(0)
    expect(invalid.display).toBe("not-a-date")
  })
})

describe("BlockView SSR rendering safety for map, countdown, and quote", () => {
  test("map renders static pin panel, address, mono coords, and safe Directions link without external tiles", () => {
    const block: Block = {
      type: "map",
      label: "Northwind Civic Hall",
      address: "410 Harbor Ridge Rd, Cedar Port, OR 97014",
      lat: 45.5231,
      lng: -122.6765,
    }
    const html = renderToStaticMarkup(<BlockView block={block} />)
    expect(html).toContain("Northwind Civic Hall")
    expect(html).toContain("410 Harbor Ridge Rd, Cedar Port, OR 97014")
    expect(html).toContain("45.5231, -122.6765")
    expect(html).toContain('href="https://www.google.com/maps/dir/?api=1&amp;destination=45.5231%2C-122.6765"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noreferrer"')
    expect(html).not.toContain("<img")
    expect(html).not.toContain("—")
  })

  test("map never crashes on malformed legacy payloads and never emits javascript: href", () => {
    const legacy = {
      type: "map",
      label: "",
      href: "javascript:alert(1)",
    } as unknown as Block
    const html = renderToStaticMarkup(<BlockView block={legacy} />)
    expect(html).toContain("Location")
    expect(html).not.toContain("javascript:")
    expect(html).not.toContain("Directions")
  })

  test("countdown renders SSR-safe shell with target date, progressbar, and note", () => {
    const block: Block = {
      type: "countdown",
      label: "Northwind renewal window",
      target: "2027-01-15",
      note: "Confirm before billing runs.",
    }
    const html = renderToStaticMarkup(<BlockView block={block} />)
    expect(html).toContain("Northwind renewal window")
    expect(html).toContain("Jan 15, 2027")
    expect(html).toContain("Confirm before billing runs.")
    expect(html).toContain('role="progressbar"')
    expect(html).toContain('aria-valuenow="0"')
    expect(html).not.toContain("—")
  })

  test("countdown falls back cleanly on invalid legacy target date", () => {
    const legacy = {
      type: "countdown",
      label: "Old card",
      target: "someday",
    } as unknown as Block
    const html = renderToStaticMarkup(<BlockView block={legacy} />)
    expect(html).toContain("Old card")
    expect(html).toContain("someday")
  })

  test("quote sets rel=noreferrer on external links, keeps root-relative links in-app, and neutralizes unsafe legacy hrefs", () => {
    const externalQuote: Block = {
      type: "quote",
      body: "Ship it once the second rotation passes.",
      author: "Orin",
      source: { label: "Relay #412", href: "https://relay.northwind.example/threads/412", kind: "board" },
    }
    const extHtml = renderToStaticMarkup(<BlockView block={externalQuote} />)
    expect(extHtml).toContain('href="https://relay.northwind.example/threads/412"')
    expect(extHtml).toContain('target="_blank"')
    expect(extHtml).toContain('rel="noreferrer"')

    const internalQuote: Block = {
      type: "quote",
      body: "Checked on staging.",
      author: "Sage",
      source: { label: "Card #42", href: "/cards/42" },
    }
    const intHtml = renderToStaticMarkup(<BlockView block={internalQuote} />)
    expect(intHtml).toContain('href="/cards/42"')
    expect(intHtml).not.toContain('target="_blank"')

    const unsafeLegacy = {
      type: "quote",
      body: "Legacy excerpt",
      author: "Wren",
      source: { label: "Broken link", href: "javascript:alert(1)" },
    } as unknown as Block
    const unsafeHtml = renderToStaticMarkup(<BlockView block={unsafeLegacy} />)
    expect(unsafeHtml).toContain("Broken link")
    expect(unsafeHtml).not.toContain("javascript:")
    expect(unsafeHtml).not.toContain("<a ")

    const missingSourceLegacy = {
      type: "quote",
      body: "Legacy no source",
      author: "Wren",
    } as unknown as Block
    const missingHtml = renderToStaticMarkup(<BlockView block={missingSourceLegacy} />)
    expect(missingHtml).toContain("Legacy no source")
  })
})

describe("diff helpers", () => {
  test("normalizeDiffKind passes valid kinds and falls back to context", () => {
    expect(normalizeDiffKind("add")).toBe("add")
    expect(normalizeDiffKind("remove")).toBe("remove")
    expect(normalizeDiffKind("context")).toBe("context")
    expect(normalizeDiffKind("unknown")).toBe("context")
    expect(normalizeDiffKind(null)).toBe("context")
    expect(normalizeDiffKind(undefined)).toBe("context")
  })

  test("countDiffLines tallies add, remove, and context safely", () => {
    expect(
      countDiffLines([
        { kind: "context", text: "a" },
        { kind: "remove", text: "b" },
        { kind: "add", text: "c" },
        { kind: "add", text: "d" },
        { kind: "legacy" as never, text: "e" },
      ]),
    ).toEqual({ added: 2, removed: 1, context: 2 })

    expect(countDiffLines([])).toEqual({ added: 0, removed: 0, context: 0 })
    expect(countDiffLines(null)).toEqual({ added: 0, removed: 0, context: 0 })
  })
})

describe("gallery helpers", () => {
  test("stepGalleryIndex wraps cleanly in both directions", () => {
    expect(stepGalleryIndex(0, -1, 3)).toBe(2)
    expect(stepGalleryIndex(2, 1, 3)).toBe(0)
    expect(stepGalleryIndex(1, 1, 3)).toBe(2)
    expect(stepGalleryIndex(0, 1, 1)).toBe(0)
    expect(stepGalleryIndex(0, -1, 0)).toBe(0)
  })

  test("isRenderableGallerySrc allows safe raster image URLs and rejects svg+xml and script schemes", () => {
    expect(isRenderableGallerySrc("https://example.com/a.png")).toBe(true)
    expect(isRenderableGallerySrc("http://localhost:3000/a.png")).toBe(true)
    expect(isRenderableGallerySrc("/api/attachments/att-1")).toBe(true)
    expect(isRenderableGallerySrc("data:image/png;base64,iVBORw0KGgo=")).toBe(true)
    expect(isRenderableGallerySrc("data:image/jpeg;base64,/9j/4AAQ")).toBe(true)
    expect(isRenderableGallerySrc("data:image/gif;base64,R0lGODlh")).toBe(true)
    expect(isRenderableGallerySrc("data:image/webp;base64,UklGRh4=")).toBe(true)

    expect(isRenderableGallerySrc("data:image/svg+xml;utf8,%3Csvg/%3E")).toBe(false)
    expect(isRenderableGallerySrc("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false)
    expect(isRenderableGallerySrc("javascript:alert(1)")).toBe(false)
    expect(isRenderableGallerySrc("data:text/html,<script>alert(1)</script>")).toBe(false)
    expect(isRenderableGallerySrc("//evil.example/a.png")).toBe(false)
    expect(isRenderableGallerySrc("/\\evil.example/a.png")).toBe(false)
    expect(isRenderableGallerySrc("")).toBe(false)
    expect(isRenderableGallerySrc(null)).toBe(false)
  })
})

describe("DiffBlock rendering", () => {
  test("renders header counts, language, gutters, and horizontal scroll container", () => {
    const block: Block = {
      type: "diff",
      title: "src/auth/refresh.ts",
      language: "ts",
      lines: [
        { kind: "context", text: "const ttlMs = 30_000" },
        { kind: "remove", text: "return reuseToken(session)" },
        { kind: "add", text: "return rotateToken(session, ttlMs)" },
        { kind: "add", text: "" },
      ],
    }
    const html = renderToStaticMarkup(<BlockView block={block} />)

    expect(html).toContain("src/auth/refresh.ts")
    expect(html).toContain(">ts<")
    expect(html).toContain("+2")
    expect(html).toContain("-1")
    expect(html).toContain("overflow-x-auto")
    expect(html).toContain("return rotateToken(session, ttlMs)")
    expect(html).not.toContain("Show all")
    expect(html).not.toContain("—")
  })

  test("collapses diffs longer than DIFF_COLLAPSE_LINES behind expand toggle", () => {
    const lines = Array.from({ length: DIFF_COLLAPSE_LINES + 5 }, (_, i) => ({
      kind: (i % 2 === 0 ? "add" : "context") as "add" | "context",
      text: `line-${i + 1}`,
    }))
    const html = renderToStaticMarkup(<BlockView block={{ type: "diff", lines }} />)

    expect(html).toContain(`Show all ${lines.length} lines`)
    expect(html).toContain("line-40")
    expect(html).not.toContain("line-41")
  })

  test("never crashes on malformed or legacy diff payloads", () => {
    const legacy = {
      type: "diff",
      lines: [{ kind: "unknown_kind", text: "fallback line" }, null, { kind: "add" }],
    } as unknown as Block
    const html = renderToStaticMarkup(<BlockView block={legacy} />)
    expect(html).toContain("fallback line")
    expect(html).toContain("+1")
  })
})

describe("GalleryBlock rendering", () => {
  test("renders responsive grid, lazy images, captions, and accessible triggers", () => {
    const block: Block = {
      type: "gallery",
      title: "Northwind checkout QA",
      images: [
        { src: "https://example.com/1.png", alt: "Mobile view", caption: "390px layout" },
        { src: "https://example.com/2.png", alt: "Desktop view", caption: "Wide layout" },
        { src: "javascript:alert(1)", alt: "Blocked image" },
      ],
    }
    const html = renderToStaticMarkup(<BlockView block={block} />)

    expect(html).toContain("Northwind checkout QA")
    expect(html).toContain("grid-cols-2")
    expect(html).toContain("@[28rem]:grid-cols-3")
    expect(html).toContain('loading="lazy"')
    expect(html).toContain('aria-label="View image 1 of 3: Mobile view"')
    expect(html).toContain("390px layout")
    expect(html).toContain("Image unavailable")
    expect(html).not.toContain("javascript:alert(1)")
    expect(html).not.toContain("—")
  })

  test("never crashes on empty or malformed gallery payloads", () => {
    const empty = { type: "gallery", images: [] } as unknown as Block
    expect(renderToStaticMarkup(<BlockView block={empty} />)).toBe("")

    const malformed = {
      type: "gallery",
      images: [null, { src: "/ok.png" }],
    } as unknown as Block
    const html = renderToStaticMarkup(<BlockView block={malformed} />)
    expect(html).toContain('src="/ok.png"')
    expect(html).toContain('alt="Image"')
  })
})

describe("type-confused legacy and imported payloads never crash SSR renderers", () => {
  test("sanitizeHref returns null safely on non-string values", () => {
    expect(sanitizeHref(123)).toBeNull()
    expect(sanitizeHref({ url: "https://example.com" })).toBeNull()
    expect(sanitizeHref(["https://example.com"])).toBeNull()
    expect(sanitizeHref(null)).toBeNull()
    expect(sanitizeHref(undefined)).toBeNull()
  })

  test("map never crashes on numeric or object label, address, query, or href", () => {
    const numericLabel = {
      type: "map",
      label: 42,
      address: { street: "410 Harbor Ridge Rd" },
      query: ["Cedar Port"],
      href: 999,
      lat: "45.5",
      lng: {},
    } as unknown as Block
    const html1 = renderToStaticMarkup(<BlockView block={numericLabel} />)
    expect(html1).toContain("Location")
    expect(html1).not.toContain("[object Object]")

    const objectLabel = {
      type: "map",
      label: { text: "Civic Hall" },
      lat: 45.5231,
      lng: -122.6765,
    } as unknown as Block
    const html2 = renderToStaticMarkup(<BlockView block={objectLabel} />)
    expect(html2).toContain("45.5231, -122.6765")
    expect(html2).toContain("Directions")
  })

  test("quote never crashes on non-string source.href or object body, author, or source", () => {
    const typeConfused = {
      type: "quote",
      body: { nested: "excerpt" },
      author: { name: "Orin" },
      source: { label: { text: "Relay" }, href: 12345, kind: { k: "board" } },
    } as unknown as Block
    const html1 = renderToStaticMarkup(<BlockView block={typeConfused} />)
    expect(html1).toContain("<blockquote")
    expect(html1).not.toContain("<a ")

    const objectHref = {
      type: "quote",
      body: "Valid excerpt",
      author: "Wren",
      source: { label: "Relay #412", href: { bad: true } },
    } as unknown as Block
    const html2 = renderToStaticMarkup(<BlockView block={objectHref} />)
    expect(html2).toContain("Valid excerpt")
    expect(html2).toContain("Relay #412")
    expect(html2).not.toContain("<a ")

    const arraySource = {
      type: "quote",
      body: "Array source",
      author: 99,
      source: ["not", "an", "object"],
    } as unknown as Block
    expect(renderToStaticMarkup(<BlockView block={arraySource} />)).toContain("Array source")
  })

  test("calendar never crashes on non-array day blocks, null nested entries, or object text fields", () => {
    const nonArrayBlocks = {
      type: "calendar",
      month: "2026-12",
      title: { bad: true },
      unit: { bad: true },
      days: [
        null,
        42,
        {
          date: "2026-12-26",
          value: 1200,
          label: { nested: "kcal" },
          detail: { nested: "notes" },
          blocks: "not-an-array",
        },
      ],
    } as unknown as Block
    const html1 = renderToStaticMarkup(<BlockView block={nonArrayBlocks} />)
    expect(html1).toContain("December 2026")
    expect(html1).not.toContain("[object Object]")

    const nullNestedEntries = {
      type: "calendar",
      month: "2026-12",
      days: [
        {
          date: "2026-12-26",
          value: 500,
          blocks: [null, undefined, 123, [], { type: null }, { type: "quote", body: "Safe nested" }],
        },
      ],
    } as unknown as Block
    const html2 = renderToStaticMarkup(<BlockView block={nullNestedEntries} />)
    expect(html2).toContain("Safe nested")
  })

  test("countdown never crashes on object or numeric label, target, start, or note", () => {
    const confused = {
      type: "countdown",
      label: { title: "Renewal" },
      target: { iso: "2027-01-15" },
      start: 12345,
      note: { text: "Check billing" },
    } as unknown as Block
    const html = renderToStaticMarkup(<BlockView block={confused} />)
    expect(html).toContain('role="progressbar"')
    expect(html).toContain('aria-label="Countdown"')
    expect(html).toContain("Invalid date")
    expect(html).not.toContain("[object Object]")
  })

  test("diff, gallery, poll, form, and Blocks dispatcher never crash on type-confused payloads", () => {
    const confusedDiff = {
      type: "diff",
      title: { path: "a.ts" },
      language: 42,
      lines: [null, 7, ["bad"], { kind: {}, text: { line: "x" } }, { kind: "add", text: "ok" }],
    } as unknown as Block
    expect(renderToStaticMarkup(<BlockView block={confusedDiff} />)).toContain("ok")

    const confusedGallery = {
      type: "gallery",
      title: { t: "QA" },
      images: [
        null,
        ["not-an-obj"],
        { src: { u: "/a.png" }, alt: { a: "alt" }, caption: { c: "cap" } },
        { src: "data:image/svg+xml;utf8,%3Csvg/%3E", alt: "Blocked SVG" },
      ],
    } as unknown as Block
    const galleryHtml = renderToStaticMarkup(<BlockView block={confusedGallery} />)
    expect(galleryHtml).toContain("Image unavailable")
    expect(galleryHtml).not.toContain("data:image/svg+xml")

    const confusedPoll = {
      type: "poll",
      id: { bad: 1 },
      question: { q: "Which?" },
      options: [
        null,
        ["bad"],
        { id: "opt1", label: "Choice A", detail: { nested: "bad detail" } },
      ],
    } as unknown as Block
    const pollHtml = renderToStaticMarkup(<BlockView block={confusedPoll} />)
    expect(pollHtml).toContain("Choice A")
    expect(pollHtml).not.toContain("[object Object]")

    const confusedForm = {
      type: "form",
      id: { bad: 2 },
      title: { t: "Details" },
      fields: [
        null,
        ["bad"],
        {
          id: "f1",
          label: "Region",
          type: "select",
          required: { yes: true },
          placeholder: { text: "Pick one" },
          maxLength: Number.NaN,
          options: ["us-east", 123, null, { bad: true }],
        },
        {
          id: "f2",
          label: "Notes",
          type: "text",
          placeholder: { text: "Type here" },
          maxLength: Number.POSITIVE_INFINITY,
        },
      ],
    } as unknown as Block
    const formHtml = renderToStaticMarkup(<BlockView block={confusedForm} />)
    expect(formHtml).toContain("Region")
    expect(formHtml).toContain("Notes")
    expect(formHtml).not.toContain("[object Object]")

    // BlockView and Blocks tolerate null/non-array inputs cleanly
    expect(renderToStaticMarkup(<BlockView block={null as unknown as Block} />)).toBe("")
    expect(renderToStaticMarkup(<Blocks blocks={"bad" as unknown as Block[]} />)).toBe("")
    expect(
      renderToStaticMarkup(
        <Blocks blocks={[null, { type: "quote", body: "Survived" }] as unknown as Block[]} />,
      ),
    ).toContain("Survived")
  })

  test("remaining block types never crash on type-confused legacy payloads", () => {
    const confused: Record<string, unknown> = {
      stat_row: { type: "stat_row", stats: [null, { label: {}, value: {}, delta: {}, sparkline: "no" }] },
      table: { type: "table", columns: [null, { key: {}, label: {} }], rows: [null, { a: null }], caption: {} },
      timeline: { type: "timeline", events: [null, { at: {}, title: {}, detail: {} }] },
      checklist: { type: "checklist", items: [null, { label: {}, done: "yes" }] },
      diff_summary: { type: "diff_summary", files: [null, { path: {}, added: "x", removed: {} }], href: 42 },
      progress: { type: "progress", label: {}, value: "x", max: {}, note: {} },
      key_value: { type: "key_value", items: [null, { key: {}, value: {} }] },
      image: { type: "image", src: {}, caption: {}, alt: {} },
      link_list: { type: "link_list", title: {}, links: [null, { label: {}, href: {}, kind: {} }] },
      callout: { type: "callout", tone: {}, title: {}, body: {} },
      comparison: { type: "comparison", columns: [null, { optionId: {}, label: {} }], rows: [null, { criterion: {}, cells: {} }] },
      code: { type: "code", code: {}, language: {}, title: {}, highlightLines: "no" },
      results: { type: "results", rows: [null, { name: {}, status: "bogus", meta: {}, detail: {}, href: {} }] },
      agenda: { type: "agenda", items: [null, { at: {}, title: {}, location: {}, who: {}, status: "bogus", href: {} }] },
      file: { type: "file", attachment_id: {} },
      divider: { type: "divider", label: {} },
      badge_row: { type: "badge_row", badges: [null, { label: {}, tone: {} }] },
      before_after: { type: "before_after", before: { label: {}, image: { src: {} } }, after: null },
      metric: { type: "metric", label: {}, value: {}, delta: {}, note: {} },
      steps: { type: "steps", items: [null, { title: {}, detail: {}, status: {} }] },
      key_points: { type: "key_points", title: {}, items: [42, null, { x: 1 }] },
    }
    for (const block of Object.values(confused)) {
      const html = renderToStaticMarkup(<BlockView block={block as Block} />)
      expect(html).not.toContain("[object Object]")
    }
    // Non-array collections render as empty containers instead of throwing on .map/.reduce.
    expect(renderToStaticMarkup(<BlockView block={{ type: "stat_row", stats: {} } as unknown as Block} />)).toContain("grid")
    expect(renderToStaticMarkup(<BlockView block={{ type: "checklist", items: "nope" } as unknown as Block} />)).toContain("0 of 0 done")
  })
})
