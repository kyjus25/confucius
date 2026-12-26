import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Block } from "../src/lib/types"
import type { Principal } from "./db"

const tempDir = mkdtempSync(join(tmpdir(), "confucius-block-sub-"))
const prevDbPath = process.env.CONFUCIUS_DB_PATH
const prevDataDir = process.env.DATA_DIR

const g = globalThis as typeof globalThis & {
  __confuciusDb?: { close?: () => void }
  __confuciusMigrated?: boolean
  __confuciusMigratedVersion?: number
}
g.__confuciusDb?.close?.()
delete g.__confuciusDb
delete g.__confuciusMigrated
delete g.__confuciusMigratedVersion

process.env.CONFUCIUS_DB_PATH = join(tempDir, "test.db")
process.env.DATA_DIR = tempDir

const db = await import("./db")
const store = await import("./store")
const service = await import("./service")
const events = await import("./events")
const validate = await import("./validate")
const cardsSubmitHandler = (await import("./routes/api/cards/[id]/blocks/[blockId]/submit.post")).default
const ticketsSubmitHandler = (await import("./routes/api/tickets/[id]/blocks/[blockId]/submit.post")).default

const owner: Principal = { id: "owner", name: "Alex Rivers", role: "owner", agentId: "owner" }
let sagePrincipal: Principal
let ownerToken = ""

beforeEach(() => {
  db.wipeEverything()
  const setup = db.completeSetup({
    firstName: "Alex",
    lastName: "Rivers",
    agents: [{ name: "Sage", description: "Primary agent", wakeUrl: "https://receiver.example/wake", wakeToken: "cfw_sage_test" }],
  })
  ownerToken = setup.ownerToken
  sagePrincipal = { id: "sage", name: "Sage", role: "agent", agentId: "sage" }
})

afterAll(() => {
  g.__confuciusDb?.close?.()
  delete g.__confuciusDb
  delete g.__confuciusMigrated
  delete g.__confuciusMigratedVersion
  if (prevDbPath === undefined) delete process.env.CONFUCIUS_DB_PATH
  else process.env.CONFUCIUS_DB_PATH = prevDbPath
  if (prevDataDir === undefined) delete process.env.DATA_DIR
  else process.env.DATA_DIR = prevDataDir
  rmSync(tempDir, { recursive: true, force: true })
})

function pushInteractiveCard(components: Block[], dedupeKey = "northwind-rollout") {
  return service.pushCard(
    sagePrincipal,
    validate.validatePush({
      dedupe_key: dedupeKey,
      intent: "act",
      urgency: "today",
      title: "Northwind v2.4 rollout",
      summary: "Confirm the deploy window and handoff details.",
      components,
    }),
  )
}

const samplePoll: Block = {
  type: "poll",
  id: "deploy-window",
  question: "When should Sage promote Northwind v2.4?",
  options: [
    { id: "tonight", label: "Tonight at 8 PM", detail: "Low traffic" },
    { id: "tomorrow", label: "Tomorrow at 9 AM", detail: "Full team online" },
  ],
}

const lockedPoll: Block = {
  type: "poll",
  id: "final-signoff",
  question: "Approve final release tag?",
  options: [
    { id: "yes", label: "Approve" },
    { id: "hold", label: "Hold" },
  ],
  allow_change: false,
}

const sampleForm: Block = {
  type: "form",
  id: "handoff-details",
  title: "Handoff details",
  fields: [
    { id: "date", label: "Target date", type: "date", required: true },
    { id: "region", label: "Region", type: "select", required: true, options: ["us-east", "eu-central"] },
    { id: "note", label: "Note", type: "text", maxLength: 100 },
  ],
}

describe("block_submissions migration and persistence", () => {
  test("DB_SCHEMA_VERSION is 7+ and migration creates block_submissions table with composite PK", () => {
    expect(db.DB_SCHEMA_VERSION).toBeGreaterThanOrEqual(7)
    const conn = db.ensureMigrated()
    const cols = conn.prepare("PRAGMA table_info(block_submissions)").all() as { name: string; pk: number }[]
    expect(cols.map((c) => c.name)).toEqual(["card_id", "block_id", "kind", "payload", "created_at", "updated_at"])
    expect(cols.filter((c) => c.pk > 0).map((c) => c.name)).toEqual(["card_id", "block_id"])

    // Simulating an older v6 DB missing block_submissions upgrades cleanly via ensureMigrated.
    conn.exec("DROP TABLE block_submissions")
    conn.prepare("UPDATE meta SET value = '6' WHERE key = 'schema_version'").run()
    g.__confuciusMigrated = false
    g.__confuciusMigratedVersion = 6
    const upgraded = db.ensureMigrated()
    const upgradedCols = upgraded.prepare("PRAGMA table_info(block_submissions)").all() as { name: string }[]
    expect(upgradedCols.map((c) => c.name)).toContain("block_id")
    const versionRow = upgraded.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string }
    expect(versionRow.value).toBe(String(db.DB_SCHEMA_VERSION))
  })

  test("agent re-push and patch of components never wipe stored block_submissions", () => {
    const card = pushInteractiveCard([samplePoll, sampleForm])
    service.submitBlock(owner, card.id, "deploy-window", { optionId: "tonight" })
    service.submitBlock(owner, card.id, "handoff-details", {
      answers: { date: "2026-12-28", region: "us-east", note: "Watch latency" },
    })

    // Agent re-pushes card with updated components (same dedupe_key, same block ids)
    const repushed = pushInteractiveCard([
      { ...samplePoll, question: "Updated: when should Sage promote Northwind v2.4?" },
      sampleForm,
    ])
    expect(repushed.id).toBe(card.id)
    expect(repushed.block_submissions).toHaveLength(2)
    expect(repushed.block_submissions?.find((s) => s.block_id === "deploy-window")).toMatchObject({
      block_id: "deploy-window",
      kind: "poll",
      payload: { optionId: "tonight", optionLabel: "Tonight at 8 PM" },
    })

    // Agent patches card via patchCard (which calls persistCard)
    const patched = service.patchCard(sagePrincipal, card.id, {
      title: "Northwind v2.4 rollout (updated)",
      change_note: "Renamed",
    })
    expect(patched.block_submissions).toHaveLength(2)
    expect(patched.block_submissions?.find((s) => s.block_id === "handoff-details")).toMatchObject({
      block_id: "handoff-details",
      kind: "form",
      payload: { answers: { date: "2026-12-28", region: "us-east", note: "Watch latency" } },
    })
  })

  test("deleteAllCards (reset) and wipeEverything clear block_submissions", () => {
    const card = pushInteractiveCard([samplePoll])
    service.submitBlock(owner, card.id, "deploy-window", { optionId: "tonight" })
    const count = () =>
      (db.ensureMigrated().prepare("SELECT COUNT(*) AS n FROM block_submissions").get() as { n: number }).n
    expect(count()).toBe(1)

    store.deleteAllCards()
    expect(count()).toBe(0)

    const card2 = pushInteractiveCard([samplePoll], "northwind-rollout-2")
    service.submitBlock(owner, card2.id, "deploy-window", { optionId: "tomorrow" })
    expect(count()).toBe(1)

    db.wipeEverything()
    expect(count()).toBe(0)
  })
})

describe("submitBlock service rules, SSE, and wake events", () => {
  test("poll submit records vote, replaces on re-submit, emits SSE card.updated, and wakes with confucius.poll", async () => {
    const card = pushInteractiveCard([samplePoll])
    const sseFrames: string[] = []
    const unsub = events.subscribeLive(owner, (frame) => sseFrames.push(frame))

    let resolveWake!: (body: Record<string, unknown>) => void
    const wakePromise = new Promise<Record<string, unknown>>((resolve) => {
      resolveWake = resolve
    })
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async (_url: unknown, init?: RequestInit) => {
      resolveWake(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>)
      return new Response("ok", { status: 200 })
    }) as unknown as typeof fetch)

    try {
      const updated = service.submitBlock(owner, card.id, "deploy-window", { optionId: "tonight" })
      expect(updated.block_submissions).toHaveLength(1)
      expect(updated.block_submissions?.[0]).toMatchObject({
        block_id: "deploy-window",
        kind: "poll",
        payload: { optionId: "tonight", optionLabel: "Tonight at 8 PM" },
      })
      expect(updated.history.at(-1)).toMatchObject({
        who: "owner",
        kind: "responded",
      })
      expect(updated.history.at(-1)?.note).toContain("Tonight at 8 PM")
      expect(sseFrames.some((f) => f.includes("event: card.updated"))).toBe(true)

      const wakeBody = await wakePromise
      expect(wakeBody.type).toBe("confucius.poll")
      expect(wakeBody.card_id).toBe(card.id)
      expect(wakeBody.block_id).toBe("deploy-window")
      expect(wakeBody.source_agent).toBe("sage")

      // Re-submit replaces previous vote cleanly (allow_change defaults to true)
      const changed = service.submitBlock(owner, card.id, "deploy-window", { optionId: "tomorrow" })
      expect(changed.block_submissions).toHaveLength(1)
      expect(changed.block_submissions?.[0]).toMatchObject({
        block_id: "deploy-window",
        kind: "poll",
        payload: { optionId: "tomorrow", optionLabel: "Tomorrow at 9 AM" },
      })
    } finally {
      unsub()
      fetchSpy.mockRestore()
    }
  })

  test("poll with allow_change=false rejects second submit with 409", () => {
    const card = pushInteractiveCard([lockedPoll])
    service.submitBlock(owner, card.id, "final-signoff", { optionId: "yes" })

    let err: any
    try {
      service.submitBlock(owner, card.id, "final-signoff", { optionId: "hold" })
    } catch (e) {
      err = e
    }
    expect(err?.status).toBe(409)
    expect(err?.message).toMatch(/does not allow changing/i)
  })

  test("form submit validates fields, replaces on re-submit, works inside accordion, and wakes with confucius.form", async () => {
    const card = pushInteractiveCard([
      {
        type: "accordion",
        items: [{ title: "Handoff", blocks: [sampleForm] }],
      },
    ])

    let resolveWake!: (body: Record<string, unknown>) => void
    const wakePromise = new Promise<Record<string, unknown>>((resolve) => {
      resolveWake = resolve
    })
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async (_url: unknown, init?: RequestInit) => {
      resolveWake(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>)
      return new Response("ok", { status: 200 })
    }) as unknown as typeof fetch)

    try {
      const submitted = service.submitBlock(owner, card.id, "handoff-details", {
        answers: { date: "2026-12-28", region: "us-east", note: "First pass" },
      })
      expect(submitted.block_submissions).toHaveLength(1)
      expect(submitted.block_submissions?.[0]).toMatchObject({
        block_id: "handoff-details",
        kind: "form",
        payload: { answers: { date: "2026-12-28", region: "us-east", note: "First pass" } },
      })

      const wakeBody = await wakePromise
      expect(wakeBody.type).toBe("confucius.form")
      expect(wakeBody.card_id).toBe(card.id)
      expect(wakeBody.block_id).toBe("handoff-details")

      // Re-submit replaces answers idempotently
      const updated = service.submitBlock(owner, card.id, "handoff-details", {
        answers: { date: "2026-12-29", region: "eu-central" },
      })
      expect(updated.block_submissions).toHaveLength(1)
      expect(updated.block_submissions?.[0]).toMatchObject({
        block_id: "handoff-details",
        kind: "form",
        payload: { answers: { date: "2026-12-29", region: "eu-central" } },
      })
    } finally {
      fetchSpy.mockRestore()
    }
  })

  test("enforces owner-only (403), not frozen (409), block existence (404), and field validation (400)", () => {
    const card = pushInteractiveCard([samplePoll, sampleForm])

    // Agent cannot submit
    try {
      service.submitBlock(sagePrincipal, card.id, "deploy-window", { optionId: "tonight" })
      throw new Error("expected 403")
    } catch (e: any) {
      expect(e.status).toBe(403)
    }

    // Unknown block id
    try {
      service.submitBlock(owner, card.id, "nonexistent", { optionId: "tonight" })
      throw new Error("expected 404")
    } catch (e: any) {
      expect(e.status).toBe(404)
    }

    // Bad option id
    try {
      service.submitBlock(owner, card.id, "deploy-window", { optionId: "bad" })
      throw new Error("expected 400")
    } catch (e: any) {
      expect(e.status).toBe(400)
    }

    // Missing required form field
    try {
      service.submitBlock(owner, card.id, "handoff-details", { answers: { region: "us-east" } })
      throw new Error("expected 400")
    } catch (e: any) {
      expect(e.status).toBe(400)
    }

    // Frozen card returns 409
    service.resolveCard(sagePrincipal, card.id, "Finished")
    try {
      service.submitBlock(owner, card.id, "deploy-window", { optionId: "tonight" })
      throw new Error("expected 409")
    } catch (e: any) {
      expect(e.status).toBe(409)
    }
  })

  test("cards and tickets submit route handlers work identically over HTTP", async () => {
    const card = pushInteractiveCard([samplePoll, sampleForm])
    const callRoute = (handler: typeof cardsSubmitHandler, blockId: string, body: Record<string, unknown>) =>
      handler({
        req: new Request(`http://localhost/api/cards/${card.id}/blocks/${blockId}/submit`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify(body),
        }),
        context: { params: { id: card.id, blockId } },
      } as any) as Promise<Response>

    const pollRes = await callRoute(cardsSubmitHandler, "deploy-window", { optionId: "tonight" })
    expect(pollRes.status).toBe(200)
    const pollCard = (await pollRes.json()) as { block_submissions?: unknown[] }
    expect(pollCard.block_submissions).toHaveLength(1)

    const formRes = await callRoute(ticketsSubmitHandler, "handoff-details", {
      answers: { date: "2026-12-28", region: "eu-central" },
    })
    expect(formRes.status).toBe(200)
    const formCard = (await formRes.json()) as { block_submissions?: unknown[] }
    expect(formCard.block_submissions).toHaveLength(2)
  })
})
