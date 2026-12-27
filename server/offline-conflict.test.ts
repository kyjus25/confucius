import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { ApiError, errorResponse } from "./errors"
import { resetDbForTest } from "./db"
import { validateOptionalBaseUpdatedAt } from "./validate"
import * as service from "./service"
import type { Card } from "../src/lib/types"

const prevDbPath = process.env.CONFUCIUS_DB_PATH

beforeAll(() => {
  resetDbForTest()
  process.env.CONFUCIUS_DB_PATH = ":memory:"
})

afterAll(() => {
  resetDbForTest()
  if (prevDbPath === undefined) delete process.env.CONFUCIUS_DB_PATH
  else process.env.CONFUCIUS_DB_PATH = prevDbPath
})

const owner = { role: "owner", agentId: "owner" } as Parameters<typeof service.pushCard>[0]

function makeDecideCard(dedupeKey: string) {
  return service.pushCard(owner, {
    schema_version: 1,
    intent: "decide",
    title: "Northwind release hold",
    summary: "All tests green.",
    source_agent: "sage",
    dedupe_key: dedupeKey,
    urgency: "today",
    tags: [],
    links: [],
    relates_to: [],
    relations: [],
    components: [],
    questions: [
      {
        id: "q1",
        prompt: "Release now?",
        options: [
          { id: "yes", label: "Ship now", recommended: true },
          { id: "no", label: "Hold" },
        ],
      },
    ],
    attachments: [],
    provided: [],
  } as Parameters<typeof service.pushCard>[1])
}

function catchApiError(fn: () => unknown): ApiError {
  try {
    fn()
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError)
    return err as ApiError
  }
  throw new Error("Expected ApiError")
}

describe("validateOptionalBaseUpdatedAt", () => {
  test("accepts omitted/null or trimmed non-empty string, rejects empty or non-string", () => {
    expect(validateOptionalBaseUpdatedAt({})).toBeUndefined()
    expect(validateOptionalBaseUpdatedAt({ base_updated_at: null })).toBeUndefined()
    expect(validateOptionalBaseUpdatedAt({ base_updated_at: " 2026-12-26T10:00:00.000Z " })).toBe(
      "2026-12-26T10:00:00.000Z",
    )
    expect(catchApiError(() => validateOptionalBaseUpdatedAt({ base_updated_at: "   " })).status).toBe(400)
    expect(catchApiError(() => validateOptionalBaseUpdatedAt({ base_updated_at: 123 })).status).toBe(400)
  })
})

describe("server base_updated_at conflict checks", () => {
  test("respond succeeds when base_updated_at matches and remains backward compatible when omitted", () => {
    const c1 = makeDecideCard("offline-match-1")
    const answered = service.respond(
      owner,
      c1.id,
      [{ questionId: "q1", optionId: "yes", optionLabel: "Ship now" }],
      c1.updated_at,
    )
    expect(answered.status).toBe("responded")

    const c2 = makeDecideCard("offline-legacy-2")
    const legacy = service.respond(owner, c2.id, [{ questionId: "q1", optionId: "no", optionLabel: "Hold" }])
    expect(legacy.status).toBe("responded")
  })

  test("respond with stale base_updated_at returns 409 with current open card", async () => {
    const card = makeDecideCard("offline-stale-1")
    const originalUpdatedAt = card.updated_at

    await new Promise((r) => setTimeout(r, 5))
    const patched = service.patchCard(owner, card.id, { summary: "Updated while offline." })
    expect(patched.updated_at).not.toBe(originalUpdatedAt)

    const err = catchApiError(() =>
      service.respond(
        owner,
        card.id,
        [{ questionId: "q1", optionId: "yes", optionLabel: "Ship now" }],
        originalUpdatedAt,
      ),
    )
    expect(err.status).toBe(409)
    expect(err.data?.code).toBe("stale")
    expect((err.data?.card as Card).updated_at).toBe(patched.updated_at)

    const res = errorResponse(err)
    expect(res.status).toBe(409)
    const body = (await res.json()) as { error: string; code: string; card: Card }
    expect(body.code).toBe("stale")
    expect(body.card.id).toBe(card.id)
  })

  test("double-replay respond with original base_updated_at returns 409 already_responded with current card", () => {
    const card = makeDecideCard("offline-double-replay")
    const originalUpdatedAt = card.updated_at

    const first = service.respond(
      owner,
      card.id,
      [{ questionId: "q1", optionId: "yes", optionLabel: "Ship now" }],
      originalUpdatedAt,
    )
    expect(first.status).toBe("responded")

    const err = catchApiError(() =>
      service.respond(
        owner,
        card.id,
        [{ questionId: "q1", optionId: "yes", optionLabel: "Ship now" }],
        originalUpdatedAt,
      ),
    )
    expect(err.status).toBe(409)
    expect(err.data?.code).toBe("already_responded")
    const current = err.data?.card as Card
    expect(current.status).toBe("responded")
    expect(current.responses).toHaveLength(1)
  })

  test("dismiss returns 409 with current card on mismatch or when already dismissed/frozen", async () => {
    const card = makeDecideCard("offline-dismiss-1")
    const baseUpdatedAt = card.updated_at

    await new Promise((r) => setTimeout(r, 5))
    service.patchCard(owner, card.id, { summary: "Agent refreshed details." })

    const staleErr = catchApiError(() => service.dismiss(owner, card.id, "Not relevant", baseUpdatedAt))
    expect(staleErr.status).toBe(409)
    expect(staleErr.data?.code).toBe("stale")
    expect((staleErr.data?.card as Card).id).toBe(card.id)

    // Dismissing with current version succeeds; a duplicate dismiss returns 409 frozen with current card.
    const latest = service.getCardFor(owner, card.id)
    const dismissed = service.dismiss(owner, card.id, "Not relevant", latest.updated_at)
    expect(dismissed.status).toBe("dismissed")

    const dupErr = catchApiError(() => service.dismiss(owner, card.id, "Not relevant", latest.updated_at))
    expect(dupErr.status).toBe(409)
    expect(dupErr.data?.code).toBe("frozen")
    expect((dupErr.data?.card as Card).status).toBe("dismissed")
  })

  test("snooze rejects mismatched base_updated_at with 409 and current card", async () => {
    const card = makeDecideCard("offline-snooze-1")
    const baseUpdatedAt = card.updated_at

    await new Promise((r) => setTimeout(r, 5))
    service.patchCard(owner, card.id, { summary: "Updated summary." })

    const err = catchApiError(() =>
      service.snooze(owner, card.id, "2026-12-27T08:00:00.000Z", "until tomorrow", baseUpdatedAt),
    )
    expect(err.status).toBe(409)
    expect(err.data?.code).toBe("stale")
    expect((err.data?.card as Card).id).toBe(card.id)
  })
})
