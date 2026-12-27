import { describe, expect, test } from "bun:test"
import type { Answer, Card } from "./types"
import {
  advanceBaseUpdatedAt,
  cancelItem,
  canForceConflict,
  CARDS_SNAPSHOT_STORAGE_KEY,
  clearOfflineStorage,
  describeQueuedAction,
  discardConflict,
  enqueueItem,
  isAlreadyApplied,
  loadCardsSnapshot,
  loadQueue,
  markItemConflicted,
  markItemQueued,
  markItemSyncing,
  ME_SNAPSHOT_STORAGE_KEY,
  OFFLINE_QUEUE_STORAGE_KEY,
  replayOfflineQueue,
  saveCardsSnapshot,
  saveMeSnapshot,
  saveQueue,
  type OfflineQueueItem,
  type StorageLike,
} from "./offline-queue"

function createMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v)
    },
    removeItem: (k) => {
      data.delete(k)
    },
  }
}

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: "card-1",
    schema_version: 1,
    created_at: "2026-12-26T09:00:00.000Z",
    updated_at: "2026-12-26T10:00:00.000Z",
    source_agent: "sage",
    intent: "decide",
    title: "Approve Northwind deploy",
    summary: "All checks green on staging.",
    urgency: "today",
    tags: [],
    status: "open",
    dedupe_key: "northwind-deploy",
    events: [],
    links: [],
    relates_to: [],
    relations: [],
    components: [],
    questions: [
      {
        id: "q1",
        prompt: "Ship to production?",
        options: [
          { id: "ship", label: "Ship now", recommended: true },
          { id: "hold", label: "Hold" },
        ],
      },
    ],
    responses: [],
    provenance: { basis: "CI run #42", infoAge: "2026-12-26T09:55:00.000Z", confidence: "high" },
    history: [],
    history_summary: [],
    chat: [],
    attachments: [],
    ...overrides,
  }
}

const sampleAnswer: Answer = {
  questionId: "q1",
  prompt: "Ship to production?",
  optionId: "ship",
  optionLabel: "Ship now",
}

describe("offline queue pure transitions", () => {
  test("enqueue preserves FIFO order and cancel removes by id", () => {
    let queue: OfflineQueueItem[] = []
    const r1 = enqueueItem(
      queue,
      {
        card_id: "card-1",
        card_title: "Approve Northwind deploy",
        base_updated_at: "2026-12-26T10:00:00.000Z",
        action: "decide",
        payload: { answers: [sampleAnswer] },
      },
      { id: "q-1", queuedAt: "2026-12-26T10:01:00.000Z" },
    )
    queue = r1.queue

    const r2 = enqueueItem(
      queue,
      {
        card_id: "card-2",
        card_title: "Relay budget check",
        base_updated_at: "2026-12-26T10:00:00.000Z",
        action: "dismiss",
        payload: { reason: "Already handled" },
      },
      { id: "q-2", queuedAt: "2026-12-26T10:02:00.000Z" },
    )
    queue = r2.queue

    expect(queue.map((i) => i.id)).toEqual(["q-1", "q-2"])
    expect(describeQueuedAction(queue[0])).toBe("Answer: Ship now")
    expect(describeQueuedAction(queue[1])).toBe("Dismiss: Already handled")

    const afterCancel = cancelItem(queue, "q-1")
    expect(afterCancel.map((i) => i.id)).toEqual(["q-2"])
  })

  test("syncing, queued, conflicted, discard, and advanceBaseUpdatedAt transitions", () => {
    const { queue: q1 } = enqueueItem(
      [],
      {
        card_id: "card-1",
        base_updated_at: "2026-12-26T10:00:00.000Z",
        action: "snooze",
        payload: { until: "2026-12-27T08:00:00.000Z", label: "until tomorrow morning" },
      },
      { id: "q-1" },
    )
    const { queue: q2 } = enqueueItem(
      q1,
      {
        card_id: "card-1",
        base_updated_at: "2026-12-26T10:00:00.000Z",
        action: "chat",
        payload: { body: "Check staging metrics again" },
      },
      { id: "q-2" },
    )

    const syncing = markItemSyncing(q2, "q-1")
    expect(syncing[0].status).toBe("syncing")
    expect(markItemQueued(syncing, "q-1")[0].status).toBe("queued")

    const advanced = advanceBaseUpdatedAt(q2, "card-1", "2026-12-26T10:00:00.000Z", "2026-12-26T10:05:00.000Z")
    expect(advanced[1].base_updated_at).toBe("2026-12-26T10:05:00.000Z")

    const conflicted = markItemConflicted(q2, "q-1", {
      message: "Card changed",
      code: "stale",
      serverCard: makeCard({ updated_at: "2026-12-26T10:05:00.000Z" }),
      canForce: true,
    })
    expect(conflicted[0].status).toBe("conflicted")
    expect(conflicted[0].conflict?.canForce).toBe(true)

    const discarded = discardConflict(conflicted, "q-1")
    expect(discarded.map((i) => i.id)).toEqual(["q-2"])
  })

  test("queue persistence resets interrupted syncing items back to queued", () => {
    const storage = createMemoryStorage()
    const { queue } = enqueueItem(
      [],
      {
        card_id: "card-1",
        base_updated_at: "2026-12-26T10:00:00.000Z",
        action: "chat",
        payload: { body: "Hello Atlas" },
      },
      { id: "q-1" },
    )
    saveQueue(markItemSyncing(queue, "q-1"), storage)
    const reloaded = loadQueue(storage)
    expect(reloaded).toHaveLength(1)
    expect(reloaded[0].status).toBe("queued")
  })

  test("cards snapshot enforces size cap prioritizing active cards and clearOfflineStorage wipes all keys", () => {
    const storage = createMemoryStorage()
    const openCard = makeCard({ id: "open-1", status: "open", title: "Open card" })
    const doneCard = makeCard({
      id: "done-1",
      status: "done",
      title: "Old done card",
      summary: "x".repeat(400),
    })

    // Small cap fits only one card: open card must be kept over done card.
    const saved = saveCardsSnapshot([doneCard, openCard], { storage, maxBytes: 1100 })
    expect(saved).toBe(true)
    const snap = loadCardsSnapshot(storage)
    expect(snap?.cards.map((c) => c.id)).toEqual(["open-1"])

    saveMeSnapshot({ id: "owner", name: "Alex Rivers", role: "owner" }, storage)
    saveQueue(
      enqueueItem([], {
        card_id: "open-1",
        base_updated_at: openCard.updated_at,
        action: "chat",
        payload: { body: "Ping" },
      }).queue,
      storage,
    )

    expect(storage.data.has(CARDS_SNAPSHOT_STORAGE_KEY)).toBe(true)
    expect(storage.data.has(ME_SNAPSHOT_STORAGE_KEY)).toBe(true)
    expect(storage.data.has(OFFLINE_QUEUE_STORAGE_KEY)).toBe(true)

    clearOfflineStorage(storage)
    expect(storage.data.size).toBe(0)
  })
})

describe("already-applied and canForceConflict helpers", () => {
  test("detects matching decide and dismiss replays as already applied", () => {
    const decideItem = enqueueItem([], {
      card_id: "card-1",
      base_updated_at: "2026-12-26T10:00:00.000Z",
      action: "decide",
      payload: { answers: [sampleAnswer] },
    }).item

    const matchingCard = makeCard({
      status: "responded",
      responses: [
        {
          id: "dec-1",
          round: 1,
          at: "2026-12-26T10:02:00.000Z",
          answers: [{ ...sampleAnswer, displayLabel: "Ship now" }],
          delivery: "recorded",
          attempts: 1,
        },
      ],
    })
    expect(isAlreadyApplied(decideItem, matchingCard)).toBe(true)
    expect(canForceConflict(decideItem, matchingCard)).toBe(false)

    const differentCard = makeCard({
      status: "responded",
      responses: [
        {
          id: "dec-1",
          round: 1,
          at: "2026-12-26T10:02:00.000Z",
          answers: [{ questionId: "q1", prompt: "Ship?", optionId: "hold", optionLabel: "Hold" }],
          delivery: "recorded",
          attempts: 1,
        },
      ],
    })
    expect(isAlreadyApplied(decideItem, differentCard)).toBe(false)

    const dismissItem = enqueueItem([], {
      card_id: "card-1",
      base_updated_at: "2026-12-26T10:00:00.000Z",
      action: "dismiss",
      payload: { reason: "Already handled it" },
    }).item
    const dismissedCard = makeCard({
      status: "dismissed",
      responses: [
        {
          id: "dec-2",
          round: 1,
          at: "2026-12-26T10:03:00.000Z",
          answers: [],
          note: "Already handled it",
          delivery: "recorded",
          attempts: 1,
        },
      ],
    })
    expect(isAlreadyApplied(dismissItem, dismissedCard)).toBe(true)
    expect(canForceConflict(dismissItem, dismissedCard)).toBe(false)
  })
})

describe("replayOfflineQueue processor", () => {
  test("replays queued actions in FIFO order, sends base_updated_at + Idempotency-Key, and clears on success", async () => {
    const calls: { url: string; body: Record<string, unknown>; idempotencyKey: string | null }[] = []
    let queue: OfflineQueueItem[] = []
    queue = enqueueItem(
      queue,
      {
        card_id: "card-1",
        base_updated_at: "2026-12-26T10:00:00.000Z",
        action: "snooze",
        payload: { until: "2026-12-27T08:00:00.000Z", label: "until tomorrow" },
      },
      { id: "q-snooze" },
    ).queue
    queue = enqueueItem(
      queue,
      {
        card_id: "card-1",
        base_updated_at: "2026-12-26T10:00:00.000Z",
        action: "decide",
        payload: { answers: [sampleAnswer] },
      },
      { id: "q-decide" },
    ).queue

    const result = await replayOfflineQueue(queue, {
      fetchFn: async (input, init) => {
        const url = String(input)
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
        const headers = new Headers(init?.headers)
        calls.push({ url, body, idempotencyKey: headers.get("Idempotency-Key") })
        if (url.endsWith("/snooze")) {
          return Response.json(makeCard({ status: "snoozed", updated_at: "2026-12-26T10:05:00.000Z" }))
        }
        return Response.json(makeCard({ status: "responded", updated_at: "2026-12-26T10:06:00.000Z" }))
      },
    })

    expect(result.applied).toBe(2)
    expect(result.conflicted).toBe(0)
    expect(result.queue).toHaveLength(0)
    expect(calls.map((c) => c.idempotencyKey)).toEqual(["q-snooze", "q-decide"])
    // Second item's base_updated_at advanced to the snooze result's updated_at.
    expect(calls[0].body.base_updated_at).toBe("2026-12-26T10:00:00.000Z")
    expect(calls[1].body.base_updated_at).toBe("2026-12-26T10:05:00.000Z")
  })

  test("treats 409 already-applied double-replay as success and removes queue item", async () => {
    const { queue } = enqueueItem(
      [],
      {
        card_id: "card-1",
        base_updated_at: "2026-12-26T10:00:00.000Z",
        action: "decide",
        payload: { answers: [sampleAnswer] },
      },
      { id: "q-dup" },
    )

    const serverCard = makeCard({
      status: "responded",
      updated_at: "2026-12-26T10:02:00.000Z",
      responses: [
        {
          id: "dec-1",
          round: 1,
          at: "2026-12-26T10:02:00.000Z",
          answers: [{ ...sampleAnswer, displayLabel: "Ship now" }],
          delivery: "recorded",
          attempts: 1,
        },
      ],
    })

    const result = await replayOfflineQueue(queue, {
      fetchFn: async () =>
        Response.json(
          { error: "Card was already responded to.", code: "already_responded", card: serverCard },
          { status: 409 },
        ),
    })

    expect(result.alreadyApplied).toBe(1)
    expect(result.conflicted).toBe(0)
    expect(result.queue).toHaveLength(0)
    expect(result.updatedCards[0]?.status).toBe("responded")
  })

  test("marks real 409 conflict on responded/frozen card non-forceable, and allows force retry on stale open card", async () => {
    const { queue: frozenQueue } = enqueueItem(
      [],
      {
        card_id: "card-1",
        base_updated_at: "2026-12-26T10:00:00.000Z",
        action: "decide",
        payload: { answers: [sampleAnswer] },
      },
      { id: "q-frozen" },
    )

    const frozenRes = await replayOfflineQueue(frozenQueue, {
      fetchFn: async () =>
        Response.json(
          { error: "Card is done and frozen.", code: "frozen", card: makeCard({ status: "done" }) },
          { status: 409 },
        ),
    })

    expect(frozenRes.conflicted).toBe(1)
    expect(frozenRes.queue[0]?.status).toBe("conflicted")
    expect(frozenRes.queue[0]?.conflict?.canForce).toBe(false)

    // Stale open card -> conflicted with canForce: true -> Keep (forceItemId) omits base_updated_at and succeeds.
    const { queue: staleQueue } = enqueueItem(
      [],
      {
        card_id: "card-2",
        base_updated_at: "2026-12-26T10:00:00.000Z",
        action: "decide",
        payload: { answers: [sampleAnswer] },
      },
      { id: "q-stale" },
    )

    const staleRes = await replayOfflineQueue(staleQueue, {
      fetchFn: async () =>
        Response.json(
          {
            error: "Card changed since you last loaded it.",
            code: "stale",
            card: makeCard({ id: "card-2", status: "open", updated_at: "2026-12-26T10:05:00.000Z" }),
          },
          { status: 409 },
        ),
    })

    expect(staleRes.conflicted).toBe(1)
    expect(staleRes.queue[0]?.conflict?.canForce).toBe(true)

    const forcedBodies: Record<string, unknown>[] = []
    const keptRes = await replayOfflineQueue(staleRes.queue, {
      forceItemId: "q-stale",
      fetchFn: async (_url, init) => {
        forcedBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>)
        return Response.json(makeCard({ id: "card-2", status: "responded", updated_at: "2026-12-26T10:06:00.000Z" }))
      },
    })

    expect(keptRes.applied).toBe(1)
    expect(keptRes.queue).toHaveLength(0)
    expect(forcedBodies[0]?.base_updated_at).toBeUndefined()
  })

  test("network failure stops replay and preserves queue items as queued", async () => {
    let queue: OfflineQueueItem[] = []
    queue = enqueueItem(
      queue,
      {
        card_id: "card-1",
        base_updated_at: "2026-12-26T10:00:00.000Z",
        action: "decide",
        payload: { answers: [sampleAnswer] },
      },
      { id: "q-1" },
    ).queue
    queue = enqueueItem(
      queue,
      {
        card_id: "card-2",
        base_updated_at: "2026-12-26T10:00:00.000Z",
        action: "chat",
        payload: { body: "Check back later" },
      },
      { id: "q-2" },
    ).queue

    let calls = 0
    const result = await replayOfflineQueue(queue, {
      fetchFn: async () => {
        calls++
        throw new TypeError("Failed to fetch")
      },
    })

    expect(calls).toBe(1)
    expect(result.stoppedByNetwork).toBe(true)
    expect(result.applied).toBe(0)
    expect(result.queue).toHaveLength(2)
    expect(result.queue[0]?.status).toBe("queued")
    expect(result.queue[1]?.status).toBe("queued")
  })
})
