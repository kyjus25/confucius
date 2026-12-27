import { describe, expect, test } from "bun:test"
import type { Block } from "./types"
import {
  DISPLAY_SUMMARY_MAX_CHARS,
  LONG_TEXT_BLOCK_THRESHOLD,
  deriveDisplaySummary,
  partitionDashboardFace,
  prepareCardDetail,
  toInlineSummaryText,
} from "./card-summary"

describe("deriveDisplaySummary", () => {
  test("passes compliant short summaries through unchanged", () => {
    const short = "47/48 specs green on main after fixing the checkout cookie race."
    expect(deriveDisplaySummary(short)).toEqual({
      short,
      truncated: false,
    })
  })

  test("splits legacy long summary cleanly on first sentence within display cap", () => {
    const first = "Storefront E2E run finished with 3 failures on commit 9f4c2a1."
    const rest =
      "Root cause was a shared buyer fixture across parallel workers during checkout confirmation. " +
      "We isolated per-worker storage state, updated the fixture seeding helper, and reran the full suite three times to confirm stability across all checkout specs and billing exports."
    const full = `${first} ${rest}`
    expect(full.length).toBeGreaterThan(280)

    const derived = deriveDisplaySummary(full)
    expect(derived.truncated).toBe(true)
    expect(derived.short).toBe(first)
    expect(derived.overflow).toBe(rest)
  })

  test("does not falsely split on decimal numbers in legacy long summaries", () => {
    const first = "Average weight dropped 6.8 lb since Oct 1 and stays on pace for February."
    const rest = "Additional notes ".repeat(20).trim()
    const derived = deriveDisplaySummary(`${first} ${rest}`)
    expect(derived.short).toBe(first)
    expect(derived.overflow).toBe(rest)
  })

  test("truncates at word boundary when no sentence boundary exists within cap and preserves full text in overflow", () => {
    const runOn = Array.from({ length: 45 }, (_, i) => `segment${i}`).join(" ")
    expect(runOn.length).toBeGreaterThan(280)

    const derived = deriveDisplaySummary(runOn)
    expect(derived.truncated).toBe(true)
    expect(derived.short.endsWith("...")).toBe(true)
    expect(derived.short.length).toBeLessThanOrEqual(DISPLAY_SUMMARY_MAX_CHARS + 3)
    expect(derived.overflow).toBe(runOn)
  })

  test("toInlineSummaryText strips markdown headings and collapses newlines", () => {
    expect(toInlineSummaryText("## Run status\n- 47/48 green\n> All good")).toBe("Run status 47/48 green All good")
  })
})

describe("prepareCardDetail", () => {
  const longSummary =
    "CloudCarpenter E2E run finished on commit 9f4c2a1. " +
    "Root cause was a cookie rotation race between worker 2 and worker 4 during checkout confirmation. " +
    "Applied fix in buyer fixture isolation and verified with 3 consecutive clean runs across all 48 specs without regressions or flakiness."

  test("moves legacy long summary overflow into collapsed Details accordion when no accordion covers it", () => {
    const detail = prepareCardDetail(longSummary, [
      { type: "stat_row", stats: [{ label: "Pass", value: "48/48" }] },
    ])

    expect(detail.summaryTruncated).toBe(true)
    expect(detail.shortSummary).toBe("CloudCarpenter E2E run finished on commit 9f4c2a1.")
    expect(detail.primaryBlocks).toHaveLength(1)
    expect(detail.accordionItems).toHaveLength(1)
    expect(detail.accordionItems[0].title).toBe("Details")
    expect(detail.accordionItems[0].body).toContain("Root cause was a cookie rotation race")
  })

  test("does not duplicate overflow when an explicit accordion item already covers it", () => {
    const detail = prepareCardDetail(longSummary, [
      {
        type: "accordion",
        items: [
          {
            title: "Root cause & verification",
            body:
              "Root cause was a cookie rotation race between worker 2 and worker 4 during checkout confirmation. " +
              "Applied fix in buyer fixture isolation and verified with 3 consecutive clean runs.",
          },
        ],
      },
    ])

    expect(detail.accordionItems).toHaveLength(1)
    expect(detail.accordionItems[0].title).toBe("Root cause & verification")
  })

  test("auto-collapses long text blocks over 600 chars and extracts leading markdown heading", () => {
    const shortText = "Brief context note."
    const longBody = "Detailed verification output. ".repeat(30).trim()
    expect(longBody.length).toBeGreaterThan(LONG_TEXT_BLOCK_THRESHOLD)

    const blocks: Block[] = [
      { type: "text", body: shortText },
      { type: "text", body: `## Run notes\n\n${longBody}` },
      { type: "text", body: longBody },
      { type: "accordion", items: [{ title: "Explicit", body: "Explicit item" }] },
    ]

    const detail = prepareCardDetail("Short summary.", blocks)
    expect(detail.primaryBlocks).toEqual([{ type: "text", body: shortText }])
    expect(detail.accordionItems.map((i) => i.title)).toEqual(["Run notes", "Details", "Explicit"])
    expect(detail.accordionItems[0].body).toBe(longBody)
  })
})

describe("partitionDashboardFace", () => {
  test("keeps compact face blocks and hides accordion and heavy blocks with accurate detail count", () => {
    const components: Block[] = [
      { type: "stat_row", stats: [{ label: "Passed", value: "47/48" }] },
      { type: "callout", tone: "warn", title: "1 flake left" },
      { type: "text", body: "Detailed narrative" },
      { type: "results", rows: [{ name: "checkout", status: "pass" }] },
      {
        type: "accordion",
        items: [
          { title: "Root cause", body: "..." },
          { title: "Fix", body: "..." },
          { title: "Verification", body: "..." },
        ],
      },
    ]

    const face = partitionDashboardFace("47/48 green on main.", components)
    expect(face.shortSummary).toBe("47/48 green on main.")
    expect(face.faceBlocks.map((b) => b.type)).toEqual(["stat_row", "callout"])
    // 1 text + 1 results + 3 accordion items = 5 details
    expect(face.hiddenDetailCount).toBe(5)
  })

  test("allows compact metric, badge_row, calendar, map, and countdown on face while hiding heavier expanded blocks", () => {
    const components: Block[] = [
      { type: "badge_row", badges: [{ label: "Canary", tone: "info" }] },
      { type: "metric", label: "P95", value: "310ms", delta: "-78%", tone: "ok" },
      { type: "calendar", month: "2026-12", days: [{ date: "2026-12-26", value: 10840, tone: "ok" }] },
      { type: "map", label: "Northwind Civic Hall", address: "410 Harbor Ridge Rd, Cedar Port, OR" },
      { type: "countdown", label: "Renewal closes", target: "2027-01-15" },
      { type: "quote", body: "Looks ready.", author: "Orin", source: { label: "Relay #412", href: "/cards/412" } },
      { type: "divider", label: "Details" },
      { type: "before_after", before: { body: "Old" }, after: { body: "New" } },
      { type: "steps", items: [{ title: "Deploy", status: "done" }] },
      { type: "key_points", items: ["Zero errors"] },
    ]

    const face = partitionDashboardFace("Rollout healthy.", components)
    expect(face.faceBlocks.map((b) => b.type)).toEqual(["badge_row", "metric", "calendar", "map", "countdown"])
    expect(face.hiddenDetailCount).toBe(5)
  })
})
