import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "bun:test"
import type { CalendarBlock, CalendarBlockDay } from "@/lib/types"
import {
  buildDayAriaLabel,
  buildMonthGrid,
  formatCompactValue,
  formatFullDayDate,
  formatFullValue,
  formatMonthHeading,
  getDefaultSelectedDate,
  getHeatLevel,
  getMaxPositiveValue,
  indexMonthDays,
  resolveCalendarMonth,
  resolveCalendarTone,
  toggleSelectedDate,
} from "@/lib/calendar-block"
import { BlockView, CalendarBlockView } from "./blocks"

describe("calendar-block pure helpers", () => {
  test("buildMonthGrid computes leading blanks and day counts accurately", () => {
    // Dec 2026 starts on Tuesday (2 leading blanks) and has 31 days
    const dec2026 = buildMonthGrid(2026, 11)
    expect(dec2026.filter((c) => c.kind === "blank")).toHaveLength(2)
    const decDays = dec2026.filter((c) => c.kind === "day")
    expect(decDays).toHaveLength(31)
    expect(decDays[0]).toMatchObject({ day: 1, date: "2026-12-01" })
    expect(decDays[30]).toMatchObject({ day: 31, date: "2026-12-31" })

    // Nov 2026 starts on Sunday (0 leading blanks) and has 30 days
    const nov2026 = buildMonthGrid(2026, 10)
    expect(nov2026.filter((c) => c.kind === "blank")).toHaveLength(0)
    expect(nov2026.filter((c) => c.kind === "day")).toHaveLength(30)

    // Leap year vs non-leap year February
    expect(buildMonthGrid(2024, 1).filter((c) => c.kind === "day")).toHaveLength(29)
    expect(buildMonthGrid(2026, 1).filter((c) => c.kind === "day")).toHaveLength(28)
  })

  test("resolveCalendarMonth prefers explicit month, else derives from first valid day", () => {
    expect(resolveCalendarMonth("2026-12", [{ date: "2026-11-30", value: 1 }])).toEqual({
      year: 2026,
      monthIndex: 11,
      monthKey: "2026-12",
    })
    expect(resolveCalendarMonth(undefined, [{ date: "2026-12-05", value: 4200 }])).toEqual({
      year: 2026,
      monthIndex: 11,
      monthKey: "2026-12",
    })
    expect(resolveCalendarMonth(undefined, [], new Date(2026, 5, 15))).toEqual({
      year: 2026,
      monthIndex: 5,
      monthKey: "2026-06",
    })
  })

  test("indexMonthDays keeps only valid in-month days", () => {
    const days: CalendarBlockDay[] = [
      { date: "2026-11-30", value: 5000 },
      { date: "2026-12-01", value: 7000 },
      { date: "2026-12-26", value: 10840 },
      { date: "2027-01-01", value: 9000 },
    ]
    const map = indexMonthDays("2026-12", days)
    expect([...map.keys()]).toEqual(["2026-12-01", "2026-12-26"])
  })

  test("getDefaultSelectedDate chooses today if present, else latest in-month day, else null", () => {
    const map = indexMonthDays("2026-12", [
      { date: "2026-12-08", value: 8400 },
      { date: "2026-12-24", value: 5200 },
      { date: "2026-12-26", value: 10840 },
    ])
    // Today present in data -> picks today even if later days exist
    expect(getDefaultSelectedDate("2026-12", map, "2026-12-24")).toBe("2026-12-24")
    // Today in month but has no data -> picks latest day with data
    expect(getDefaultSelectedDate("2026-12", map, "2026-12-27")).toBe("2026-12-26")
    // Today in another month -> picks latest day with data
    expect(getDefaultSelectedDate("2026-12", map, "2027-01-03")).toBe("2026-12-26")
    // Empty month -> null
    expect(getDefaultSelectedDate("2026-12", new Map(), "2026-12-26")).toBeNull()
  })

  test("toggleSelectedDate selects a new day and deselects when clicking the active day", () => {
    expect(toggleSelectedDate(null, "2026-12-26")).toBe("2026-12-26")
    expect(toggleSelectedDate("2026-12-26", "2026-12-26")).toBeNull()
    expect(toggleSelectedDate("2026-12-26", "2026-12-24")).toBe("2026-12-24")
  })

  test("formatCompactValue and formatFullValue format numbers cleanly", () => {
    expect(formatCompactValue(0)).toBe("0")
    expect(formatCompactValue(42)).toBe("42")
    expect(formatCompactValue(184.4)).toBe("184.4")
    expect(formatCompactValue(999)).toBe("999")
    expect(formatCompactValue(1000)).toBe("1k")
    expect(formatCompactValue(2140)).toBe("2.1k")
    expect(formatCompactValue(8240)).toBe("8.2k")
    expect(formatCompactValue(10000)).toBe("10k")
    expect(formatCompactValue(12450)).toBe("12.5k")
    expect(formatCompactValue(105000)).toBe("105k")
    expect(formatCompactValue(1250000)).toBe("1.3M")
    expect(formatCompactValue(-1500)).toBe("-1.5k")

    expect(formatFullValue(10840, "steps")).toBe("10,840 steps")
    expect(formatFullValue(94, "%")).toBe("94%")
    expect(formatFullValue(2140)).toBe("2,140")
  })

  test("getHeatLevel scales relative to max positive value in month", () => {
    const max = getMaxPositiveValue([
      { date: "2026-12-01", value: 2000 },
      { date: "2026-12-02", value: 10000 },
    ])
    expect(max).toBe(10000)
    expect(getHeatLevel(undefined, max)).toBe(0)
    expect(getHeatLevel(0, max)).toBe(0)
    expect(getHeatLevel(2000, max)).toBe(1)
    expect(getHeatLevel(5000, max)).toBe(2)
    expect(getHeatLevel(7500, max)).toBe(3)
    expect(getHeatLevel(10000, max)).toBe(4)
  })

  test("resolveCalendarTone safely falls back to neutral on unknown tones", () => {
    expect(resolveCalendarTone(undefined)).toBeUndefined()
    expect(resolveCalendarTone("ok")).toBe("ok")
    expect(resolveCalendarTone("info")).toBe("info")
    expect(resolveCalendarTone("purple")).toBe("neutral")
    expect(resolveCalendarTone(42)).toBe("neutral")
  })

  test("formatting and aria-label helpers avoid em dashes and include key context", () => {
    expect(formatMonthHeading(2026, 11)).toBe("December 2026")
    expect(formatFullDayDate("2026-12-26")).toBe("Sat, Dec 26, 2026")
    expect(
      buildDayAriaLabel("2026-12-26", { date: "2026-12-26", value: 10840, label: "2,140 kcal" }, "steps", true),
    ).toBe("Sat, Dec 26, 2026, today, 10,840 steps, 2,140 kcal")
    expect(buildDayAriaLabel("2026-12-01", undefined, "steps", false)).toBe("Tue, Dec 1, 2026, no data")
  })
})

describe("CalendarBlockView rendering", () => {
  const sampleBlock: CalendarBlock = {
    type: "calendar",
    month: "2026-12",
    title: "Daily steps",
    unit: "steps",
    days: [
      { date: "2026-11-30", value: 9999, label: "Prev month" },
      { date: "2026-12-10", value: 6200 },
      { date: "2026-12-24", value: 5280, label: "2,720 kcal", tone: "warn", detail: "Travel day." },
      {
        date: "2026-12-26",
        value: 10840,
        label: "2,140 kcal",
        tone: "ok",
        detail: "Long trail walk before lunch.",
        blocks: [
          { type: "stat_row", stats: [{ label: "Calories", value: "2,140 kcal", tone: "ok" }] },
          { type: "key_value", items: [{ key: "Activity", value: "Trail walk" }] },
        ],
      },
    ],
  }

  test("renders month grid, default selection (today when present), detail panel, and nested blocks", () => {
    const html = renderToStaticMarkup(<CalendarBlockView {...sampleBlock} todayKey="2026-12-26" />)

    expect(html).toContain('role="group"')
    expect(html).toContain('aria-label="Daily steps, December 2026"')
    // All 31 Dec day buttons rendered; out-of-month Nov 30 ignored
    const buttonDates = [...html.matchAll(/data-date="(\d{4}-\d{2}-\d{2})"/g)].map((m) => m[1])
    expect(buttonDates).toHaveLength(31)
    expect(buttonDates[0]).toBe("2026-12-01")
    expect(buttonDates[30]).toBe("2026-12-31")
    expect(html).not.toContain("Prev month")

    // Compact values rendered in cells
    expect(html).toContain("10.8k")
    expect(html).toContain("6.2k")

    // Default selection is today (Dec 26)
    expect(html).toContain('data-date="2026-12-26" data-today="true" aria-pressed="true"')
    expect(html).toContain('data-calendar-detail="2026-12-26"')
    expect(html).toContain("Sat, Dec 26, 2026")
    expect(html).toContain("10,840 steps")
    expect(html).toContain("2,140 kcal")
    expect(html).toContain("Long trail walk before lunch.")
    // Nested blocks rendered in detail panel
    expect(html).toContain("Calories")
    expect(html).toContain("Trail walk")
    // No em dashes in UI copy
    expect(html).not.toContain("—")
  })

  test("keeps today marker distinct from selected day when today has no entry", () => {
    const html = renderToStaticMarkup(<CalendarBlockView {...sampleBlock} todayKey="2026-12-27" />)

    // Today (Dec 27) has data-today="true" and aria-pressed="false"
    expect(html).toContain('data-date="2026-12-27" data-today="true" aria-pressed="false"')
    // Latest day with data (Dec 26) is selected
    expect(html).toContain('data-date="2026-12-26" aria-pressed="true"')
    expect(html).toContain('data-calendar-detail="2026-12-26"')
  })

  test("renders empty month cleanly with no detail panel", () => {
    const html = renderToStaticMarkup(
      <CalendarBlockView type="calendar" month="2026-12" title="Deployments" days={[]} todayKey="2026-12-26" />,
    )
    const buttonDates = [...html.matchAll(/data-date="(\d{4}-\d{2}-\d{2})"/g)].map((m) => m[1])
    expect(buttonDates).toHaveLength(31)
    expect(html).not.toContain('aria-pressed="true"')
    expect(html).not.toContain("data-calendar-detail=")
  })

  test("never crashes on unknown runtime tone and composes inside BlockView and accordion", () => {
    const unsafeBlock = {
      type: "calendar",
      month: "2026-12",
      days: [{ date: "2026-12-26", value: 1200, label: "Fallback", tone: "purple" as unknown as "neutral" }],
    } satisfies CalendarBlock

    const html = renderToStaticMarkup(<BlockView block={unsafeBlock} />)
    expect(html).toContain("1.2k")
    expect(html).toContain("Fallback")

    const accordionHtml = renderToStaticMarkup(
      <BlockView
        block={{
          type: "accordion",
          items: [{ title: "Monthly log", blocks: [sampleBlock] }],
        }}
      />,
    )
    expect(accordionHtml).toContain("Monthly log")
  })
})
