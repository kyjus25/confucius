import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const tempDir = mkdtempSync(join(tmpdir(), "confucius-cross-read-"))
const prevDbPath = process.env.CONFUCIUS_DB_PATH
const prevDataDir = process.env.DATA_DIR
const prevSeedDemo = process.env.CONFUCIUS_SEED_DEMO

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
process.env.CONFUCIUS_SEED_DEMO = "0"

const db = await import("./db")
const events = await import("./events")
const service = await import("./service")
const validate = await import("./validate")

// Read route handlers
const cardsListHandler = (await import("./routes/api/cards/index.get")).default
const cardGetHandler = (await import("./routes/api/cards/[id]/index.get")).default
const ticketsListHandler = (await import("./routes/api/tickets/index.get")).default
const ticketGetHandler = (await import("./routes/api/tickets/[id]/index.get")).default
const decisionsListHandler = (await import("./routes/api/decisions/index.get")).default
const dashboardGetHandler = (await import("./routes/api/dashboard.get")).default
const searchGetHandler = (await import("./routes/api/search.get")).default
const calendarListHandler = (await import("./routes/api/calendar-events/index.get")).default
const calendarGetHandler = (await import("./routes/api/calendar-events/[id]/index.get")).default
const attachmentsListHandler = (await import("./routes/api/attachments/index.get")).default
const attachmentDownloadHandler = (await import("./routes/api/attachments/[id]/index.get")).default
const attachmentPreviewHandler = (await import("./routes/api/attachments/[id]/preview.get")).default
const sseEventsHandler = (await import("./routes/api/events.get")).default

// Write route handlers
const cardsPostHandler = (await import("./routes/api/cards/index.post")).default
const cardPatchHandler = (await import("./routes/api/cards/[id]/index.patch")).default
const ticketPatchHandler = (await import("./routes/api/tickets/[id]/index.patch")).default
const cardDoneHandler = (await import("./routes/api/cards/[id]/done.post")).default
const cardResolveHandler = (await import("./routes/api/cards/[id]/resolve.post")).default
const cardWithdrawHandler = (await import("./routes/api/cards/[id]/withdraw.post")).default
const cardQuestionsHandler = (await import("./routes/api/cards/[id]/questions.post")).default
const cardRetryDeliveryHandler = (await import("./routes/api/cards/[id]/delivery/retry.post")).default
const cardAttachmentsPostHandler = (await import("./routes/api/cards/[id]/attachments.post")).default
const standaloneAttachmentsPostHandler = (await import("./routes/api/attachments/index.post")).default
const cardChatHandler = (await import("./routes/api/cards/[id]/chat.post")).default
const cardDecideHandler = (await import("./routes/api/cards/[id]/decide.post")).default
const cardDismissHandler = (await import("./routes/api/cards/[id]/dismiss.post")).default
const cardSnoozeHandler = (await import("./routes/api/cards/[id]/snooze.post")).default
const cardUnsnoozeHandler = (await import("./routes/api/cards/[id]/unsnooze.post")).default
const cardAcknowledgeHandler = (await import("./routes/api/cards/[id]/acknowledge.post")).default
const cardStatusCheckHandler = (await import("./routes/api/cards/[id]/status-check.post")).default
const cardBlockSubmitHandler = (await import("./routes/api/cards/[id]/blocks/[blockId]/submit.post")).default
const decisionAckHandler = (await import("./routes/api/decisions/[id]/ack.post")).default
const calendarPostHandler = (await import("./routes/api/calendar-events/index.post")).default
const calendarPatchHandler = (await import("./routes/api/calendar-events/[id]/index.patch")).default
const calendarDeleteHandler = (await import("./routes/api/calendar-events/[id]/index.delete")).default

function reqEvent(
  url: string,
  opts?: {
    method?: string
    token?: string
    body?: unknown
    formData?: FormData
    params?: Record<string, string>
  },
) {
  const headers: Record<string, string> = {}
  if (opts?.token) headers.authorization = `Bearer ${opts.token}`
  let body: BodyInit | undefined
  if (opts?.formData) {
    body = opts.formData
  } else if (opts?.body !== undefined) {
    headers["content-type"] = "application/json"
    body = JSON.stringify(opts.body)
  }
  return {
    req: new Request(url, {
      method: opts?.method ?? "GET",
      headers,
      body,
    }),
    context: opts?.params ? { params: opts.params } : undefined,
  } as any
}

function setupAgents() {
  const setup = db.completeSetup({
    firstName: "Alex",
    lastName: "Rivers",
    agents: [{ name: "Sage" }, { name: "Atlas" }],
  })
  const sage = setup.agents.find((a) => a.id === "sage")!
  const atlas = setup.agents.find((a) => a.id === "atlas")!
  return {
    ownerToken: setup.ownerToken,
    ownerPrincipal: db.meForKey(setup.ownerToken)!,
    sageToken: sage.token,
    sagePrincipal: db.meForKey(sage.token)!,
    atlasToken: atlas.token,
    atlasPrincipal: db.meForKey(atlas.token)!,
  }
}

function makeUploadForm(filename: string, contents: string, cardId?: string): FormData {
  const fd = new FormData()
  fd.append("file", new File([contents], filename, { type: "text/plain" }))
  if (cardId) fd.append("card_id", cardId)
  return fd
}

beforeEach(() => {
  db.wipeEverything()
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
  if (prevSeedDemo === undefined) delete process.env.CONFUCIUS_SEED_DEMO
  else process.env.CONFUCIUS_SEED_DEMO = prevSeedDemo
  rmSync(tempDir, { recursive: true, force: true })
})

describe("cross-agent read-only access (issue #26)", () => {
  test("any authenticated agent can read all cards, card details (with owner decision/timestamps), decisions, dashboard, search, calendar events, and attachments", async () => {
    const { ownerPrincipal, sagePrincipal, sageToken, atlasPrincipal, atlasToken } = setupAgents()

    const sageDecide = service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "sage-release",
        intent: "decide",
        title: "Release window",
        summary: "Ready to promote Northwind v2.4.",
        tags: ["release"],
        components: [
          {
            type: "poll",
            id: "deploy-slot",
            question: "Preferred deploy slot?",
            options: [
              { id: "tonight", label: "Tonight" },
              { id: "tomorrow", label: "Tomorrow" },
            ],
          },
        ],
        questions: [
          {
            id: "q-ship",
            prompt: "Promote v2.4?",
            options: [
              { id: "go", label: "Promote now", recommended: true },
              { id: "hold", label: "Hold" },
            ],
          },
        ],
      }),
    )
    const sageTrack = service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "sage-uptime",
        intent: "track",
        title: "API uptime",
        summary: "99.98% over the past 30 days.",
        tags: ["ops"],
      }),
    )
    const atlasDecide = service.pushCard(
      atlasPrincipal,
      validate.validatePush({
        dedupe_key: "atlas-audit",
        intent: "decide",
        title: "Auth review",
        summary: "Token rotation check passed.",
        tags: ["security"],
        questions: [
          {
            id: "q-signoff",
            prompt: "Approve rotation?",
            options: [{ id: "approve", label: "Approve" }],
          },
        ],
      }),
    )

    // Owner responds to both Sage's and Atlas's decide cards and votes on Sage's poll block.
    const sageResponded = service.respond(ownerPrincipal, sageDecide.id, [
      { questionId: "q-ship", prompt: "Promote v2.4?", optionId: "go", optionLabel: "Promote now" },
    ])
    service.submitBlock(ownerPrincipal, sageDecide.id, "deploy-slot", { optionId: "tonight" })
    const atlasResponded = service.respond(ownerPrincipal, atlasDecide.id, [
      { questionId: "q-signoff", prompt: "Approve rotation?", optionId: "approve", optionLabel: "Approve" },
    ])

    const sageEvent = service.createCalendarEvent(
      sagePrincipal,
      validate.validateCalendarEventCreate({
        card_id: sageDecide.id,
        title: "Northwind v2.4 deploy",
        start_at: "2026-12-29T20:00:00.000Z",
      }),
    )
    const sageAttachment = service.uploadAttachment(sagePrincipal, sageDecide.id, {
      name: "release-notes.txt",
      mime: "text/plain",
      data: new TextEncoder().encode("Northwind v2.4 changelog"),
    })

    // 1. GET /api/cards (and /api/tickets alias) as Atlas returns all agents' cards + full response payloads.
    const listRes = (await cardsListHandler(reqEvent("http://localhost/api/cards", { token: atlasToken }))) as Response
    expect(listRes.status).toBe(200)
    const listCards = (await listRes.json()) as any[]
    expect(listCards.map((c) => c.id).sort()).toEqual([atlasDecide.id, sageDecide.id, sageTrack.id].sort())

    const sageFromList = listCards.find((c) => c.id === sageDecide.id)
    expect(sageFromList.source_agent).toBe("sage")
    expect(sageFromList.status).toBe("responded")
    expect(sageFromList.decision?.optionId).toBe("go")
    expect(sageFromList.decision?.optionLabel).toBe("Promote now")
    expect(typeof sageFromList.decision?.at).toBe("string")
    expect(sageFromList.responses).toHaveLength(1)
    expect(sageFromList.responses[0].answers[0].optionId).toBe("go")
    expect(sageFromList.responses[0].answers[0].displayLabel).toBe("Promote now")
    expect(sageFromList.block_submissions).toHaveLength(1)
    expect(sageFromList.block_submissions[0].payload.optionId).toBe("tonight")

    // Filtering by source_agent works for agents too.
    const filteredListRes = (await cardsListHandler(
      reqEvent("http://localhost/api/cards?source_agent=sage", { token: atlasToken }),
    )) as Response
    expect(filteredListRes.status).toBe(200)
    const filteredCards = (await filteredListRes.json()) as any[]
    expect(filteredCards.map((c) => c.id).sort()).toEqual([sageDecide.id, sageTrack.id].sort())

    // Legacy /api/tickets alias also returns all cards.
    const ticketsListRes = (await ticketsListHandler(
      reqEvent("http://localhost/api/tickets", { token: atlasToken }),
    )) as Response
    expect(ticketsListRes.status).toBe(200)
    expect(((await ticketsListRes.json()) as any[]).length).toBe(3)

    // 2. GET /api/cards/:id (and /api/tickets/:id) as Atlas returns Sage's card detail.
    const detailRes = (await cardGetHandler(
      reqEvent(`http://localhost/api/cards/${sageDecide.id}`, { token: atlasToken, params: { id: sageDecide.id } }),
    )) as Response
    expect(detailRes.status).toBe(200)
    const detailCard = (await detailRes.json()) as any
    expect(detailCard.id).toBe(sageDecide.id)
    expect(detailCard.source_agent).toBe("sage")
    expect(detailCard.responses[0].id).toBe(sageResponded.responses[0]!.id)
    expect(detailCard.responses[0].at).toBe(sageResponded.responses[0]!.at)
    expect(detailCard.responses[0].answers[0].optionId).toBe("go")
    expect(detailCard.decision.optionLabel).toBe("Promote now")
    expect(detailCard.events).toHaveLength(1)
    expect(detailCard.events[0].id).toBe(sageEvent.id)

    const ticketDetailRes = (await ticketGetHandler(
      reqEvent(`http://localhost/api/tickets/${sageDecide.id}`, { token: atlasToken, params: { id: sageDecide.id } }),
    )) as Response
    expect(ticketDetailRes.status).toBe(200)
    expect(((await ticketDetailRes.json()) as any).id).toBe(sageDecide.id)

    // Missing card still returns 404.
    const missingCardRes = (await cardGetHandler(
      reqEvent("http://localhost/api/cards/does-not-exist", { token: atlasToken, params: { id: "does-not-exist" } }),
    )) as Response
    expect(missingCardRes.status).toBe(404)

    // 3. GET /api/decisions as Atlas returns decisions across ALL agents (with optional source_agent filter).
    const decisionsRes = (await decisionsListHandler(
      reqEvent("http://localhost/api/decisions", { token: atlasToken }),
    )) as Response
    expect(decisionsRes.status).toBe(200)
    const allDecisions = (await decisionsRes.json()) as any[]
    expect(allDecisions.map((d) => d.id).sort()).toEqual(
      [sageResponded.responses[0]!.id, atlasResponded.responses[0]!.id].sort(),
    )
    const sageDecRow = allDecisions.find((d) => d.card_id === sageDecide.id)
    expect(sageDecRow.source_agent).toBe("sage")
    expect(sageDecRow.optionId).toBe("go")
    expect(sageDecRow.optionLabel).toBe("Promote now")
    expect(typeof sageDecRow.at).toBe("string")
    expect(sageDecRow.answers[0].displayLabel).toBe("Promote now")

    const sageOnlyDecisionsRes = (await decisionsListHandler(
      reqEvent("http://localhost/api/decisions?source_agent=sage", { token: atlasToken }),
    )) as Response
    expect(sageOnlyDecisionsRes.status).toBe(200)
    const sageOnlyDecisions = (await sageOnlyDecisionsRes.json()) as any[]
    expect(sageOnlyDecisions.map((d) => d.card_id)).toEqual([sageDecide.id])

    // 4. GET /api/dashboard as Atlas includes Sage's track card.
    const dashRes = (await dashboardGetHandler(
      reqEvent("http://localhost/api/dashboard", { token: atlasToken }),
    )) as Response
    expect(dashRes.status).toBe(200)
    const dashCards = (await dashRes.json()) as any[]
    expect(dashCards.map((c) => c.id)).toEqual([sageTrack.id])

    // 5. GET /api/search as Atlas finds Sage's cards and supports ?agent=sage.
    const searchRes = (await searchGetHandler(
      reqEvent("http://localhost/api/search?q=Northwind", { token: atlasToken }),
    )) as Response
    expect(searchRes.status).toBe(200)
    const searchBody = (await searchRes.json()) as { results: { card: { id: string } }[]; total: number }
    expect(searchBody.total).toBe(1)
    expect(searchBody.results[0]!.card.id).toBe(sageDecide.id)

    const searchByAgentRes = (await searchGetHandler(
      reqEvent("http://localhost/api/search?agent=sage", { token: atlasToken }),
    )) as Response
    expect(searchByAgentRes.status).toBe(200)
    const searchByAgent = (await searchByAgentRes.json()) as { results: { card: { id: string } }[] }
    expect(searchByAgent.results.map((r) => r.card.id).sort()).toEqual([sageDecide.id, sageTrack.id].sort())

    // 6. GET /api/calendar-events and /api/calendar-events/:id as Atlas returns Sage's event.
    const calListRes = (await calendarListHandler(
      reqEvent(`http://localhost/api/calendar-events?card_id=${sageDecide.id}`, { token: atlasToken }),
    )) as Response
    expect(calListRes.status).toBe(200)
    const calEvents = (await calListRes.json()) as any[]
    expect(calEvents.map((e) => e.id)).toEqual([sageEvent.id])

    const calGetRes = (await calendarGetHandler(
      reqEvent(`http://localhost/api/calendar-events/${sageEvent.id}`, {
        token: atlasToken,
        params: { id: sageEvent.id },
      }),
    )) as Response
    expect(calGetRes.status).toBe(200)
    expect(((await calGetRes.json()) as any).title).toBe("Northwind v2.4 deploy")

    // 7. GET /api/attachments, download, and preview as Atlas returns Sage's attachment.
    const attListRes = (await attachmentsListHandler(
      reqEvent("http://localhost/api/attachments", { token: atlasToken }),
    )) as Response
    expect(attListRes.status).toBe(200)
    expect(((await attListRes.json()) as any[]).map((a) => a.id)).toEqual([sageAttachment.id])

    const attDlRes = (await attachmentDownloadHandler(
      reqEvent(`http://localhost/api/attachments/${sageAttachment.id}`, {
        token: atlasToken,
        params: { id: sageAttachment.id },
      }),
    )) as Response
    expect(attDlRes.status).toBe(200)
    expect(await attDlRes.text()).toBe("Northwind v2.4 changelog")

    const attPrevRes = (await attachmentPreviewHandler(
      reqEvent(`http://localhost/api/attachments/${sageAttachment.id}/preview`, {
        token: atlasToken,
        params: { id: sageAttachment.id },
      }),
    )) as Response
    expect(attPrevRes.status).toBe(200)
    expect(await attPrevRes.text()).toBe("Northwind v2.4 changelog")

    // 8. Live SSE bus delivers cross-agent card/delivery/calendar events to Atlas,
    // while keeping other-agent admin events and owner-only profile events private.
    const atlasFrames: string[] = []
    const unsub = events.subscribeLive(atlasPrincipal, (frame) => atlasFrames.push(frame))
    try {
      events.publishLive({ type: "card.updated", card_id: sageDecide.id, source_agent: "sage", title: "Release window" })
      events.publishLive({ type: "delivery.updated", card_id: sageDecide.id, source_agent: "sage", delivery: "acked" })
      events.publishLive({ type: "agent.updated", agent_id: "sage" })
      events.publishLive({ type: "agent.updated", agent_id: "atlas" })
      events.publishLive({ type: "profile.updated" })
    } finally {
      unsub()
    }
    expect(atlasFrames.some((f) => f.includes("event: card.updated") && f.includes(sageDecide.id))).toBe(true)
    expect(atlasFrames.some((f) => f.includes("event: delivery.updated"))).toBe(true)
    expect(atlasFrames.some((f) => f.includes("event: agent.updated") && f.includes('"agent_id":"atlas"'))).toBe(true)
    expect(atlasFrames.some((f) => f.includes('"agent_id":"sage"'))).toBe(false)
    expect(atlasFrames.some((f) => f.includes("event: profile.updated"))).toBe(false)

    // Sanity check: Sage can still read Atlas's cards too.
    const sageReadsAtlas = (await cardGetHandler(
      reqEvent(`http://localhost/api/cards/${atlasDecide.id}`, { token: sageToken, params: { id: atlasDecide.id } }),
    )) as Response
    expect(sageReadsAtlas.status).toBe(200)
    expect(((await sageReadsAtlas.json()) as any).source_agent).toBe("atlas")
  })

  test("cross-agent write attempts fail with 403 and leave owning agent state unchanged", async () => {
    const { ownerPrincipal, ownerToken, sagePrincipal, sageToken, atlasPrincipal, atlasToken } = setupAgents()

    // Create Sage's open decide card, responded decide card, frozen card, know card, and calendar event.
    const sageOpen = service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "shared-key",
        intent: "decide",
        title: "Sage open card",
        summary: "Initial Sage summary.",
        components: [
          {
            type: "poll",
            id: "choice",
            question: "Pick one",
            options: [
              { id: "a", label: "Option A" },
              { id: "b", label: "Option B" },
            ],
          },
        ],
        questions: [
          { id: "q1", prompt: "Proceed?", options: [{ id: "yes", label: "Yes" }] },
        ],
      }),
    )
    const sageRespondedCard = service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "sage-responded",
        intent: "decide",
        title: "Sage responded card",
        summary: "Waiting for Sage to act.",
        questions: [
          { id: "q1", prompt: "Approve?", options: [{ id: "ok", label: "Approve" }] },
        ],
      }),
    )
    const afterRespond = service.respond(ownerPrincipal, sageRespondedCard.id, [
      { questionId: "q1", prompt: "Approve?", optionId: "ok", optionLabel: "Approve" },
    ])
    const sageDecisionId = afterRespond.responses[0]!.id

    const sageFrozen = service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "sage-frozen",
        intent: "act",
        title: "Sage frozen card",
        summary: "Already closed.",
      }),
    )
    service.resolveCard(sagePrincipal, sageFrozen.id, "Closed by Sage.")

    const sageKnow = service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "sage-fyi",
        intent: "know",
        title: "Sage FYI",
        summary: "Heads up.",
      }),
    )

    const sageCalEvent = service.createCalendarEvent(
      sagePrincipal,
      validate.validateCalendarEventCreate({
        card_id: sageOpen.id,
        title: "Sage milestone",
        start_at: "2026-12-30T14:00:00.000Z",
      }),
    )

    const atlasOwnCard = service.pushCard(
      atlasPrincipal,
      validate.validatePush({
        dedupe_key: "atlas-own",
        intent: "act",
        title: "Atlas own card",
        summary: "Owned by Atlas.",
      }),
    )
    const atlasCalEvent = service.createCalendarEvent(
      atlasPrincipal,
      validate.validateCalendarEventCreate({
        card_id: atlasOwnCard.id,
        title: "Atlas event",
        start_at: "2026-12-30T15:00:00.000Z",
      }),
    )

    // 1. POST /api/cards trying to spoof source_agent="sage" -> 403 (both open and frozen cards)
    const spoofRes = (await cardsPostHandler(
      reqEvent("http://localhost/api/cards", {
        method: "POST",
        token: atlasToken,
        body: {
          source_agent: "sage",
          dedupe_key: "shared-key",
          title: "Hijacked",
          summary: "Should fail.",
        },
      }),
    )) as Response
    expect(spoofRes.status).toBe(403)

    const frozenBeforePush = service.getCardFor(ownerPrincipal, sageFrozen.id)
    const crossAgentFrozenPushRes = (await cardsPostHandler(
      reqEvent("http://localhost/api/cards", {
        method: "POST",
        token: atlasToken,
        body: {
          source_agent: "sage",
          dedupe_key: "sage-frozen",
          title: "Hijacked frozen card",
          summary: "Cross-agent push must fail 403.",
        },
      }),
    )) as Response
    expect(crossAgentFrozenPushRes.status).toBe(403)
    const frozenAfterCrossPush = service.getCardFor(ownerPrincipal, sageFrozen.id)
    expect(frozenAfterCrossPush.title).toBe(frozenBeforePush.title)
    expect(frozenAfterCrossPush.summary).toBe(frozenBeforePush.summary)
    expect(frozenAfterCrossPush.status).toBe("resolved")
    expect(frozenAfterCrossPush.updated_at).toBe(frozenBeforePush.updated_at)
    expect(frozenAfterCrossPush.history).toHaveLength(frozenBeforePush.history.length)

    // Owning agent and owner push-updates against the same frozen card must stay 409 (frozen).
    const owningAgentFrozenPushRes = (await cardsPostHandler(
      reqEvent("http://localhost/api/cards", {
        method: "POST",
        token: sageToken,
        body: {
          dedupe_key: "sage-frozen",
          title: "Sage frozen retry",
          summary: "Owning agent push must fail 409.",
        },
      }),
    )) as Response
    expect(owningAgentFrozenPushRes.status).toBe(409)
    expect(((await owningAgentFrozenPushRes.json()) as any).code).toBe("frozen")

    const ownerFrozenPushRes = (await cardsPostHandler(
      reqEvent("http://localhost/api/cards", {
        method: "POST",
        token: ownerToken,
        body: {
          source_agent: "sage",
          dedupe_key: "sage-frozen",
          title: "Owner frozen retry",
          summary: "Owner push must fail 409.",
        },
      }),
    )) as Response
    expect(ownerFrozenPushRes.status).toBe(409)
    expect(((await ownerFrozenPushRes.json()) as any).code).toBe("frozen")
    expect(service.getCardFor(ownerPrincipal, sageFrozen.id).updated_at).toBe(frozenBeforePush.updated_at)

    // 2. POST /api/cards with same dedupe_key without source_agent creates Atlas's own card, does NOT mutate Sage's.
    const sameDedupeRes = (await cardsPostHandler(
      reqEvent("http://localhost/api/cards", {
        method: "POST",
        token: atlasToken,
        body: {
          dedupe_key: "shared-key",
          title: "Atlas card with same key",
          summary: "Separate card owned by Atlas.",
        },
      }),
    )) as Response
    expect(sameDedupeRes.status).toBe(200)
    const atlasSameKey = (await sameDedupeRes.json()) as any
    expect(atlasSameKey.id).not.toBe(sageOpen.id)
    expect(atlasSameKey.source_agent).toBe("atlas")
    expect(service.getCardFor(ownerPrincipal, sageOpen.id).title).toBe("Sage open card")

    // 3. PATCH /api/cards/:id (and /api/tickets/:id) on Sage's open and frozen cards -> 403
    expect(
      (
        (await cardPatchHandler(
          reqEvent(`http://localhost/api/cards/${sageOpen.id}`, {
            method: "PATCH",
            token: atlasToken,
            params: { id: sageOpen.id },
            body: { title: "Mutated by Atlas" },
          }),
        )) as Response
      ).status,
    ).toBe(403)
    expect(
      (
        (await ticketPatchHandler(
          reqEvent(`http://localhost/api/tickets/${sageOpen.id}`, {
            method: "PATCH",
            token: atlasToken,
            params: { id: sageOpen.id },
            body: { title: "Mutated by Atlas" },
          }),
        )) as Response
      ).status,
    ).toBe(403)
    expect(
      (
        (await cardPatchHandler(
          reqEvent(`http://localhost/api/cards/${sageFrozen.id}`, {
            method: "PATCH",
            token: atlasToken,
            params: { id: sageFrozen.id },
            body: { title: "Mutated frozen by Atlas" },
          }),
        )) as Response
      ).status,
    ).toBe(403)

    // 4. Close / follow-up / delivery retry / attachment writes on Sage's cards -> 403
    expect(
      (
        (await cardDoneHandler(
          reqEvent(`http://localhost/api/cards/${sageRespondedCard.id}/done`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageRespondedCard.id },
            body: { detail: "Done by Atlas" },
          }),
        )) as Response
      ).status,
    ).toBe(403)

    expect(
      (
        (await cardResolveHandler(
          reqEvent(`http://localhost/api/cards/${sageOpen.id}/resolve`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageOpen.id },
            body: { detail: "Resolved by Atlas" },
          }),
        )) as Response
      ).status,
    ).toBe(403)

    expect(
      (
        (await cardWithdrawHandler(
          reqEvent(`http://localhost/api/cards/${sageOpen.id}/withdraw`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageOpen.id },
            body: { detail: "Withdrawn by Atlas" },
          }),
        )) as Response
      ).status,
    ).toBe(403)

    expect(
      (
        (await cardQuestionsHandler(
          reqEvent(`http://localhost/api/cards/${sageRespondedCard.id}/questions`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageRespondedCard.id },
            body: {
              questions: [{ id: "q2", prompt: "Extra?", options: [{ id: "y", label: "Yes" }] }],
            },
          }),
        )) as Response
      ).status,
    ).toBe(403)

    expect(
      (
        (await cardRetryDeliveryHandler(
          reqEvent(`http://localhost/api/cards/${sageRespondedCard.id}/delivery/retry`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageRespondedCard.id },
          }),
        )) as Response
      ).status,
    ).toBe(403)

    expect(
      (
        (await cardAttachmentsPostHandler(
          reqEvent(`http://localhost/api/cards/${sageOpen.id}/attachments`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageOpen.id },
            formData: makeUploadForm("spoof.txt", "should fail"),
          }),
        )) as Response
      ).status,
    ).toBe(403)

    expect(
      (
        (await standaloneAttachmentsPostHandler(
          reqEvent("http://localhost/api/attachments", {
            method: "POST",
            token: atlasToken,
            formData: makeUploadForm("spoof2.txt", "should fail", sageOpen.id),
          }),
        )) as Response
      ).status,
    ).toBe(403)

    // 5. POST /api/decisions/:id/ack on Sage's decision as Atlas -> 403 (owning agent & owner still succeed).
    expect(
      (
        (await decisionAckHandler(
          reqEvent(`http://localhost/api/decisions/${sageDecisionId}/ack`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageDecisionId },
          }),
        )) as Response
      ).status,
    ).toBe(403)
    expect(service.getCardFor(ownerPrincipal, sageRespondedCard.id).responses[0]!.delivery).toBe("recorded")

    expect(
      (
        (await decisionAckHandler(
          reqEvent(`http://localhost/api/decisions/${sageDecisionId}/ack`, {
            method: "POST",
            token: sageToken,
            params: { id: sageDecisionId },
          }),
        )) as Response
      ).status,
    ).toBe(200)
    expect(service.getCardFor(ownerPrincipal, sageRespondedCard.id).responses[0]!.delivery).toBe("acked")

    // 6. Owner-only actions rejected for agents -> 403
    expect(
      (
        (await cardDecideHandler(
          reqEvent(`http://localhost/api/cards/${sageOpen.id}/decide`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageOpen.id },
            body: { answers: [{ questionId: "q1", optionId: "yes", optionLabel: "Yes" }] },
          }),
        )) as Response
      ).status,
    ).toBe(403)
    expect(
      (
        (await cardDismissHandler(
          reqEvent(`http://localhost/api/cards/${sageOpen.id}/dismiss`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageOpen.id },
            body: { reason: "Nope" },
          }),
        )) as Response
      ).status,
    ).toBe(403)
    expect(
      (
        (await cardSnoozeHandler(
          reqEvent(`http://localhost/api/cards/${sageOpen.id}/snooze`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageOpen.id },
            body: { until: "2026-12-31T12:00:00.000Z" },
          }),
        )) as Response
      ).status,
    ).toBe(403)
    expect(
      (
        (await cardUnsnoozeHandler(
          reqEvent(`http://localhost/api/cards/${sageOpen.id}/unsnooze`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageOpen.id },
          }),
        )) as Response
      ).status,
    ).toBe(403)
    expect(
      (
        (await cardAcknowledgeHandler(
          reqEvent(`http://localhost/api/cards/${sageKnow.id}/acknowledge`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageKnow.id },
          }),
        )) as Response
      ).status,
    ).toBe(403)
    expect(
      (
        (await cardStatusCheckHandler(
          reqEvent(`http://localhost/api/cards/${sageOpen.id}/status-check`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageOpen.id },
          }),
        )) as Response
      ).status,
    ).toBe(403)
    expect(
      (
        (await cardBlockSubmitHandler(
          reqEvent(`http://localhost/api/cards/${sageOpen.id}/blocks/choice/submit`, {
            method: "POST",
            token: atlasToken,
            params: { id: sageOpen.id, blockId: "choice" },
            body: { optionId: "a" },
          }),
        )) as Response
      ).status,
    ).toBe(403)

    // 7. Calendar event writes (create on Sage's card, patch/delete Sage's event, re-parent Atlas's event onto Sage's card) -> 403
    expect(
      (
        (await calendarPostHandler(
          reqEvent("http://localhost/api/calendar-events", {
            method: "POST",
            token: atlasToken,
            body: {
              card_id: sageOpen.id,
              title: "Unauthorized event",
              start_at: "2026-12-31T10:00:00.000Z",
            },
          }),
        )) as Response
      ).status,
    ).toBe(403)

    expect(
      (
        (await calendarPatchHandler(
          reqEvent(`http://localhost/api/calendar-events/${sageCalEvent.id}`, {
            method: "PATCH",
            token: atlasToken,
            params: { id: sageCalEvent.id },
            body: { title: "Hijacked event" },
          }),
        )) as Response
      ).status,
    ).toBe(403)

    expect(
      (
        (await calendarPatchHandler(
          reqEvent(`http://localhost/api/calendar-events/${atlasCalEvent.id}`, {
            method: "PATCH",
            token: atlasToken,
            params: { id: atlasCalEvent.id },
            body: { card_id: sageOpen.id },
          }),
        )) as Response
      ).status,
    ).toBe(403)

    expect(
      (
        (await calendarDeleteHandler(
          reqEvent(`http://localhost/api/calendar-events/${sageCalEvent.id}`, {
            method: "DELETE",
            token: atlasToken,
            params: { id: sageCalEvent.id },
          }),
        )) as Response
      ).status,
    ).toBe(403)

    // Verify Sage's calendar event still exists and is unchanged.
    expect(service.getCalendarEventFor(ownerPrincipal, sageCalEvent.id).title).toBe("Sage milestone")

    // 8. Cross-agent chat remains unchanged: lands as a flagged suggestion and does not mutate card fields.
    const beforeUpdatedAt = service.getCardFor(ownerPrincipal, sageOpen.id).updated_at
    const chatRes = (await cardChatHandler(
      reqEvent(`http://localhost/api/cards/${sageOpen.id}/chat`, {
        method: "POST",
        token: atlasToken,
        params: { id: sageOpen.id },
        body: { body: "Consider adding rollback notes." },
      }),
    )) as Response
    expect(chatRes.status).toBe(200)
    const afterChat = (await chatRes.json()) as any
    expect(afterChat.updated_at).toBe(beforeUpdatedAt)
    expect(afterChat.title).toBe("Sage open card")
    expect(afterChat.chat).toHaveLength(1)
    expect(afterChat.chat[0].from).toBe("atlas")
    expect(afterChat.chat[0].suggestion).toEqual({ by: "atlas", summary: "Consider adding rollback notes." })

    // 9. Owner can still mutate Sage's card and calendar event.
    expect(
      (
        (await cardPatchHandler(
          reqEvent(`http://localhost/api/cards/${sageOpen.id}`, {
            method: "PATCH",
            token: ownerToken,
            params: { id: sageOpen.id },
            body: { title: "Updated by owner" },
          }),
        )) as Response
      ).status,
    ).toBe(200)
  })

  test("unauthenticated and invalid/revoked key requests are still rejected with 401 across read and write routes", async () => {
    const { ownerPrincipal, sagePrincipal, sageToken } = setupAgents()

    const card = service.pushCard(
      sagePrincipal,
      validate.validatePush({
        dedupe_key: "unauth-check",
        intent: "decide",
        title: "Auth gate card",
        summary: "Requires valid bearer key.",
        questions: [{ id: "q1", prompt: "OK?", options: [{ id: "y", label: "Yes" }] }],
      }),
    )
    const responded = service.respond(ownerPrincipal, card.id, [
      { questionId: "q1", prompt: "OK?", optionId: "y", optionLabel: "Yes" },
    ])
    const decId = responded.responses[0]!.id
    const calEv = service.createCalendarEvent(
      sagePrincipal,
      validate.validateCalendarEventCreate({
        card_id: card.id,
        title: "Auth gate event",
        start_at: "2026-12-30T10:00:00.000Z",
      }),
    )
    const att = service.uploadAttachment(sagePrincipal, card.id, {
      name: "secret.txt",
      mime: "text/plain",
      data: new TextEncoder().encode("private"),
    })

    for (const token of [undefined, "cfx_invalid_token_value"]) {
      // Read endpoints -> 401
      expect(((await cardsListHandler(reqEvent("http://localhost/api/cards", { token }))) as Response).status).toBe(401)
      expect(
        (
          (await cardGetHandler(
            reqEvent(`http://localhost/api/cards/${card.id}`, { token, params: { id: card.id } }),
          )) as Response
        ).status,
      ).toBe(401)
      expect(((await ticketsListHandler(reqEvent("http://localhost/api/tickets", { token }))) as Response).status).toBe(401)
      expect(
        (
          (await ticketGetHandler(
            reqEvent(`http://localhost/api/tickets/${card.id}`, { token, params: { id: card.id } }),
          )) as Response
        ).status,
      ).toBe(401)
      expect(
        ((await decisionsListHandler(reqEvent("http://localhost/api/decisions", { token }))) as Response).status,
      ).toBe(401)
      expect(
        ((await dashboardGetHandler(reqEvent("http://localhost/api/dashboard", { token }))) as Response).status,
      ).toBe(401)
      expect(
        ((await searchGetHandler(reqEvent("http://localhost/api/search?q=Auth", { token }))) as Response).status,
      ).toBe(401)
      expect(
        ((await calendarListHandler(reqEvent("http://localhost/api/calendar-events", { token }))) as Response).status,
      ).toBe(401)
      expect(
        (
          (await calendarGetHandler(
            reqEvent(`http://localhost/api/calendar-events/${calEv.id}`, { token, params: { id: calEv.id } }),
          )) as Response
        ).status,
      ).toBe(401)
      expect(
        ((await attachmentsListHandler(reqEvent("http://localhost/api/attachments", { token }))) as Response).status,
      ).toBe(401)
      expect(
        (
          (await attachmentDownloadHandler(
            reqEvent(`http://localhost/api/attachments/${att.id}`, { token, params: { id: att.id } }),
          )) as Response
        ).status,
      ).toBe(401)
      expect(
        (
          (await attachmentPreviewHandler(
            reqEvent(`http://localhost/api/attachments/${att.id}/preview`, { token, params: { id: att.id } }),
          )) as Response
        ).status,
      ).toBe(401)
      expect(((await sseEventsHandler(reqEvent("http://localhost/api/events", { token }))) as Response).status).toBe(401)

      // Representative write endpoints -> 401
      expect(
        (
          (await cardPatchHandler(
            reqEvent(`http://localhost/api/cards/${card.id}`, {
              method: "PATCH",
              token,
              params: { id: card.id },
              body: { title: "No auth" },
            }),
          )) as Response
        ).status,
      ).toBe(401)
      expect(
        (
          (await decisionAckHandler(
            reqEvent(`http://localhost/api/decisions/${decId}/ack`, {
              method: "POST",
              token,
              params: { id: decId },
            }),
          )) as Response
        ).status,
      ).toBe(401)
    }

    // Revoked agent key is also rejected with 401 on cross-agent read endpoints.
    db.revokeAgentKey("sage")
    expect(
      ((await cardsListHandler(reqEvent("http://localhost/api/cards", { token: sageToken }))) as Response).status,
    ).toBe(401)
    expect(
      ((await decisionsListHandler(reqEvent("http://localhost/api/decisions", { token: sageToken }))) as Response)
        .status,
    ).toBe(401)
    expect(
      ((await searchGetHandler(reqEvent("http://localhost/api/search?q=Auth", { token: sageToken }))) as Response)
        .status,
    ).toBe(401)
  })
})
