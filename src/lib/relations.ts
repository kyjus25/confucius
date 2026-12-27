// Pure card relation helpers shared between server read-time hydration
// and UI chain/blocked rendering.

import {
  RELATION_CHAIN_MAX_DEPTH,
  RELATION_KINDS,
  type Card,
  type CardIntent,
  type CardRelation,
  type CardRelationInput,
  type CardStatus,
  type RelationKind,
  type RelationTargetSummary,
  type Urgency,
} from "./types"

export const TERMINAL_CARD_STATUSES: readonly CardStatus[] = [
  "done",
  "resolved",
  "dismissed",
  "acknowledged",
  "withdrawn",
] as const

export function isRelationKind(value: unknown): value is RelationKind {
  return typeof value === "string" && (RELATION_KINDS as readonly string[]).includes(value)
}

export function inverseRelationKind(kind: RelationKind): RelationKind {
  if (kind === "blocked_by") return "blocks"
  if (kind === "blocks") return "blocked_by"
  return "related"
}

export function isTerminalStatus(status: unknown): boolean {
  return typeof status === "string" && (TERMINAL_CARD_STATUSES as readonly string[]).includes(status)
}

/** A blocker is open when its status is known and not terminal
 * (done, resolved, dismissed, acknowledged, withdrawn). */
export function isOpenBlockerStatus(status: unknown): boolean {
  if (typeof status !== "string" || !status) return false
  return !isTerminalStatus(status)
}

export interface RelationIndexEntry {
  id: string
  title: string
  status: CardStatus
  intent: CardIntent
  urgency: Urgency
  source_agent: string
  relations: CardRelationInput[]
}

export interface RelationScope {
  role: "owner" | "agent"
  agentId: string
}

/** Strip derived inverse edges so only declared relations are persisted. */
export function declaredRelationsOf(relations: readonly CardRelation[] | undefined): CardRelationInput[] {
  if (!Array.isArray(relations)) return []
  const seen = new Set<string>()
  const out: CardRelationInput[] = []
  for (const r of relations) {
    if (!r || r.derived || typeof r.card_id !== "string" || !r.card_id.trim() || !isRelationKind(r.kind)) continue
    const card_id = r.card_id.trim()
    const key = `${card_id}:${r.kind}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ card_id, kind: r.kind })
  }
  return out
}

/** Compute inverse edges and resolved relation_targets for a set of cards,
 * enforcing principal visibility (owner sees all; agent sees only own cards
 * for both inverse edges and target summaries). */
export function hydrateCardRelations<T extends { id: string; relations?: readonly CardRelation[] }>(
  cards: readonly T[],
  index: readonly RelationIndexEntry[],
  scope: RelationScope,
): (Omit<T, "relations" | "relation_targets"> & {
  relations: CardRelation[]
  relation_targets: Record<string, RelationTargetSummary>
})[] {
  const visible =
    scope.role === "owner" ? index : index.filter((entry) => entry.source_agent === scope.agentId)

  const summaryById = new Map<string, RelationTargetSummary>()
  const incomingByTarget = new Map<string, CardRelation[]>()

  for (const entry of visible) {
    summaryById.set(entry.id, {
      id: entry.id,
      title: entry.title,
      status: entry.status,
      intent: entry.intent,
      urgency: entry.urgency,
    })
    const declared = declaredRelationsOf(entry.relations)
    for (const rel of declared) {
      if (rel.card_id === entry.id) continue
      const inverse: CardRelation = {
        card_id: entry.id,
        kind: inverseRelationKind(rel.kind),
        derived: true,
      }
      const list = incomingByTarget.get(rel.card_id)
      if (list) list.push(inverse)
      else incomingByTarget.set(rel.card_id, [inverse])
    }
  }

  return cards.map((card) => {
    const declared = declaredRelationsOf(card.relations).filter((r) => r.card_id !== card.id)
    const seen = new Set(declared.map((r) => `${r.card_id}:${r.kind}`))
    const merged: CardRelation[] = [...declared]

    for (const inc of incomingByTarget.get(card.id) ?? []) {
      if (inc.card_id === card.id) continue
      const key = `${inc.card_id}:${inc.kind}`
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(inc)
    }

    const relation_targets: Record<string, RelationTargetSummary> = {}
    for (const rel of merged) {
      const target = summaryById.get(rel.card_id)
      if (target) relation_targets[rel.card_id] = target
    }

    return {
      ...card,
      relations: merged,
      relation_targets,
    }
  })
}

/** Return resolved targets that are actively blocking this card (status not terminal). */
export function getOpenBlockers(
  card: Pick<Card, "relations" | "relation_targets">,
  cardsById?: ReadonlyMap<string, Pick<Card, "id" | "title" | "status" | "intent" | "urgency">>,
): RelationTargetSummary[] {
  const relations = Array.isArray(card.relations) ? card.relations : []
  const targets = card.relation_targets ?? {}
  const seen = new Set<string>()
  const blockers: RelationTargetSummary[] = []

  for (const rel of relations) {
    if (!rel || rel.kind !== "blocked_by" || typeof rel.card_id !== "string" || !rel.card_id) continue
    if (seen.has(rel.card_id)) continue
    seen.add(rel.card_id)

    const live = cardsById?.get(rel.card_id)
    const summary = targets[rel.card_id]
    const status = live?.status ?? summary?.status
    if (!isOpenBlockerStatus(status)) continue

    blockers.push(
      live
        ? {
            id: live.id,
            title: live.title,
            status: live.status,
            intent: live.intent,
            urgency: live.urgency,
          }
        : summary!,
    )
  }

  return blockers
}

/** True when a card has at least one visible open blocker. */
export function isCardBlocked(
  card: Pick<Card, "relations" | "relation_targets">,
  cardsById?: ReadonlyMap<string, Pick<Card, "id" | "title" | "status" | "intent" | "urgency">>,
): boolean {
  return getOpenBlockers(card, cardsById).length > 0
}

export interface GroupedRelations {
  blockedBy: CardRelation[]
  blocks: CardRelation[]
  related: CardRelation[]
}

/** Group direct relations into Blocked by, Blocks, and Related.
 * Unknown/legacy kinds safely fall back into Related without throwing. */
export function groupDirectRelations(relations: readonly CardRelation[] | undefined): GroupedRelations {
  const groups: GroupedRelations = { blockedBy: [], blocks: [], related: [] }
  if (!Array.isArray(relations)) return groups
  const seen = new Set<string>()
  for (const rel of relations) {
    if (!rel || typeof rel.card_id !== "string" || !rel.card_id.trim()) continue
    const kind: RelationKind = isRelationKind(rel.kind) ? rel.kind : "related"
    const key = `${rel.card_id}:${kind}`
    if (seen.has(key)) continue
    seen.add(key)
    const normalized: CardRelation = rel.derived ? { card_id: rel.card_id, kind, derived: true } : { card_id: rel.card_id, kind }
    if (kind === "blocked_by") groups.blockedBy.push(normalized)
    else if (kind === "blocks") groups.blocks.push(normalized)
    else groups.related.push(normalized)
  }
  return groups
}

export interface ChainCardInput {
  id: string
  title: string
  status: CardStatus
  intent: CardIntent
  urgency: Urgency
  relations?: readonly CardRelation[]
  relation_targets?: Record<string, RelationTargetSummary>
}

export interface RelationChainNode {
  card_id: string
  depth: number
  target?: RelationTargetSummary
  missing: boolean
  derived?: boolean
  cycle?: boolean
  truncated?: boolean
  children: RelationChainNode[]
}

export interface RelationChain {
  rootId: string
  blockedBy: RelationChainNode[]
  blocks: RelationChainNode[]
  hasCycle: boolean
  truncated: boolean
}

/** Build a lookup map for chain traversal from the active card and optional full card list. */
export function buildRelationGraph(
  card: ChainCardInput,
  allCards?: readonly ChainCardInput[],
): Map<string, ChainCardInput> {
  const map = new Map<string, ChainCardInput>()
  if (allCards) {
    for (const c of allCards) map.set(c.id, c)
  }
  map.set(card.id, card)
  if (card.relation_targets) {
    for (const [id, summary] of Object.entries(card.relation_targets)) {
      if (!map.has(id)) {
        map.set(id, { ...summary, relations: [] })
      }
    }
  }
  return map
}

interface DirectedEdge {
  card_id: string
  derived?: boolean
}

/** Follow blocked_by edges upward and blocks edges downward from rootId,
 * guarding against cycles (visited path set) and bounding recursion to maxDepth. */
export function buildRelationChain(
  rootId: string,
  cardsById: ReadonlyMap<string, ChainCardInput>,
  opts?: { maxDepth?: number },
): RelationChain {
  const maxDepth = Math.max(1, opts?.maxDepth ?? RELATION_CHAIN_MAX_DEPTH)

  const blockedByEdges = new Map<string, DirectedEdge[]>()
  const blocksEdges = new Map<string, DirectedEdge[]>()
  const targetsById = new Map<string, RelationTargetSummary>()

  const addEdge = (map: Map<string, DirectedEdge[]>, from: string, to: string, derived?: boolean) => {
    if (from === to) return
    const list = map.get(from) ?? []
    const existing = list.find((e) => e.card_id === to)
    if (existing) {
      // Declared edge takes precedence over derived edge.
      if (!derived) existing.derived = undefined
      return
    }
    list.push(derived ? { card_id: to, derived: true } : { card_id: to })
    map.set(from, list)
  }

  for (const card of cardsById.values()) {
    targetsById.set(card.id, {
      id: card.id,
      title: card.title,
      status: card.status,
      intent: card.intent,
      urgency: card.urgency,
    })
    if (card.relation_targets) {
      for (const [id, summary] of Object.entries(card.relation_targets)) {
        if (!targetsById.has(id)) targetsById.set(id, summary)
      }
    }
  }

  for (const card of cardsById.values()) {
    const rels = Array.isArray(card.relations) ? card.relations : []
    for (const rel of rels) {
      if (!rel || typeof rel.card_id !== "string" || !rel.card_id || rel.card_id === card.id) continue
      if (rel.kind === "blocked_by") {
        addEdge(blockedByEdges, card.id, rel.card_id, rel.derived)
        if (!rel.derived) addEdge(blocksEdges, rel.card_id, card.id, true)
      } else if (rel.kind === "blocks") {
        addEdge(blocksEdges, card.id, rel.card_id, rel.derived)
        if (!rel.derived) addEdge(blockedByEdges, rel.card_id, card.id, true)
      }
    }
  }

  let hasCycle = false
  let truncated = false

  const walk = (
    edgeMap: Map<string, DirectedEdge[]>,
    currentId: string,
    depth: number,
    path: Set<string>,
  ): RelationChainNode[] => {
    const edges = edgeMap.get(currentId) ?? []
    const nodes: RelationChainNode[] = []

    for (const edge of edges) {
      const target = targetsById.get(edge.card_id)
      const missing = !target

      if (path.has(edge.card_id)) {
        hasCycle = true
        nodes.push({
          card_id: edge.card_id,
          depth,
          target,
          missing,
          derived: edge.derived,
          cycle: true,
          children: [],
        })
        continue
      }

      const nextEdges = missing ? [] : (edgeMap.get(edge.card_id) ?? [])
      if (depth >= maxDepth) {
        const hitLimit = nextEdges.length > 0
        if (hitLimit) truncated = true
        nodes.push({
          card_id: edge.card_id,
          depth,
          target,
          missing,
          derived: edge.derived,
          truncated: hitLimit || undefined,
          children: [],
        })
        continue
      }

      const nextPath = new Set(path)
      nextPath.add(edge.card_id)
      const children = missing ? [] : walk(edgeMap, edge.card_id, depth + 1, nextPath)

      nodes.push({
        card_id: edge.card_id,
        depth,
        target,
        missing,
        derived: edge.derived,
        children,
      })
    }

    return nodes
  }

  const rootPath = new Set([rootId])
  const blockedBy = walk(blockedByEdges, rootId, 1, rootPath)
  const blocks = walk(blocksEdges, rootId, 1, rootPath)

  return {
    rootId,
    blockedBy,
    blocks,
    hasCycle,
    truncated,
  }
}
