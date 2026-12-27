import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "bun:test"
import { QueryClientProvider } from "@tanstack/react-query"
import { createQueryClient } from "@/lib/queries"
import type { Card, HistoryEntry } from "@/lib/types"
import { ActivityTimeline, getActivityVisual } from "./activity-timeline"

const LOCAL_NOW = new Date(2026, 11, 26, 15, 0, 0).getTime()

function renderTimeline(
  card: Pick<Card, "source_agent" | "history" | "history_summary" | "responses" | "chat" | "events">,
  props: { now?: number; defaultLimit?: number } = {},
) {
  const qc = createQueryClient()
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <ActivityTimeline card={card} now={props.now ?? LOCAL_NOW} defaultLimit={props.defaultLimit} />
    </QueryClientProvider>,
  )
}

describe("ActivityTimeline", () => {
  test("renders unified events, history, responses, chat, and upcoming group with relative + title timestamps", () => {
    const todayIso = new Date(2026, 11, 26, 13, 0, 0).toISOString()
    const yesterdayIso = new Date(2026, 11, 25, 10, 0, 0).toISOString()
    const futureStart = new Date(2026, 11, 29, 14, 0, 0).toISOString()
    const futureEnd = new Date(2026, 11, 29, 15, 30, 0).toISOString()

    const html = renderTimeline({
      source_agent: "sage",
      history_summary: ["Opened from Relay #412"],
      events: [
        {
          id: "ev-upcoming",
          card_id: "c-1",
          source_agent: "sage",
          title: "Northwind deployment window",
          start_at: futureStart,
          end_at: futureEnd,
          created_at: yesterdayIso,
          updated_at: yesterdayIso,
        },
      ],
      responses: [
        {
          id: "dec-1",
          round: 1,
          at: todayIso,
          optionId: "approve",
          optionLabel: "Approve window",
          delivery: "acked",
          attempts: 1,
          answers: [
            {
              questionId: "q1",
              prompt: "Approve Tuesday window?",
              optionId: "approve",
              optionLabel: "Approve window",
              displayLabel: "Approve window",
            },
          ],
        },
      ],
      chat: [
        {
          id: "m-1",
          at: todayIso,
          from: "orin",
          body: "Canary metrics look steady.",
        },
      ],
      history: [
        { at: yesterdayIso, who: "sage", kind: "created", note: "Card created from Relay #412" },
        { at: todayIso, who: "owner", kind: "responded", note: "Round 1: Approve window" },
        { at: todayIso, who: "system", kind: "delivered", note: "Sage fetched the decision" },
      ],
    })

    expect(html).toContain("Activity (5)")
    expect(html).toContain("Opened from Relay #412")
    expect(html).toContain("Upcoming")
    expect(html).toContain("Today")
    expect(html).toContain("Yesterday")
    expect(html).toContain("Northwind deployment window")
    expect(html).toContain("Responded: Approve window")
    expect(html).toContain("Approve Tuesday window?")
    expect(html).toContain("Canary metrics look steady.")
    expect(html).toContain("Sage fetched the decision")
    expect(html).toContain("<time ")
    expect(html).toContain("title=")
    // No em dashes in rendered UI copy
    expect(html).not.toContain("\u2014")
  })

  test("renders unknown legacy history kind safely via fallback icon without crashing", () => {
    const unknownKind = "mystery_legacy_event" as HistoryEntry["kind"]
    const visual = getActivityVisual({ kind: unknownKind })
    expect(visual.icon).toBeDefined()

    const html = renderTimeline({
      source_agent: "atlas",
      history_summary: [],
      events: [],
      responses: [],
      chat: [],
      history: [
        {
          at: new Date(2026, 11, 26, 12, 0, 0).toISOString(),
          who: "atlas",
          kind: unknownKind,
          note: "Legacy entry note",
        },
      ],
    })

    expect(html).toContain("Activity (1)")
    expect(html).toContain("Legacy entry note")
    expect(html).toContain("<svg")
  })

  test("shows latest 20 items by default and renders Show all N expand button for long timelines", () => {
    const history: HistoryEntry[] = Array.from({ length: 24 }, (_, idx) => ({
      at: new Date(2026, 11, 26, 10, idx, 0).toISOString(),
      who: "wren",
      kind: "updated",
      note: `Update #${idx + 1}`,
    }))

    const html = renderTimeline({
      source_agent: "wren",
      history_summary: [],
      events: [],
      responses: [],
      chat: [],
      history,
    })

    expect(html).toContain("Activity (24)")
    expect(html).toContain("Update #24")
    expect(html).toContain("Update #5")
    expect(html).not.toContain("Update #4<")
    expect(html).toContain("Show all 24")
  })
})
