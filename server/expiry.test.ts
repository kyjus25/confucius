import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { resetDbForTest } from "./db"
import * as service from "./service"
import * as events from "./events"

const origDbPath = process.env.CONFUCIUS_DB_PATH

beforeAll(() => {
  process.env.CONFUCIUS_DB_PATH = ":memory:"
  resetDbForTest()
})

afterAll(() => {
  resetDbForTest()
  if (origDbPath === undefined) delete process.env.CONFUCIUS_DB_PATH
  else process.env.CONFUCIUS_DB_PATH = origDbPath
})

const owner = { role: "owner", agentId: "owner" } as Parameters<typeof service.pushCard>[0]
const DAY = 24 * 60 * 60 * 1000
const HOUR = 60 * 60 * 1000

const payload = (title: string, dedupe_key: string, extra: Record<string, unknown> = {}) =>
  ({
    schema_version: 1,
    intent: "decide",
    title,
    summary: "Vendor hold expires soon.",
    source_agent: "sage",
    dedupe_key,
    urgency: "normal",
    tags: [],
    links: [],
    relates_to: [],
    relations: [],
    components: [],
    questions: [
      {
        id: "q1",
        prompt: "Renew?",
        options: [
          { id: "yes", label: "Renew" },
          { id: "no", label: "Skip" },
        ],
      },
    ],
    attachments: [],
    provided: Object.keys(extra),
    ...extra,
  }) as Parameters<typeof service.pushCard>[1]

describe("markExpiredCards sweep and expiry lifecycle", () => {
  test("marks newly expired open card once with system history entry, keeps status open, and emits card.updated once", () => {
    const pastIso = new Date(Date.now() - 2 * HOUR).toISOString()
    const card = service.pushCard(owner, payload("Expired offer", "exp-mark-once", { expires_at: pastIso }))

    const frames: string[] = []
    const unsub = events.subscribeLive(owner, (frame) => frames.push(frame))
    try {
      const list1 = service.listCardsFor(owner, {})
      const found1 = list1.find((c) => c.id === card.id)!
      expect(found1.status).toBe("open")
      const expEntries1 = found1.history.filter((h) => h.who === "system" && h.kind === "expired")
      expect(expEntries1).toHaveLength(1)
      expect(expEntries1[0].note).toBe(service.EXPIRED_HISTORY_NOTE)
      expect(frames.some((f) => f.includes("event: card.updated") && f.includes(card.id))).toBe(true)

      // Subsequent list/get reads must not duplicate history or spam SSE.
      frames.length = 0
      const list2 = service.listCardsFor(owner, {})
      const fetched = service.getCardFor(owner, card.id)
      expect(list2.find((c) => c.id === card.id)!.history.filter((h) => h.kind === "expired")).toHaveLength(1)
      expect(fetched.history.filter((h) => h.kind === "expired")).toHaveLength(1)
      expect(frames).toHaveLength(0)
      expect(service.markExpiredCards()).toHaveLength(0)
    } finally {
      unsub()
    }
  })

  test("never auto-clears or touches frozen or responded cards", () => {
    const pastIso = new Date(Date.now() - DAY).toISOString()

    const responded = service.pushCard(owner, payload("Responded card", "exp-responded", { expires_at: pastIso }))
    service.respond(owner, responded.id, [{ questionId: "q1", optionId: "yes", optionLabel: "Renew" }])

    const dismissed = service.pushCard(owner, payload("Dismissed card", "exp-dismissed", { expires_at: pastIso }))
    service.dismiss(owner, dismissed.id, "Not needed")

    const resolved = service.pushCard(owner, payload("Resolved card", "exp-resolved", { expires_at: pastIso }))
    service.resolveCard(owner, resolved.id, "Handled")

    const withdrawn = service.pushCard(owner, payload("Withdrawn card", "exp-withdrawn", { expires_at: pastIso }))
    service.withdrawCard(owner, withdrawn.id, "Cancelled")

    const marked = service.markExpiredCards()
    expect(marked.map((c) => c.id)).not.toContain(responded.id)
    expect(marked.map((c) => c.id)).not.toContain(dismissed.id)
    expect(marked.map((c) => c.id)).not.toContain(resolved.id)
    expect(marked.map((c) => c.id)).not.toContain(withdrawn.id)

    for (const id of [responded.id, dismissed.id, resolved.id, withdrawn.id]) {
      const c = service.getCardFor(owner, id)
      expect(c.history.filter((h) => h.kind === "expired")).toHaveLength(0)
    }
  })

  test("patchCard with expires_at: null clears expiry, and a new lapsed window marks once again", () => {
    const t0 = Date.now()
    const firstExp = new Date(t0 - 4 * HOUR).toISOString()
    const card = service.pushCard(owner, payload("Renewable window", "exp-patch-clear", { expires_at: firstExp }))

    expect(service.markExpiredCards(t0).map((c) => c.id)).toContain(card.id)
    expect(service.getCardFor(owner, card.id).history.filter((h) => h.kind === "expired")).toHaveLength(1)

    // Clear with null.
    const cleared = service.patchCard(owner, card.id, { expires_at: null })
    expect(cleared.expires_at).toBeUndefined()
    expect(service.markExpiredCards(t0 + HOUR)).toHaveLength(0)

    // Set a new future window; not expired yet, then marks once after it lapses.
    const secondExp = new Date(t0 + 2 * DAY).toISOString()
    const extended = service.patchCard(owner, card.id, { expires_at: secondExp })
    expect(extended.expires_at).toBe(secondExp)
    expect(service.markExpiredCards(t0 + DAY)).toHaveLength(0)

    const markedAgain = service.markExpiredCards(t0 + 3 * DAY)
    expect(markedAgain.map((c) => c.id)).toContain(card.id)
    expect(service.getCardFor(owner, card.id).history.filter((h) => h.kind === "expired")).toHaveLength(2)
    // Idempotent after marking the second window.
    expect(service.markExpiredCards(t0 + 4 * DAY)).toHaveLength(0)
  })

  test("expiry does not freeze card: owner can still snooze, respond, or dismiss", () => {
    const pastIso = new Date(Date.now() - 3 * HOUR).toISOString()

    const toSnooze = service.pushCard(owner, payload("Can snooze", "exp-act-snooze", { expires_at: pastIso }))
    service.listCardsFor(owner, {})
    const snoozed = service.snooze(owner, toSnooze.id, new Date(Date.now() + DAY).toISOString(), "tomorrow")
    expect(snoozed.status).toBe("snoozed")

    const toRespond = service.pushCard(owner, payload("Can respond", "exp-act-respond", { expires_at: pastIso }))
    service.listCardsFor(owner, {})
    const answered = service.respond(owner, toRespond.id, [{ questionId: "q1", optionId: "yes", optionLabel: "Renew" }])
    expect(answered.status).toBe("responded")

    const toDismiss = service.pushCard(owner, payload("Can dismiss", "exp-act-dismiss", { expires_at: pastIso }))
    service.listCardsFor(owner, {})
    const dismissed = service.dismiss(owner, toDismiss.id, "Missed the window")
    expect(dismissed.status).toBe("dismissed")
  })
})
