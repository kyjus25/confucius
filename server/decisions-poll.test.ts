import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

process.env.CONFUCIUS_DB_PATH = join(mkdtempSync(join(tmpdir(), "confucius-decisions-poll-")), "test.db")
const service = await import("./service")
const store = await import("./store")

const owner = { role: "owner", agentId: "owner" } as Parameters<typeof service.pushCard>[0]

const payload = (title: string, dedupe_key: string) =>
  ({
    schema_version: 1, intent: "decide", title, summary: "s", source_agent: "poller", dedupe_key,
    urgency: "normal", tags: [], links: [], relates_to: [], relations: [], components: [], questions: [], attachments: [], provided: [],
  }) as Parameters<typeof service.pushCard>[1]

function decidedAt(title: string, at: string) {
  const card = service.pushCard(owner, payload(title, title))
  store.persistCard({
    ...card,
    responses: [{ id: `resp-${title}`, round: 1, at, answers: [], delivery: "recorded", attempts: 1 }],
  })
}

const poll = (since: string) => service.pollDecisionsFor(owner, since, "poller").map((r) => r.card_title)

describe("decision polling `since`", () => {
  const prevTz = process.env.TZ
  beforeAll(() => {
    decidedAt("before", "2026-03-10T09:59:59.999Z")
    decidedAt("same-second", "2026-03-10T10:00:00.250Z")
    decidedAt("after", "2026-03-10T10:30:00.000Z")
  })
  afterAll(() => {
    if (prevTz === undefined) delete process.env.TZ
    else process.env.TZ = prevTz
  })

  test.each([
    ["UTC with milliseconds", "2026-03-10T10:00:00.000Z"],
    ["UTC without milliseconds", "2026-03-10T10:00:00Z"],
    ["offset ahead of UTC", "2026-03-10T12:00:00+02:00"],
    ["offset behind UTC, previous day", "2026-03-09T23:00:00-11:00"],
  ])("%s returns the same decisions", (_label, since) => {
    expect(poll(since)).toEqual(["same-second", "after"])
  })

  test("a time without a zone is read as UTC, whatever zone the server runs in", () => {
    process.env.TZ = "America/New_York"
    expect(new Date("2026-03-10T10:00:00").toISOString()).toBe("2026-03-10T14:00:00.000Z")
    expect(poll("2026-03-10T10:00:00")).toEqual(["same-second", "after"])
  })

  test("the boundary is exclusive, so polling from the last decision's time does not repeat it", () => {
    expect(poll("2026-03-10T10:00:00.250Z")).toEqual(["after"])
    expect(poll("2026-03-10T12:00:00.250+02:00")).toEqual(["after"])
  })
})
