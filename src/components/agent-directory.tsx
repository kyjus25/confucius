import * as React from "react"
import { Link } from "@tanstack/react-router"
import {
  ArrowUpRightIcon,
  BanIcon,
  CheckIcon,
  ChevronDownIcon,
  KeyRoundIcon,
  RefreshCwIcon,
  SendIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
} from "lucide-react"
import type { Agent, AgentCapability, AgentCardStats, CardIntent } from "@/lib/types"
import { dateTime, relative } from "@/lib/format"
import { cn } from "@/lib/utils"
import { AgentAvatar } from "@/components/card/meta"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

export type AgentKeyStatus = "active" | "revoked" | "none"
export type AgentWakeStatus = "wake-secret" | "wake" | "polling"

export interface NormalizedAgentDirectoryItem {
  id: string
  name: string
  description: string
  keyPrefix: string
  keyStatus: AgentKeyStatus
  keyRevokedAt: string | null
  wakeStatus: AgentWakeStatus
  wakeLabel: string
  wakeDetail: string
  lastSeenRelative: string
  lastSeenExact: string | null
  lastActivityRelative: string | null
  lastActivityExact: string | null
  createdAtExact: string | null
  scopeLabel: string
  summaryChips: string[]
  allowedCapabilities: AgentCapability[]
  deniedCapabilities: AgentCapability[]
  stats: Pick<AgentCardStats, "open" | "responded" | "snoozed" | "done" | "total">
  intentBreakdown: { intent: CardIntent; label: string; count: number }[]
}

const SCOPE_LABELS: Record<string, string> = {
  "read-all-write-own": "Read all, write own",
}

const INTENT_ORDER: { intent: CardIntent; label: string }[] = [
  { intent: "decide", label: "Decide" },
  { intent: "act", label: "Act" },
  { intent: "know", label: "Know" },
  { intent: "track", label: "Track" },
  { intent: "note", label: "Note" },
]

const SUMMARY_CAPABILITY_SHORT_LABELS: Record<string, string> = {
  "cards:read_all": "Read all",
  "cards:push": "Push",
  "cards:patch_own": "Patch own",
  "decisions:poll": "Poll decisions",
  "chat:post": "Chat",
}

function safeIsoDate(iso: string | null | undefined): string | null {
  if (!iso || typeof iso !== "string") return null
  const ms = new Date(iso).getTime()
  if (Number.isNaN(ms)) return null
  return iso
}

export function safeRelative(iso: string | null | undefined, now = Date.now()): string | null {
  const valid = safeIsoDate(iso)
  return valid ? relative(valid, now) : null
}

export function normalizeAgentDirectoryItem(
  agent: Agent,
  now = Date.now(),
): NormalizedAgentDirectoryItem {
  const keyStatus: AgentKeyStatus = agent.keyRevoked
    ? "revoked"
    : agent.hasKey === true || (agent.hasKey === undefined && Boolean(agent.keyPrefix))
      ? "active"
      : "none"

  const hasWakeUrl = agent.hasWakeUrl ?? Boolean(agent.wakeUrl)
  const hasWakeSecret = agent.hasWakeSecret ?? Boolean(agent.hasWakeToken)
  const wakeStatus: AgentWakeStatus = hasWakeUrl
    ? hasWakeSecret
      ? "wake-secret"
      : "wake"
    : "polling"
  const wakeLabel = hasWakeUrl ? "Wake" : "Polling"
  const wakeDetail =
    wakeStatus === "wake-secret"
      ? "Wake URL and secret configured"
      : wakeStatus === "wake"
        ? "Wake URL configured, no secret"
        : "No wake URL, polls for decisions"

  const rawStats = agent.stats
  const stats = {
    open: Number(rawStats?.open) || 0,
    responded: Number(rawStats?.responded) || 0,
    snoozed: Number(rawStats?.snoozed) || 0,
    done: Number(rawStats?.done) || 0,
    total: Number(rawStats?.total) || 0,
  }

  const intentBreakdown = INTENT_ORDER.map(({ intent, label }) => ({
    intent,
    label,
    count: Number(rawStats?.byIntent?.[intent]) || 0,
  })).filter((item) => item.count > 0)

  const capabilities = Array.isArray(agent.capabilities)
    ? agent.capabilities.filter(
        (c): c is AgentCapability =>
          Boolean(c) && typeof c.id === "string" && typeof c.label === "string" && typeof c.allowed === "boolean",
      )
    : []

  const allowedCapabilities = capabilities.filter((c) => c.allowed)
  const deniedCapabilities = capabilities.filter((c) => !c.allowed)

  const scopeKey = typeof agent.scope === "string" && agent.scope.trim() ? agent.scope.trim() : "read-all-write-own"
  const scopeLabel = SCOPE_LABELS[scopeKey] ?? scopeKey

  const summaryChips: string[] = []
  for (const cap of allowedCapabilities) {
    const shortLabel = SUMMARY_CAPABILITY_SHORT_LABELS[cap.id]
    if (shortLabel) summaryChips.push(shortLabel)
  }

  const validLastSeen = safeIsoDate(agent.lastSeen)
  const validLastActivity = safeIsoDate(agent.lastCardActivity)
  const validCreatedAt = safeIsoDate(agent.createdAt)
  const validRevokedAt = safeIsoDate(agent.keyRevokedAt)

  return {
    id: agent.id,
    name: agent.name || agent.id,
    description: agent.description || "",
    keyPrefix: agent.keyPrefix || "",
    keyStatus,
    keyRevokedAt: validRevokedAt,
    wakeStatus,
    wakeLabel,
    wakeDetail,
    lastSeenRelative: validLastSeen ? relative(validLastSeen, now) : "Never",
    lastSeenExact: validLastSeen ? dateTime(validLastSeen) : null,
    lastActivityRelative: validLastActivity ? relative(validLastActivity, now) : null,
    lastActivityExact: validLastActivity ? dateTime(validLastActivity) : null,
    createdAtExact: validCreatedAt ? dateTime(validCreatedAt) : null,
    scopeLabel,
    summaryChips,
    allowedCapabilities,
    deniedCapabilities,
    stats,
    intentBreakdown,
  }
}

export function AgentDirectoryCard({
  agent,
  busyAction,
  onTestPush,
  onRotateKey,
  onRequestRevoke,
}: {
  agent: Agent
  busyAction: "test-push" | "rotate" | "revoke" | null
  onTestPush: (agent: Agent) => void
  onRotateKey: (agent: Agent) => void
  onRequestRevoke: (agent: Agent) => void
}) {
  const [detailsOpen, setDetailsOpen] = React.useState(false)
  const item = normalizeAgentDirectoryItem(agent)
  const busy = busyAction !== null

  return (
    <Card className="py-4 shadow-none sm:py-5">
      <CardContent className="space-y-4 px-4 sm:px-5">
        {/* Identity & status header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <AgentAvatar id={item.id} className="size-10 shrink-0 rounded-xl text-sm" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-semibold tracking-tight text-foreground">
                  {item.name}
                </h2>
                {item.keyStatus === "revoked" && (
                  <Badge
                    variant="outline"
                    className="border-destructive/40 bg-destructive/10 text-[11px] font-medium text-destructive"
                  >
                    Key revoked
                  </Badge>
                )}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          item.wakeStatus === "wake-secret"
                            ? "bg-success"
                            : item.wakeStatus === "wake"
                              ? "bg-warning"
                              : "bg-muted-foreground/40",
                        )}
                      />
                      {item.wakeLabel}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{item.wakeDetail}</TooltipContent>
                </Tooltip>
              </div>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                <code className="font-mono text-foreground/80">{item.id}</code>
                <span aria-hidden="true">·</span>
                <span title={item.lastSeenExact ?? undefined}>Seen {item.lastSeenRelative}</span>
                {item.lastActivityRelative && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span title={item.lastActivityExact ?? undefined}>
                      Card activity {item.lastActivityRelative}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <Button size="sm" variant="outline" asChild className="shrink-0">
            <Link to="/inbox" search={{ agent: item.id }}>
              View cards
              <ArrowUpRightIcon className="size-3.5" />
            </Link>
          </Button>
        </div>

        {/* Card counts */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Link
            to="/inbox"
            search={{ agent: item.id }}
            className="rounded-lg border bg-muted/25 px-3 py-2 transition-colors hover:bg-muted/50"
          >
            <span className="block text-[11px] text-muted-foreground">Open</span>
            <span
              className={cn(
                "text-base font-semibold tabular",
                item.stats.open > 0 ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {item.stats.open}
            </span>
          </Link>
          <Link
            to="/inbox"
            search={{ agent: item.id, view: "responded" }}
            className="rounded-lg border bg-muted/25 px-3 py-2 transition-colors hover:bg-muted/50"
          >
            <span className="block text-[11px] text-muted-foreground">Responded</span>
            <span
              className={cn(
                "text-base font-semibold tabular",
                item.stats.responded > 0 ? "text-primary" : "text-muted-foreground",
              )}
            >
              {item.stats.responded}
            </span>
          </Link>
          <Link
            to="/inbox"
            search={{ agent: item.id, view: "done" }}
            className="rounded-lg border bg-muted/25 px-3 py-2 transition-colors hover:bg-muted/50"
          >
            <span className="block text-[11px] text-muted-foreground">Done</span>
            <span className="text-base font-semibold text-muted-foreground tabular">
              {item.stats.done}
            </span>
          </Link>
          <Link
            to="/inbox"
            search={{ agent: item.id }}
            className="rounded-lg border bg-muted/25 px-3 py-2 transition-colors hover:bg-muted/50"
          >
            <span className="block text-[11px] text-muted-foreground">Total</span>
            <span className="text-base font-semibold text-foreground tabular">
              {item.stats.total}
            </span>
          </Link>
        </div>

        {/* Key prefix + Scope summary + Progressive disclosure */}
        <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs",
                item.keyStatus === "revoked"
                  ? "border-destructive/30 bg-destructive/5 text-destructive"
                  : "bg-muted/30 text-muted-foreground",
              )}
            >
              <KeyRoundIcon className="size-3 shrink-0" />
              {item.keyPrefix ? (
                <code className="font-mono text-[11px]">{item.keyPrefix}</code>
              ) : (
                <span>No key</span>
              )}
              {item.keyStatus === "revoked" && <span className="text-[11px] font-medium">Revoked</span>}
            </span>

            <Badge variant="outline" className="gap-1 font-normal">
              <ShieldCheckIcon className="size-3 text-muted-foreground" />
              {item.scopeLabel}
            </Badge>

            {item.summaryChips.map((chip) => (
              <Badge key={chip} variant="secondary" className="font-normal text-muted-foreground">
                {chip}
              </Badge>
            ))}

            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="ml-auto gap-1 text-muted-foreground"
              >
                {detailsOpen ? "Hide details" : "Permissions & details"}
                <ChevronDownIcon
                  className={cn("size-3.5 transition-transform", detailsOpen && "rotate-180")}
                />
              </Button>
            </CollapsibleTrigger>
          </div>

          <CollapsibleContent className="space-y-3 rounded-lg border bg-muted/20 p-3.5 text-xs">
            {item.description && <p className="text-foreground/90">{item.description}</p>}

            <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-muted-foreground">Wake delivery</dt>
                <dd className="font-medium text-foreground">{item.wakeDetail}</dd>
              </div>
              {item.createdAtExact && (
                <div className="min-w-0">
                  <dt className="text-muted-foreground">Created</dt>
                  <dd className="font-medium text-foreground">{item.createdAtExact}</dd>
                </div>
              )}
              {item.lastActivityExact && (
                <div className="min-w-0">
                  <dt className="text-muted-foreground">Last card activity</dt>
                  <dd className="font-medium text-foreground">{item.lastActivityExact}</dd>
                </div>
              )}
              {item.keyRevokedAt && (
                <div className="min-w-0">
                  <dt className="text-destructive">Key revoked</dt>
                  <dd className="font-medium text-destructive">{dateTime(item.keyRevokedAt)}</dd>
                </div>
              )}
              {item.intentBreakdown.length > 0 && (
                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-muted-foreground">Cards by intent</dt>
                  <dd className="mt-1 flex flex-wrap gap-1.5">
                    {item.intentBreakdown.map((entry) => (
                      <Badge key={entry.intent} variant="outline" className="font-normal">
                        {entry.label} {entry.count}
                      </Badge>
                    ))}
                  </dd>
                </div>
              )}
            </dl>

            {(item.allowedCapabilities.length > 0 || item.deniedCapabilities.length > 0) && (
              <div className="grid grid-cols-1 gap-3 border-t pt-3 sm:grid-cols-2">
                {item.allowedCapabilities.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="font-medium text-foreground">Allowed</p>
                    <ul className="space-y-1 text-muted-foreground">
                      {item.allowedCapabilities.map((cap) => (
                        <li key={cap.id} className="flex items-center gap-1.5">
                          <CheckIcon className="size-3.5 shrink-0 text-success" />
                          <span>{cap.label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {item.deniedCapabilities.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="font-medium text-foreground">Owner only</p>
                    <ul className="space-y-1 text-muted-foreground">
                      {item.deniedCapabilities.map((cap) => (
                        <li key={cap.id} className="flex items-center gap-1.5">
                          <BanIcon className="size-3.5 shrink-0 text-muted-foreground/70" />
                          <span>{cap.label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => onTestPush(agent)}
          >
            <SendIcon className="size-3.5" />
            {busyAction === "test-push" ? "Sending..." : "Test push"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => onRotateKey(agent)}
          >
            <RefreshCwIcon className="size-3.5" />
            {busyAction === "rotate"
              ? "Issuing..."
              : item.keyStatus === "revoked"
                ? "Issue new key"
                : item.keyStatus === "none"
                  ? "Issue key"
                  : "Rotate key"}
          </Button>
          {item.keyStatus === "active" && (
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={busy}
              onClick={() => onRequestRevoke(agent)}
            >
              <ShieldAlertIcon className="size-3.5" />
              {busyAction === "revoke" ? "Revoking..." : "Revoke key"}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

/** Two-paragraph confirm dialog for revoking an agent API key:
 * paragraph 1 states what happens immediately, paragraph 2 states the
 * authorization boundary. */
export function RevokeAgentKeyDialog({
  agent,
  revoking,
  onCancel,
  onConfirm,
}: {
  agent: Agent | null
  revoking: boolean
  onCancel: () => void
  onConfirm: (agent: Agent) => void
}) {
  const keyLabel = agent?.keyPrefix ? `key ${agent.keyPrefix}` : "its current API key"
  return (
    <AlertDialog open={!!agent} onOpenChange={(open) => !open && !revoking && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Revoke {agent?.name}&apos;s API key?</AlertDialogTitle>
          <AlertDialogDescription>
            This invalidates {keyLabel} immediately. API calls from {agent?.name} will receive 401
            until you issue a new key. Existing cards, decisions, and history stay intact.
          </AlertDialogDescription>
          <p className="text-sm text-muted-foreground">
            Revoking only blocks {agent?.name}&apos;s access to Confucius. It does not stop external
            processes or rotate wake secrets on the agent host.
          </p>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={revoking}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={revoking || !agent}
            onClick={() => agent && onConfirm(agent)}
          >
            {revoking ? "Revoking..." : "Revoke key"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
