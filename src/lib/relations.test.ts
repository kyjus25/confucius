import { describe, expect, test } from "bun:test"
import {
  buildRelationChain,
  buildRelationGraph,
  declaredRelationsOf,
  getOpenBlockers,
  groupDirectRelations,
  hydrateCardRelations,
  inverseRelationKind,
  isCardBlocked,
  isOpenBlockerStatus,
  type ChainCardInput,
  type RelationIndexEntry,
} from "./relations"
import type { CardRelation, CardStatus } from "./types"

function node(id: string, overrides: Partial<ChainCardInput> = {}): ChainCardInput {
  return {
    id,
    title: `Card ${id}`,
    status: "open",
    intent: "decide",
    urgency: "today",
    relations: [],
    ...overrides,
  }
}

function indexEntry(id: string, overrides: Partial<RelationIndexEntry> = {}): RelationIndexEntry {
  return {
    id,
    title: `Card ${id}`,
    status: "open",
    intent: "decide",
    urgency: "today",
    source_agent: "sage",
    relations: [],
    ...overrides,
  }
}

describe("inverseRelationKind & declaredRelationsOf", () => {
  test("maps inverse relation kinds accurately", () => {
    expect(inverseRelationKind("blocked_by")).toBe("blocks")
    expect(inverseRelationKind("blocks")).toBe("blocked_by")
    expect(inverseRelationKind("related")).toBe("related")
  })

  test("strips derived entries and deduplicates declared edges", () => {
    const cleaned = declaredRelationsOf([
      { card_id: "b", kind: "blocked_by" },
      { card_id: "c", kind: "blocks", derived: true },
      { card_id: "b", kind: "blocked_by" },
      { card_id: "d", kind: "related" },
    ])
    expect(cleaned).toEqual([
      { card_id: "b", kind: "blocked_by" },
      { card_id: "d", kind: "related" },
    ])
  })
})

describe("hydrateCardRelations (inverses & agent scoping)", () => {
  test("computes inverse edges without duplicating mutually declared relations", () => {
    const a = indexEntry("a", {
      relations: [
        { card_id: "b", kind: "blocked_by" },
        { card_id: "c", kind: "related" },
      ],
    })
    const b = indexEntry("b", { relations: [] })
    const c = indexEntry("c", { relations: [{ card_id: "a", kind: "related" }] })

    const hydrated = hydrateCardRelations([a, b, c], [a, b, c], { role: "owner", agentId: "owner" })
    const byId = new Map(hydrated.map((x) => [x.id, x]))

    expect(byId.get("a")!.relations).toEqual([
      { card_id: "b", kind: "blocked_by" },
      { card_id: "c", kind: "related" },
    ])
    expect(byId.get("a")!.relation_targets?.b).toMatchObject({ id: "b", title: "Card b", status: "open" })
    expect(byId.get("a")!.relation_targets?.c).toMatchObject({ id: "c", title: "Card c", status: "open" })

    // B gets derived blocks -> A even though B declared nothing.
    expect(byId.get("b")!.relations).toEqual([{ card_id: "a", kind: "blocks", derived: true }])
    expect(byId.get("b")!.relation_targets?.a).toMatchObject({ id: "a", title: "Card a" })

    // C already declared related -> A, so it is NOT duplicated with a derived copy.
    expect(byId.get("c")!.relations).toEqual([{ card_id: "a", kind: "related" }])
  })

  test("resolves cross-agent targets and derived edges for both owner and agent callers", () => {
    const sageCard = indexEntry("sage-1", {
      source_agent: "sage",
      title: "Sage deploy",
      relations: [
        { card_id: "atlas-1", kind: "blocked_by" },
        { card_id: "sage-2", kind: "related" },
      ],
    })
    const sageCard2 = indexEntry("sage-2", { source_agent: "sage", title: "Sage checklist" })
    const atlasCard = indexEntry("atlas-1", {
      source_agent: "atlas",
      title: "Atlas security audit",
      status: "open",
    })

    const all = [sageCard, sageCard2, atlasCard]

    // Owner sees cross-agent targets and cross-agent derived edges.
    const ownerView = hydrateCardRelations(all, all, { role: "owner", agentId: "owner" })
    const ownerSage = ownerView.find((c) => c.id === "sage-1")!
    const ownerAtlas = ownerView.find((c) => c.id === "atlas-1")!
    expect(ownerSage.relation_targets?.["atlas-1"]?.title).toBe("Atlas security audit")
    expect(ownerAtlas.relations).toEqual([{ card_id: "sage-1", kind: "blocks", derived: true }])
    expect(ownerAtlas.relation_targets?.["sage-1"]?.title).toBe("Sage deploy")

    // Agents also see cross-agent targets and derived inverses (read-only across all cards).
    const [sageView] = hydrateCardRelations([sageCard], all, { role: "agent", agentId: "sage" })
    expect(sageView.relations).toEqual([
      { card_id: "atlas-1", kind: "blocked_by" },
      { card_id: "sage-2", kind: "related" },
    ])
    expect(sageView.relation_targets?.["sage-2"]?.title).toBe("Sage checklist")
    expect(sageView.relation_targets?.["atlas-1"]?.title).toBe("Atlas security audit")

    const [atlasView] = hydrateCardRelations([atlasCard], all, { role: "agent", agentId: "atlas" })
    expect(atlasView.relations).toEqual([{ card_id: "sage-1", kind: "blocks", derived: true }])
    expect(atlasView.relation_targets?.["sage-1"]?.title).toBe("Sage deploy")
  })
})

describe("blocked derivation by blocker status", () => {
  test("treats non-terminal statuses as open blockers and terminal statuses as cleared", () => {
    const openStatuses: CardStatus[] = ["open", "responded", "snoozed"]
    const terminalStatuses: CardStatus[] = ["done", "resolved", "dismissed", "acknowledged", "withdrawn"]

    for (const status of openStatuses) {
      expect(isOpenBlockerStatus(status)).toBe(true)
      const card = {
        relations: [{ card_id: "blocker", kind: "blocked_by" as const }],
        relation_targets: {
          blocker: { id: "blocker", title: "Blocker", status, intent: "act" as const, urgency: "today" as const },
        },
      }
      expect(isCardBlocked(card)).toBe(true)
      expect(getOpenBlockers(card)).toHaveLength(1)
    }

    for (const status of terminalStatuses) {
      expect(isOpenBlockerStatus(status)).toBe(false)
      const card = {
        relations: [{ card_id: "blocker", kind: "blocked_by" as const }],
        relation_targets: {
          blocker: { id: "blocker", title: "Blocker", status, intent: "act" as const, urgency: "today" as const },
        },
      }
      expect(isCardBlocked(card)).toBe(false)
      expect(getOpenBlockers(card)).toHaveLength(0)
    }
  })

  test("ignores missing/redacted blockers and non-blocked_by relations", () => {
    const missingBlocker = {
      relations: [{ card_id: "missing-id", kind: "blocked_by" as const }],
      relation_targets: {},
    }
    expect(isCardBlocked(missingBlocker)).toBe(false)

    const blocksAndRelated = {
      relations: [
        { card_id: "down", kind: "blocks" as const },
        { card_id: "rel", kind: "related" as const },
      ],
      relation_targets: {
        down: { id: "down", title: "Down", status: "open" as const, intent: "act" as const, urgency: "today" as const },
        rel: { id: "rel", title: "Rel", status: "open" as const, intent: "know" as const, urgency: "normal" as const },
      },
    }
    expect(isCardBlocked(blocksAndRelated)).toBe(false)
  })
})

describe("groupDirectRelations", () => {
  test("groups relations cleanly and safely falls back on unknown kinds", () => {
    const grouped = groupDirectRelations([
      { card_id: "b1", kind: "blocked_by" },
      { card_id: "d1", kind: "blocks", derived: true },
      { card_id: "r1", kind: "related" },
      { card_id: "legacy", kind: "unknown_legacy" as unknown as CardRelation["kind"] },
    ])
    expect(grouped.blockedBy).toEqual([{ card_id: "b1", kind: "blocked_by" }])
    expect(grouped.blocks).toEqual([{ card_id: "d1", kind: "blocks", derived: true }])
    expect(grouped.related).toEqual([
      { card_id: "r1", kind: "related" },
      { card_id: "legacy", kind: "related" },
    ])
  })
})

describe("buildRelationChain", () => {
  test("builds linear upward and downward chains (A blocked_by B blocked_by C, A blocks D blocks E)", () => {
    const a = node("a", {
      relations: [
        { card_id: "b", kind: "blocked_by" },
        { card_id: "d", kind: "blocks" },
      ],
    })
    const b = node("b", { relations: [{ card_id: "c", kind: "blocked_by" }] })
    const c = node("c")
    const d = node("d", { relations: [{ card_id: "e", kind: "blocks" }] })
    const e = node("e")

    const graph = buildRelationGraph(a, [a, b, c, d, e])
    const chain = buildRelationChain("a", graph)

    expect(chain.hasCycle).toBe(false)
    expect(chain.truncated).toBe(false)
    expect(chain.blockedBy).toHaveLength(1)
    expect(chain.blockedBy[0].card_id).toBe("b")
    expect(chain.blockedBy[0].depth).toBe(1)
    expect(chain.blockedBy[0].children).toHaveLength(1)
    expect(chain.blockedBy[0].children[0].card_id).toBe("c")
    expect(chain.blockedBy[0].children[0].depth).toBe(2)

    expect(chain.blocks).toHaveLength(1)
    expect(chain.blocks[0].card_id).toBe("d")
    expect(chain.blocks[0].children).toHaveLength(1)
    expect(chain.blocks[0].children[0].card_id).toBe("e")
    expect(chain.blocks[0].children[0].depth).toBe(2)

    // Starting from C follows inverse blocks edges downward through B -> A -> D -> E.
    const fromC = buildRelationChain("c", graph)
    expect(fromC.blockedBy).toHaveLength(0)
    expect(fromC.blocks[0].card_id).toBe("b")
    expect(fromC.blocks[0].derived).toBe(true)
    expect(fromC.blocks[0].children[0].card_id).toBe("a")
    expect(fromC.blocks[0].children[0].children[0].card_id).toBe("d")
    expect(fromC.blocks[0].children[0].children[0].children[0].card_id).toBe("e")
  })

  test("handles branching DAGs without false cycle flags", () => {
    const a = node("a", {
      relations: [
        { card_id: "b", kind: "blocked_by" },
        { card_id: "c", kind: "blocked_by" },
      ],
    })
    const b = node("b", { relations: [{ card_id: "d", kind: "blocked_by" }] })
    const c = node("c", { relations: [{ card_id: "d", kind: "blocked_by" }] })
    const d = node("d")

    const chain = buildRelationChain("a", buildRelationGraph(a, [a, b, c, d]))
    expect(chain.hasCycle).toBe(false)
    expect(chain.blockedBy.map((n) => n.card_id)).toEqual(["b", "c"])
    expect(chain.blockedBy[0].children.map((n) => n.card_id)).toEqual(["d"])
    expect(chain.blockedBy[1].children.map((n) => n.card_id)).toEqual(["d"])
  })

  test("detects cycles and stops traversal with cycle flag", () => {
    const a = node("a", { relations: [{ card_id: "b", kind: "blocked_by" }] })
    const b = node("b", { relations: [{ card_id: "c", kind: "blocked_by" }] })
    const c = node("c", { relations: [{ card_id: "a", kind: "blocked_by" }] })

    const chain = buildRelationChain("a", buildRelationGraph(a, [a, b, c]))
    expect(chain.hasCycle).toBe(true)
    expect(chain.blockedBy[0].card_id).toBe("b")
    expect(chain.blockedBy[0].children[0].card_id).toBe("c")
    const cycleNode = chain.blockedBy[0].children[0].children[0]
    expect(cycleNode.card_id).toBe("a")
    expect(cycleNode.cycle).toBe(true)
    expect(cycleNode.children).toEqual([])
  })

  test("represents missing targets gracefully without crashing", () => {
    const a = node("a", {
      relations: [
        { card_id: "ghost-card", kind: "blocked_by" },
        { card_id: "b", kind: "blocked_by" },
      ],
    })
    const b = node("b", { relations: [{ card_id: "missing-root", kind: "blocked_by" }] })

    const chain = buildRelationChain("a", buildRelationGraph(a, [a, b]))
    expect(chain.hasCycle).toBe(false)
    expect(chain.blockedBy[0]).toMatchObject({ card_id: "ghost-card", missing: true, target: undefined, children: [] })
    expect(chain.blockedBy[1].children[0]).toMatchObject({
      card_id: "missing-root",
      missing: true,
      target: undefined,
      children: [],
    })
  })

  test("caps chain traversal at depth 10 by default and marks truncated", () => {
    const cards: ChainCardInput[] = []
    for (let i = 0; i <= 12; i++) {
      cards.push(
        node(`c${i}`, {
          relations: i < 12 ? [{ card_id: `c${i + 1}`, kind: "blocked_by" }] : [],
        }),
      )
    }
    const chain = buildRelationChain("c0", buildRelationGraph(cards[0], cards))
    expect(chain.truncated).toBe(true)

    let depth = 0
    let cur = chain.blockedBy[0]
    while (cur) {
      depth = cur.depth
      if (cur.children.length === 0) break
      cur = cur.children[0]
    }
    expect(depth).toBe(10)
    expect(cur.truncated).toBe(true)
    expect(cur.card_id).toBe("c10")
  })
})
