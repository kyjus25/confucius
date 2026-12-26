import { describe, expect, test } from "bun:test"
import { normalizeCalloutTone, validateBlocks } from "./validate"

describe("normalizeCalloutTone", () => {
  test("passes canonical tones through", () => {
    for (const tone of ["info", "warn", "risk", "money", "deadline"] as const)
      expect(normalizeCalloutTone(tone)).toBe(tone)
  })

  test("maps generic Tone vocabulary aliases", () => {
    expect(normalizeCalloutTone("bad")).toBe("risk")
    expect(normalizeCalloutTone("error")).toBe("risk")
    expect(normalizeCalloutTone("danger")).toBe("risk")
    expect(normalizeCalloutTone("warning")).toBe("warn")
    expect(normalizeCalloutTone("ok")).toBe("info")
    expect(normalizeCalloutTone("success")).toBe("info")
    expect(normalizeCalloutTone("neutral")).toBe("info")
  })

  test("rejects unknown tones", () => {
    expect(() => normalizeCalloutTone("purple")).toThrow()
    expect(() => normalizeCalloutTone(undefined)).toThrow()
    expect(() => normalizeCalloutTone(3)).toThrow()
  })
})

describe("validateBlocks callout tone", () => {
  test("normalizes a bad tone to risk instead of storing it", () => {
    const blocks = validateBlocks([{ type: "callout", tone: "bad", title: "Run killed" }])
    expect(blocks[0]).toMatchObject({ type: "callout", tone: "risk", title: "Run killed" })
  })

  test("rejects an unknown callout tone", () => {
    expect(() => validateBlocks([{ type: "callout", tone: "purple", title: "x" }])).toThrow()
  })
})
