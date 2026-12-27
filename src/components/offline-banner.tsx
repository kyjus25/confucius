// Offline status banner, queued action list dialog, per-card queued badges,
// and conflict resolution controls. Progressive disclosure: renders nothing
// when online with an empty queue.

import * as React from "react"
import { Link } from "@tanstack/react-router"
import { AlertTriangleIcon, CloudOffIcon, ClockIcon, Loader2Icon, RefreshCwIcon, Trash2Icon, XIcon } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { cn } from "@/lib/utils"
import { relative } from "@/lib/format"
import { describeQueuedAction, type OfflineQueueItem } from "@/lib/offline-queue"
import {
  cancelOfflineAction,
  discardOfflineConflict,
  setOfflineQueueDialogOpen,
  syncOfflineQueueNow,
  useCardOfflineQueue,
  useOfflineState,
} from "@/lib/offline"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"

/** Compact badge for card rows, dashboard cards, and detail headers. */
export function CardQueuedBadge({ cardId, className }: { cardId: string; className?: string }) {
  const { hasQueued, hasConflict, items } = useCardOfflineQueue(cardId)
  if (!hasQueued && !hasConflict) return null
  if (hasConflict) {
    return (
      <Badge
        variant="outline"
        className={cn("h-5 gap-1 border-destructive/40 bg-destructive/10 px-1.5 text-[11px] font-medium text-destructive", className)}
      >
        <AlertTriangleIcon className="size-2.5" />
        Conflict
      </Badge>
    )
  }
  return (
    <Badge
      variant="outline"
      className={cn("h-5 gap-1 border-warning/40 bg-warning/10 px-1.5 text-[11px] font-medium text-warning", className)}
    >
      <ClockIcon className="size-2.5" />
      {items.length > 1 ? `Queued (${items.length})` : "Queued"}
    </Badge>
  )
}

function QueueItemRow({
  item,
  showCardLink,
  onNavigate,
}: {
  item: OfflineQueueItem
  showCardLink?: boolean
  onNavigate?: () => void
}) {
  const qc = useQueryClient()
  const { isOffline, syncing } = useOfflineState()
  const isConflict = item.status === "conflicted"
  const isSyncing = item.status === "syncing"
  const summary = describeQueuedAction(item)

  return (
    <li
      className={cn(
        "space-y-2 rounded-lg border p-3 text-xs",
        isConflict ? "border-destructive/40 bg-destructive/[0.04]" : "bg-muted/25",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          {showCardLink && (
            <Link
              to="/cards/$cardId"
              params={{ cardId: item.card_id }}
              onClick={onNavigate}
              className="block truncate font-medium text-foreground hover:underline underline-offset-4"
            >
              {item.card_title || item.card_id}
            </Link>
          )}
          <p className="text-foreground/90 [overflow-wrap:anywhere]">{summary}</p>
          <p className="text-[11px] text-muted-foreground tabular">Queued {relative(item.queued_at)}</p>
        </div>

        <Badge
          variant="outline"
          className={cn(
            "h-5 shrink-0 gap-1 px-1.5 text-[10px]",
            isConflict
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : isSyncing
                ? "border-primary/30 bg-primary/10 text-primary"
                : "border-warning/40 bg-warning/10 text-warning",
          )}
        >
          {isSyncing && <Loader2Icon className="size-2.5 animate-spin" />}
          {isConflict ? "Conflict" : isSyncing ? "Syncing" : "Queued"}
        </Badge>
      </div>

      {isConflict && item.conflict && (
        <p className="text-[11px] leading-relaxed text-destructive [overflow-wrap:anywhere]">
          {item.conflict.message}
          {item.conflict.serverCard ? ` Current status: ${item.conflict.serverCard.status}.` : ""}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
        {isConflict ? (
          <>
            {item.conflict?.canForce && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={isOffline || syncing}
                onClick={() => void syncOfflineQueueNow(qc, { forceItemId: item.id })}
              >
                Keep mine
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              disabled={isSyncing}
              onClick={() => discardOfflineConflict(item.id)}
            >
              <Trash2Icon className="size-3" />
              Discard
            </Button>
          </>
        ) : (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={isSyncing}
            onClick={() => cancelOfflineAction(item.id)}
          >
            <XIcon className="size-3" />
            Cancel
          </Button>
        )}
      </div>
    </li>
  )
}

/** Inline notice inside CardDetailContent / CardRowExpanded so queued actions
 * and conflicts are visible alongside the card's normal actions. */
export function CardOfflineQueueNotice({ cardId }: { cardId: string }) {
  const { items, hasConflict } = useCardOfflineQueue(cardId)
  if (items.length === 0) return null

  return (
    <Alert className={cn(hasConflict ? "border-destructive/40 bg-destructive/[0.04]" : "border-warning/40 bg-warning/8")}>
      {hasConflict ? <AlertTriangleIcon className="size-4 text-destructive" /> : <ClockIcon className="size-4 text-warning" />}
      <AlertTitle className="text-sm">
        {hasConflict ? "Queued action conflict" : items.length === 1 ? "Action queued for sync" : `${items.length} actions queued for sync`}
      </AlertTitle>
      <AlertDescription className="mt-2">
        <ul className="space-y-2">
          {items.map((item) => (
            <QueueItemRow key={item.id} item={item} />
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  )
}

/** Top banner inside SidebarInset. Renders nothing when online with no queued items. */
export function OfflineBanner() {
  const qc = useQueryClient()
  const { isOffline, pendingCount, conflictCount, syncing } = useOfflineState()
  const total = pendingCount + conflictCount
  if (!isOffline && total === 0) return null

  const label = isOffline
    ? total > 0
      ? `Offline, showing saved cards (${total} queued)`
      : "Offline, showing saved cards"
    : conflictCount > 0
      ? conflictCount === 1
        ? "1 queued action has a conflict"
        : `${conflictCount} queued actions have conflicts`
      : syncing
        ? "Syncing queued actions..."
        : pendingCount === 1
          ? "1 queued action ready to sync"
          : `${pendingCount} queued actions ready to sync`

  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs sm:px-4",
        conflictCount > 0 && !isOffline
          ? "border-destructive/30 bg-destructive/[0.06] text-destructive"
          : "border-warning/30 bg-warning/10 text-foreground",
      )}
    >
      <button
        type="button"
        onClick={() => setOfflineQueueDialogOpen(true)}
        className="flex min-w-0 flex-1 items-center gap-2 text-left hover:underline underline-offset-4"
      >
        {conflictCount > 0 && !isOffline ? (
          <AlertTriangleIcon className="size-3.5 shrink-0 text-destructive" />
        ) : syncing ? (
          <Loader2Icon className="size-3.5 shrink-0 animate-spin text-primary" />
        ) : (
          <CloudOffIcon className="size-3.5 shrink-0 text-warning" />
        )}
        <span className="truncate font-medium">{label}</span>
      </button>

      <div className="flex shrink-0 items-center gap-1.5">
        {!isOffline && pendingCount > 0 && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={syncing}
            onClick={() => void syncOfflineQueueNow(qc)}
          >
            <RefreshCwIcon className={cn("size-3", syncing && "animate-spin")} />
            Sync
          </Button>
        )}
        {total > 0 && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => setOfflineQueueDialogOpen(true)}
          >
            {conflictCount > 0 ? "Review" : "View queue"}
          </Button>
        )}
      </div>
    </div>
  )
}

/** Simple queue list modal opened by tapping the offline banner or header chip. */
export function OfflineQueueDialog() {
  const qc = useQueryClient()
  const { isOffline, queue, pendingCount, syncing, queueDialogOpen } = useOfflineState()

  return (
    <Dialog open={queueDialogOpen} onOpenChange={setOfflineQueueDialogOpen}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Offline queue</DialogTitle>
          <DialogDescription>
            {isOffline
              ? "Offline, showing saved cards. Queued actions sync automatically when you reconnect."
              : "Queued actions replay in order. Conflicts require review so responded or closed cards are never overwritten."}
          </DialogDescription>
        </DialogHeader>

        {queue.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
            No queued actions.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {queue.map((item) => (
              <QueueItemRow
                key={item.id}
                item={item}
                showCardLink
                onNavigate={() => setOfflineQueueDialogOpen(false)}
              />
            ))}
          </ul>
        )}

        <DialogFooter className="gap-2">
          {!isOffline && pendingCount > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={syncing}
              onClick={() => void syncOfflineQueueNow(qc)}
            >
              <RefreshCwIcon className={cn("size-3.5", syncing && "animate-spin")} />
              Sync now
            </Button>
          )}
          <Button type="button" size="sm" onClick={() => setOfflineQueueDialogOpen(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Reusable queue list component for Settings -> Offline & sync. */
export function OfflineQueueList() {
  const { queue } = useOfflineState()
  if (queue.length === 0) {
    return <p className="text-xs text-muted-foreground">No queued actions.</p>
  }
  return (
    <ul className="space-y-2">
      {queue.map((item) => (
        <QueueItemRow key={item.id} item={item} showCardLink />
      ))}
    </ul>
  )
}
