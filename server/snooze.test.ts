import { describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { groupInbox, isSnoozeOverdue } from "../src/lib/selectors"
import type { Card } from "../src/lib/types"

process.env.CONFUCIUS_DB_PATH = join(mkdtempSync(join(tmpdir(), "confucius-snooze-")), "test.db")
const service = await import("./service")

const owner = { role: "owner", agentId: "owner" } as Parameters<typeof service.pushCard>[0]

const payload = (title: string, dedupe_key: string) =>
  ({
    schema_version: 1, intent: "decide", title, summary: "s", source_agent: "dex", dedupe_key,
    urgency: "normal", tags: [], links: [], relates_to: [], relations: [], components: [], questions: [], attachments: [], provided: [],
  }) as Parameters<typeof service.pushCard>[1]

const DAY = 24 * 60 * 60 * 1000

describe("isSnoozeOverdue (selectors)", () => {
  const base = { status: "snoozed", snoozed_until: new Date(Date.now() - DAY).toISOString() } as Card
  test("past return time is overdue", () => expect(isSnoozeOverdue(base)).toBe(true))
  test("future return time is not", () =>
    expect(isSnoozeOverdue({ ...base, snoozed_until: new Date(Date.now() + DAY).toISOString() })).toBe(false))
  test("open cards are never overdue", () => expect(isSnoozeOverdue({ ...base, status: "open" })).toBe(false))
  test("groupInbox surfaces overdue snoozed as review, not snoozed", () => {
    const card = { ...base, id: "1", intent: "decide", urgency: "normal", created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as Card
    const g = groupInbox([card])
    expect(g.snoozed).toHaveLength(0)
    expect(g.review).toHaveLength(1)
  })
})

describe("returnOverdueSnoozed sweep", () => {
  test("overdue snoozed card returns to open on read; future snooze stays", () => {
    const overdue = service.pushCard(owner, payload("Overdue snooze", "test-overdue"))
    service.snooze(owner, overdue.id, new Date(Date.now() - 6 * DAY).toISOString(), "6d ago")

    const future = service.pushCard(owner, payload("Future snooze", "test-future"))
    service.snooze(owner, future.id, new Date(Date.now() + 2 * DAY).toISOString(), "in 2d")

    const cards = service.listCardsFor(owner, {})
    const back = cards.find((c) => c.id === overdue.id)!
    expect(back.status).toBe("open")
    expect(back.snoozed_until).toBeUndefined()
    expect(back.history.at(-1)?.note).toContain("Snooze ended")
    expect(cards.find((c) => c.id === future.id)!.status).toBe("snoozed")
    // Sweep is idempotent: second read changes nothing.
    expect(service.returnOverdueSnoozed()).toHaveLength(0)
  })
})
