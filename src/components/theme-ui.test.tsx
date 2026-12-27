import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "bun:test"
import { ThemeProvider } from "next-themes"
import { ACCENTS, AccentProvider } from "@/lib/theme"
import { BlockView } from "./blocks/blocks"
import { UrgencyDot } from "./card/meta"
import { THEME_COMMAND_ITEMS } from "./command-menu"
import { AppearanceCard } from "@/routes/settings"

describe("theme and urgency UI surfaces", () => {
  test("UrgencyDot keeps urgent red (destructive) and today amber (warning), never primary", () => {
    const urgentHtml = renderToStaticMarkup(<UrgencyDot urgency="urgent" />)
    expect(urgentHtml).toContain("bg-destructive")
    expect(urgentHtml).not.toContain("bg-primary")

    const todayHtml = renderToStaticMarkup(<UrgencyDot urgency="today" />)
    expect(todayHtml).toContain("bg-warning")
    expect(todayHtml).not.toContain("bg-primary")

    const normalHtml = renderToStaticMarkup(<UrgencyDot urgency="normal" />)
    expect(normalHtml).toContain("bg-muted-foreground")
    expect(normalHtml).not.toContain("bg-primary")
  })

  test("Callout risk and deadline tones use semantic destructive/warning tokens rather than primary", () => {
    const riskHtml = renderToStaticMarkup(
      <BlockView block={{ type: "callout", tone: "risk", title: "Production lock" }} />,
    )
    expect(riskHtml).toContain("border-destructive")
    expect(riskHtml).toContain("text-destructive")
    expect(riskHtml).not.toContain("text-primary")

    const deadlineHtml = renderToStaticMarkup(
      <BlockView block={{ type: "callout", tone: "deadline", title: "Due Friday" }} />,
    )
    expect(deadlineHtml).toContain("border-warning")
    expect(deadlineHtml).toContain("text-warning")
    expect(deadlineHtml).not.toContain("text-primary")
  })

  test("CommandMenu exposes all three theme modes (Light, Dark, Auto)", () => {
    expect(THEME_COMMAND_ITEMS.map((item) => item.mode)).toEqual(["light", "dark", "system"])
    expect(THEME_COMMAND_ITEMS.map((item) => item.label)).toEqual([
      "Light theme",
      "Dark theme",
      "Auto theme",
    ])
  })

  test("Settings AppearanceCard renders Light/Dark/Auto controls, curated swatches, and Custom picker without em dashes", () => {
    const html = renderToStaticMarkup(
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
        <AccentProvider>
          <AppearanceCard />
        </AccentProvider>
      </ThemeProvider>,
    )

    expect(html).toContain("Appearance")
    expect(html).toContain("Light")
    expect(html).toContain("Dark")
    expect(html).toContain("Auto")
    for (const accent of ACCENTS) {
      expect(html).toContain(accent.label)
    }
    for (const expectedLabel of ["Sunrise", "Red", "Yellow", "Blue", "Pink", "Brown", "Black"]) {
      expect(html).toContain(`<span>${expectedLabel}</span>`)
    }
    expect(html).toContain("<span>Custom</span>")
    expect(html).toContain('type="color"')
    expect(html).toContain("conic-gradient")
    expect(html).not.toContain("\u2014")
  })
})
