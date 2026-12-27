import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "bun:test"
import { QueryClientProvider } from "@tanstack/react-query"
import { setAgentRegistry } from "@/lib/agents"
import { createQueryClient } from "@/lib/queries"
import { EMPTY_SEARCH_FILTERS } from "@/lib/search"
import type { Card, SearchHit } from "@/lib/types"
import {
  filterNavPages,
  getSearchStatusMeta,
  SearchFilterBar,
  SearchResultRow,
} from "./command-menu"

function withQueryClient(node: React.ReactElement) {
  const qc = createQueryClient()
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{node}</QueryClientProvider>)
}

describe("command-menu search helpers and rendering", () => {
  test("getSearchStatusMeta handles known and legacy/unknown statuses safely", () => {
    expect(getSearchStatusMeta("open").label).toBe("Open")
    expect(getSearchStatusMeta("responded").label).toBe("Responded")
    expect(getSearchStatusMeta("done").label).toBe("Done")
    expect(getSearchStatusMeta("legacy_custom").label).toBe("legacy_custom")
    expect(getSearchStatusMeta("").label).toBe("Unknown")
  })

  test("filterNavPages matches pages case-insensitively", () => {
    expect(filterNavPages("cal").map((p) => p.to)).toEqual(["/calendar"])
    expect(filterNavPages("SETTINGS").map((p) => p.to)).toEqual(["/settings"])
    expect(filterNavPages("zzzz-none")).toEqual([])
  })

  test("SearchFilterBar renders mobile single-column layout, all 6 filter controls, and no em dashes", () => {
    const html = withQueryClient(
      <SearchFilterBar
        filters={{ ...EMPTY_SEARCH_FILTERS, agent: "sage", intent: "decide" }}
        agents={[
          { id: "sage", name: "Sage" },
          { id: "atlas", name: "Atlas" },
        ]}
        open={true}
        onToggleOpen={() => {}}
        onChange={() => {}}
        onClear={() => {}}
      />,
    )

    expect(html).toContain("grid-cols-1")
    expect(html).toContain("sm:grid-cols-3")
    expect(html).toContain('aria-label="Filter by agent"')
    expect(html).toContain('aria-label="Filter by intent"')
    expect(html).toContain('aria-label="Filter by status"')
    expect(html).toContain('aria-label="Filter by age"')
    expect(html).toContain('aria-label="Created from date"')
    expect(html).toContain('aria-label="Created to date"')
    expect(html).toContain("Sage")
    expect(html).toContain("Atlas")
    expect(html).toContain("Clear")
    expect(html).not.toContain("\u2014")
  })

  test("SearchResultRow renders title, agent, intent/status chips, age, and snippet and survives unknown legacy values", () => {
    setAgentRegistry([
      {
        id: "sage",
        name: "Sage",
        description: "Primary agent",
        keyPrefix: "cfx_sage",
        lastSeen: new Date().toISOString(),
        online: true,
      },
    ])
    const card: Card = {
      id: "card-1",
      schema_version: 1,
      created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
      events: [],
      source_agent: "sage",
      intent: "decide",
      title: "Northwind API quota decision",
      summary: "Approve quota increase before Monday.",
      urgency: "today",
      tags: ["infra"],
      status: "open",
      dedupe_key: "nw-quota",
      links: [],
      relates_to: [],
      relations: [],
      components: [],
      questions: [],
      responses: [],
      provenance: { basis: "Relay monitor", infoAge: new Date().toISOString() },
      history: [],
      history_summary: [],
      chat: [],
      attachments: [],
    }
    const hit: SearchHit = {
      card,
      matched_in: ["title", "summary"],
      snippet: "Approve quota increase before Monday.",
    }
    const html = withQueryClient(<SearchResultRow hit={hit} />)
    expect(html).toContain("Northwind API quota decision")
    expect(html).toContain("Sage")
    expect(html).toContain("Decide")
    expect(html).toContain("Open")
    expect(html).toContain("Approve quota increase before Monday.")
    expect(html).not.toContain("\u2014")

    // Legacy/unknown enum values and malformed date must never crash.
    const legacyHit: SearchHit = {
      card: {
        ...card,
        id: "card-legacy",
        intent: "legacy_intent" as Card["intent"],
        status: "legacy_state" as Card["status"],
        urgency: "legacy_urgency" as Card["urgency"],
        created_at: "not-a-date",
      },
      matched_in: [],
      snippet: "",
    }
    const legacyHtml = withQueryClient(<SearchResultRow hit={legacyHit} />)
    expect(legacyHtml).toContain("Northwind API quota decision")
    expect(legacyHtml).toContain("legacy_state")
    expect(legacyHtml).toContain("Note")
  })
})
