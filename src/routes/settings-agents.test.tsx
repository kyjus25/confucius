import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "bun:test"
import { QueryClientProvider } from "@tanstack/react-query"
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router"
import { ThemeProvider } from "next-themes"
import { AccentProvider } from "@/lib/theme"
import { createQueryClient, queryKeys } from "@/lib/queries"
import {
  DEFAULT_SETTINGS_SECTION,
  SETTINGS_SECTIONS,
  SettingsWorkspace,
  resolveSettingsSection,
  validateSettingsSearch,
  type SettingsSectionId,
} from "./settings"

async function renderSettingsWorkspace(activeSection: SettingsSectionId) {
  const qc = createQueryClient()
  qc.setQueryData(queryKeys.me, {
    id: "owner-1",
    name: "Justin",
    firstName: "Justin",
    lastName: "",
    role: "owner",
    pfpUrl: null,
  })
  qc.setQueryData(queryKeys.agents, [])
  qc.setQueryData(queryKeys.cards, [])

  const rootRoute = createRootRoute({
    component: () => (
      <ThemeProvider attribute="class" defaultTheme="light">
        <AccentProvider>
          <QueryClientProvider client={qc}>
            <SettingsWorkspace activeSection={activeSection} onSelectSection={() => {}} />
          </QueryClientProvider>
        </AccentProvider>
      </ThemeProvider>
    ),
  })
  const settingsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    component: () => null,
  })
  const agentsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/agents",
    component: () => null,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([settingsRoute, agentsRoute]),
    history: createMemoryHistory({ initialEntries: ["/settings"] }),
  })
  await router.load()
  return renderToStaticMarkup(<RouterProvider router={router} />)
}

describe("Settings section deep-link parsing", () => {
  test("validates search params and strips invalid values", () => {
    expect(validateSettingsSearch({})).toEqual({})
    expect(validateSettingsSearch({ section: "appearance" })).toEqual({ section: "appearance" })
    expect(validateSettingsSearch({ section: "  #Data  " })).toEqual({ section: "data" })
    expect(validateSettingsSearch({ section: "unknown" })).toEqual({})
    expect(validateSettingsSearch({ section: 123 })).toEqual({})
  })

  test("resolves section from search param, then hash, then falls back to first section", () => {
    expect(resolveSettingsSection(undefined, undefined)).toBe(DEFAULT_SETTINGS_SECTION)
    expect(resolveSettingsSection("appearance", "")).toBe("appearance")
    expect(resolveSettingsSection(undefined, "#notifications")).toBe("notifications")
    expect(resolveSettingsSection(undefined, "integrations")).toBe("integrations")
    expect(resolveSettingsSection("agents", "#appearance")).toBe("agents")
    expect(resolveSettingsSection("bogus", "#keyboard")).toBe("keyboard")
    expect(resolveSettingsSection("bogus", "#nope")).toBe(DEFAULT_SETTINGS_SECTION)
    expect(resolveSettingsSection(null, null)).toBe(DEFAULT_SETTINGS_SECTION)
  })
})

describe("Settings sub-navigation and full-width layout", () => {
  test("renders all 7 section tabs, shows only the active panel, keeps all 12 cards mounted, and uses no em dashes", async () => {
    const html = await renderSettingsWorkspace("appearance")

    expect(html).toContain('role="tablist"')
    for (const sec of SETTINGS_SECTIONS) {
      expect(html).toContain(`id="settings-tab-${sec.id}"`)
      expect(html).toContain(`id="settings-panel-${sec.id}"`)
    }

    // Appearance tab is selected and its panel is visible (not hidden).
    expect(html).toMatch(/id="settings-tab-appearance"[^>]*aria-selected="true"/)
    expect(html).not.toMatch(/id="settings-panel-appearance"[^>]*hidden=""/)

    // Other panels stay mounted-but-hidden to preserve local edits and token reveals.
    expect(html).toMatch(/id="settings-tab-profile"[^>]*aria-selected="false"/)
    expect(html).toMatch(/id="settings-panel-profile"[^>]*hidden=""/)
    expect(html).toMatch(/id="settings-panel-agents"[^>]*hidden=""/)
    expect(html).toMatch(/id="settings-panel-data"[^>]*hidden=""/)

    // Every existing settings card remains reachable.
    for (const heading of [
      "Your profile",
      "Appearance",
      "Inbox &amp; notifications",
      "Offline &amp; sync",
      "Agents",
      "Decision delivery",
      "Webhooks",
      "Instance &amp; wake receiver",
      "HTTP API contract",
      "Keyboard navigation",
      "Backup",
      "Danger zone",
    ]) {
      expect(html).toContain(heading)
    }

    // Danger zone stays last inside the Data section after Backup.
    const dataPanelStart = html.indexOf('id="settings-panel-data"')
    expect(dataPanelStart).toBeGreaterThan(-1)
    const dataPanel = html.slice(dataPanelStart)
    expect(dataPanel.indexOf("Backup")).toBeGreaterThan(-1)
    expect(dataPanel.indexOf("Danger zone")).toBeGreaterThan(dataPanel.indexOf("Backup"))

    expect(html).not.toContain("\u2014")
  })

  test("Settings and Agents pages remove narrow inner max-w caps so they span full Page width", () => {
    const settingsSrc = readFileSync(resolve(import.meta.dir, "./settings.tsx"), "utf8")
    expect(settingsSrc).not.toContain("max-w-3xl")
    expect(settingsSrc).not.toContain("max-w-4xl")

    const agentsSrc = readFileSync(resolve(import.meta.dir, "./agents.tsx"), "utf8")
    expect(agentsSrc).not.toContain("max-w-4xl")
    expect(agentsSrc).not.toContain("max-w-3xl")
  })
})
