import * as React from "react"
import { Link } from "@tanstack/react-router"
import { CornerDownRightIcon, GitBranchIcon, Repeat2Icon, TriangleAlertIcon } from "lucide-react"
import type { Card, CardRelation } from "@/lib/types"
import {
  buildRelationChain,
  buildRelationGraph,
  groupDirectRelations,
  type ChainCardInput,
  type RelationChainNode,
} from "@/lib/relations"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { CardStatusChip, intentMeta } from "./meta"

interface RelationItemActionProps {
  cardId: string
  title: string
  intent?: Card["intent"]
  status: Card["status"] | string
  cycle?: boolean
  depth?: number
  onOpenCard?: (cardId: string) => void
  onNavigate?: () => void
}

function RelationCardRow({
  cardId,
  title,
  intent,
  status,
  cycle,
  depth = 1,
  onOpenCard,
  onNavigate,
}: RelationItemActionProps) {
  const meta = (intent ? intentMeta[intent] : undefined) ?? intentMeta.note
  const Icon = meta.icon
  const content = (
    <>
      {depth > 1 && <CornerDownRightIcon className="size-3 shrink-0 text-muted-foreground/60" aria-hidden />}
      <Icon className={cn("size-3.5 shrink-0", meta.cls)} aria-hidden />
      <span className="min-w-0 flex-1 leading-snug font-medium text-foreground [overflow-wrap:anywhere] line-clamp-2">
        {title}
      </span>
      <span className="flex shrink-0 items-center gap-1">
        {cycle && (
          <Badge
            variant="outline"
            className="h-5 gap-1 border-warning/40 bg-warning/10 px-1.5 text-[10px] font-medium text-warning"
          >
            <Repeat2Icon className="size-2.5" />
            Cycle
          </Badge>
        )}
        <CardStatusChip status={status} />
      </span>
    </>
  )

  const rowClass =
    "flex w-full min-w-0 items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left text-xs transition-colors hover:border-border/70 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"

  if (onOpenCard) {
    return (
      <button type="button" onClick={() => onOpenCard(cardId)} className={cn(rowClass, "cursor-pointer")}>
        {content}
      </button>
    )
  }

  return (
    <Link to="/cards/$cardId" params={{ cardId }} onClick={onNavigate} className={rowClass}>
      {content}
    </Link>
  )
}

function MissingRelationRow({
  cardId,
  depth = 1,
  cycle,
}: {
  cardId: string
  depth?: number
  cycle?: boolean
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg border border-dashed border-border/70 bg-muted/20 px-2 py-1.5 text-xs text-muted-foreground">
      {depth > 1 && <CornerDownRightIcon className="size-3 shrink-0 text-muted-foreground/60" aria-hidden />}
      <TriangleAlertIcon className="size-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
      <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={cardId}>
        {cardId}
      </span>
      <span className="flex shrink-0 items-center gap-1">
        {cycle && (
          <Badge
            variant="outline"
            className="h-5 gap-1 border-warning/40 bg-warning/10 px-1.5 text-[10px] font-medium text-warning"
          >
            <Repeat2Icon className="size-2.5" />
            Cycle
          </Badge>
        )}
        <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-normal text-muted-foreground">
          Unavailable
        </Badge>
      </span>
    </div>
  )
}

function ChainNodeList({
  nodes,
  onOpenCard,
  onNavigate,
}: {
  nodes: readonly RelationChainNode[]
  onOpenCard?: (cardId: string) => void
  onNavigate?: () => void
}) {
  return (
    <ul className="space-y-1">
      {nodes.map((node, idx) => {
        // Cap visual indent past depth 4 so deep chains stay single-column on 390px viewports.
        const indentClass =
          node.depth <= 3
            ? "ml-2.5 border-l border-border/70 pl-2.5"
            : node.depth <= 5
              ? "ml-1.5 border-l border-border/60 pl-2"
              : "ml-1 border-l border-border/50 pl-1.5"

        return (
          <li key={`${node.card_id}-${node.depth}-${idx}`} className="min-w-0 space-y-1">
            {node.missing || !node.target ? (
              <MissingRelationRow cardId={node.card_id} depth={node.depth} cycle={node.cycle} />
            ) : (
              <RelationCardRow
                cardId={node.target.id}
                title={node.target.title}
                intent={node.target.intent}
                status={node.target.status}
                cycle={node.cycle}
                depth={node.depth}
                onOpenCard={onOpenCard}
                onNavigate={onNavigate}
              />
            )}
            {node.children.length > 0 && (
              <div className={indentClass}>
                <ChainNodeList nodes={node.children} onOpenCard={onOpenCard} onNavigate={onNavigate} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function RelatedList({
  relations,
  targets,
  onOpenCard,
  onNavigate,
}: {
  relations: readonly CardRelation[]
  targets: Card["relation_targets"]
  onOpenCard?: (cardId: string) => void
  onNavigate?: () => void
}) {
  return (
    <ul className="space-y-1">
      {relations.map((rel) => {
        const target = targets?.[rel.card_id]
        return (
          <li key={rel.card_id} className="min-w-0">
            {target ? (
              <RelationCardRow
                cardId={target.id}
                title={target.title}
                intent={target.intent}
                status={target.status}
                onOpenCard={onOpenCard}
                onNavigate={onNavigate}
              />
            ) : (
              <MissingRelationRow cardId={rel.card_id} />
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function CardRelationsSection({
  card,
  allCards,
  onOpenCard,
  onNavigate,
}: {
  card: Card
  allCards?: readonly ChainCardInput[]
  onOpenCard?: (cardId: string) => void
  onNavigate?: () => void
}) {
  const grouped = React.useMemo(() => groupDirectRelations(card.relations), [card.relations])
  const totalCount = grouped.blockedBy.length + grouped.blocks.length + grouped.related.length

  const graph = React.useMemo(() => {
    if (totalCount === 0) return null
    return buildRelationGraph(card, allCards)
  }, [card, allCards, totalCount])

  const chain = React.useMemo(() => {
    if (!graph || (grouped.blockedBy.length === 0 && grouped.blocks.length === 0)) {
      return { rootId: card.id, blockedBy: [], blocks: [], hasCycle: false, truncated: false }
    }
    return buildRelationChain(card.id, graph)
  }, [card.id, graph, grouped.blockedBy.length, grouped.blocks.length])

  const resolvedTargets = React.useMemo(() => {
    const map: Record<string, NonNullable<Card["relation_targets"]>[string]> = { ...(card.relation_targets ?? {}) }
    if (graph) {
      for (const [id, entry] of graph.entries()) {
        if (!map[id]) {
          map[id] = {
            id: entry.id,
            title: entry.title,
            status: entry.status,
            intent: entry.intent,
            urgency: entry.urgency,
          }
        }
      }
    }
    return map
  }, [card.relation_targets, graph])

  if (totalCount === 0) return null

  return (
    <section className="min-w-0 space-y-3" aria-label="Relations">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
        <GitBranchIcon className="size-3.5" />
        Relations ({totalCount})
      </h3>

      <div className="space-y-3.5">
        {chain.blockedBy.length > 0 && (
          <div className="min-w-0 space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">Blocked by</p>
            <ChainNodeList nodes={chain.blockedBy} onOpenCard={onOpenCard} onNavigate={onNavigate} />
          </div>
        )}

        {chain.blocks.length > 0 && (
          <div className="min-w-0 space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">Blocks</p>
            <ChainNodeList nodes={chain.blocks} onOpenCard={onOpenCard} onNavigate={onNavigate} />
          </div>
        )}

        {grouped.related.length > 0 && (
          <div className="min-w-0 space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">Related</p>
            <RelatedList
              relations={grouped.related}
              targets={resolvedTargets}
              onOpenCard={onOpenCard}
              onNavigate={onNavigate}
            />
          </div>
        )}
      </div>

      {(chain.hasCycle || chain.truncated) && (
        <div className="space-y-1 text-[11px] text-muted-foreground">
          {chain.hasCycle && <p>Cycle detected. Stopped at repeated card.</p>}
          {chain.truncated && <p>Chain capped at 10 levels.</p>}
        </div>
      )}
    </section>
  )
}
