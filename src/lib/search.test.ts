import { describe, expect, test } from "bun:test"
import {
  buildSearchQueryString,
  countActiveSearchFilters,
  EMPTY_SEARCH_FILTERS,
  hasActiveSearchFilters,
  parseSearchParams,
} from "./search"
import { SEARCH_DEFAULT_LIMIT, SEARCH_MAX_LIMIT, SEARCH_QUERY_MAX_CHARS } from "./types"

describe("parseSearchParams", () => {
  test("applies defaults when params are omitted or empty", () => {
    const res = parseSearchParams(new URLSearchParams())
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.value).toEqual({
      q: "",
      agent: undefined,
      intent: undefined,
      statuses: undefined,
      age: "any",
      from: undefined,
      fromMs: undefined,
      to: undefined,
      toMs: undefined,
      limit: SEARCH_DEFAULT_LIMIT,
    })
  })

  test("parses valid combined params including comma-separated status and legacy intent alias", () => {
    const sp = new URLSearchParams({
      q: "  northwind deploy  ",
      agent: "sage",
      intent: "decision",
      status: "open, responded, open, done",
      age: "stale",
      from: "2026-12-01",
      to: "2026-12-26",
      limit: "25",
    })
    const res = parseSearchParams(sp)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.value.q).toBe("northwind deploy")
    expect(res.value.agent).toBe("sage")
    expect(res.value.intent).toBe("decide")
    expect(res.value.statuses).toEqual(["open", "responded", "done"])
    expect(res.value.age).toBe("stale")
    expect(res.value.from).toBe("2026-12-01")
    expect(res.value.fromMs).toBe(Date.parse("2026-12-01T00:00:00.000Z"))
    expect(res.value.to).toBe("2026-12-26")
    expect(res.value.toMs).toBe(Date.parse("2026-12-26T23:59:59.999Z"))
    expect(res.value.limit).toBe(25)
  })

  test("accepts source_agent alias and ISO datetime bounds", () => {
    const res = parseSearchParams({
      source_agent: "atlas",
      from: "2026-12-10T09:30:00Z",
      to: "2026-12-10T17:45:00Z",
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.value.agent).toBe("atlas")
    expect(res.value.fromMs).toBe(Date.parse("2026-12-10T09:30:00Z"))
    expect(res.value.toMs).toBe(Date.parse("2026-12-10T17:45:00Z"))
  })

  test("caps limit at SEARCH_MAX_LIMIT (100)", () => {
    const res = parseSearchParams({ limit: "250" })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.value.limit).toBe(SEARCH_MAX_LIMIT)
  })

  test("rejects invalid intent, status, age, dates, reversed range, bad limit, and oversized q", () => {
    const badCases: [Record<string, string>, string][] = [
      [{ intent: "bogus" }, "Invalid intent"],
      [{ status: "open,not_a_status" }, "Invalid status"],
      [{ status: ",,," }, "Invalid status"],
      [{ age: "yesterday" }, "Invalid age"],
      [{ from: "not-a-date" }, "Field from"],
      [{ from: "2026-02-31" }, "Field from"],
      [{ to: "2026-13-01" }, "Field to"],
      [{ from: "2026-12-26", to: "2026-12-01" }, "must not be before"],
      [{ limit: "0" }, "Field limit"],
      [{ limit: "-5" }, "Field limit"],
      [{ limit: "1.5" }, "Field limit"],
      [{ limit: "abc" }, "Field limit"],
      [{ q: "x".repeat(SEARCH_QUERY_MAX_CHARS + 1) }, "Field q"],
    ]
    for (const [params, expectedMsg] of badCases) {
      const res = parseSearchParams(params)
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.error).toContain(expectedMsg)
    }
  })
})

describe("search filter helpers", () => {
  test("detects and counts active filters excluding empty defaults", () => {
    expect(hasActiveSearchFilters(EMPTY_SEARCH_FILTERS)).toBe(false)
    expect(countActiveSearchFilters(EMPTY_SEARCH_FILTERS)).toBe(0)

    const withQueryOnly = { ...EMPTY_SEARCH_FILTERS, q: "relay" }
    expect(hasActiveSearchFilters(withQueryOnly)).toBe(false)
    expect(countActiveSearchFilters(withQueryOnly)).toBe(0)

    const withFilters = {
      ...EMPTY_SEARCH_FILTERS,
      agent: "sage",
      intent: "decide" as const,
      age: "week" as const,
      from: "2026-12-01",
    }
    expect(hasActiveSearchFilters(withFilters)).toBe(true)
    expect(countActiveSearchFilters(withFilters)).toBe(4)
  })

  test("serializes only active params into query string", () => {
    const qs = buildSearchQueryString({
      ...EMPTY_SEARCH_FILTERS,
      q: "  northwind ",
      agent: "wren",
      status: "open,responded",
      age: "any",
      limit: 50,
    })
    expect(qs).toBe("q=northwind&agent=wren&status=open%2Cresponded&limit=50")
  })
})
