import { describe, expect, test } from "bun:test"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { Block } from "@/lib/types"
import {
  BlockView,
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

  test("isRenderableGallerySrc allows safe image URLs and rejects script schemes", () => {
    expect(isRenderableGallerySrc("https://example.com/a.png")).toBe(true)
    expect(isRenderableGallerySrc("http://localhost:3000/a.png")).toBe(true)
    expect(isRenderableGallerySrc("/api/attachments/att-1")).toBe(true)
    expect(isRenderableGallerySrc("data:image/png;base64,iVBORw0KGgo=")).toBe(true)
    expect(isRenderableGallerySrc("data:image/svg+xml;utf8,%3Csvg/%3E")).toBe(true)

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
