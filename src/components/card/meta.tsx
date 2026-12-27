import {
  AlertCircleIcon,
  BanIcon,
  CheckCheckIcon,
  CheckIcon,
  CircleDashedIcon,
  AlarmClockIcon,
  CalendarIcon,
  ClockIcon,
  EyeIcon,
  GaugeIcon,
  HelpCircleIcon,
  Loader2Icon,
  NotebookPenIcon,
  RadioIcon,
  RotateCwIcon,
  TimerOffIcon,
  Undo2Icon,
  XIcon,
  ZapIcon,
} from "lucide-react"
import type { AgentId, Card, CardIntent, CardStatus, DeliveryStatus, Resolution, Urgency } from "@/lib/types"
import { agentInitials, agentName, initialsOf } from "@/lib/agents"
import { deadlineLabel, deadlineTone, eventLabel, nextCalendarEvent } from "@/lib/format"
import { expiredLabel, isExpired } from "@/lib/expiry"
import { getOpenBlockers, isTerminalStatus } from "@/lib/relations"
import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { useAgents, useLiveStatus, useMe, type LiveStatus } from "@/lib/queries"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

const agentHue: Record<string, string> = {
  sage: "bg-primary/15 text-primary",
  "pm-check": "bg-chart-2/15 text-chart-2",
  "pr-watcher": "bg-chart-3/20 text-chart-2",
  "e2e-watcher": "bg-chart-4/15 text-chart-4",
  atlas: "bg-chart-5/20 text-warning",
  wren: "bg-destructive/10 text-destructive",
  orin: "bg-info/15 text-info",
  owner: "bg-foreground text-background",
}

export const liveStatusMeta: Record<LiveStatus, { label: string; dot: string }> = {
  connected: { label: "Live updates connected", dot: "bg-success" },
  connecting: { label: "Live updates connecting", dot: "bg-warning" },
  reconnecting: { label: "Live updates reconnecting", dot: "bg-warning animate-pulse" },
  disconnected: { label: "Live updates disconnected", dot: "bg-destructive" },
}

/** SSE connection dot for the account PFP. Wrap the avatar in a
 * relative container; the dot sits on its bottom-right corner. */
export function LiveStatusDot({ className }: { className?: string }) {
  const status = useLiveStatus()
  const meta = liveStatusMeta[status]
  return (
    <span
      role="status"
      aria-label={meta.label}
      title={meta.label}
      data-live-status={status}
      className={cn("absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-sidebar", meta.dot, className)}
    />
  )
}

export function AgentAvatar({ id, className }: { id: AgentId | "owner"; className?: string }) {
  const { data: agents } = useAgents()
  const { data: me } = useMe()
  const pfpUrl = id === "owner" ? me?.pfpUrl : agents?.find((a) => a.id === id)?.pfpUrl
  const initials = id === "owner" && me?.name ? initialsOf(me.name) : agentInitials(id)
  return (
    <Avatar className={cn("size-6 shrink-0 text-[10px]", className)}>
      {pfpUrl ? <AvatarImage src={pfpUrl} alt="" /> : null}
      <AvatarFallback className={cn("font-semibold leading-none tracking-tight", agentHue[id])}>
        {initials}
      </AvatarFallback>
    </Avatar>
  )
}

export function AgentChip({ id }: { id: AgentId }) {
  const { data: agents } = useAgents()
  const a = agents?.find((x) => x.id === id)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <AgentAvatar id={id} className="size-5 text-[9px]" />
          {agentName(id)}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-60">{a?.description ?? agentName(id)}</TooltipContent>
    </Tooltip>
  )
}

export const intentMeta: Record<CardIntent, { label: string; icon: typeof HelpCircleIcon; cls: string }> = {
  decide: { label: "Decide", icon: HelpCircleIcon, cls: "text-primary" },
  act: { label: "Act", icon: AlertCircleIcon, cls: "text-info" },
  know: { label: "Know", icon: EyeIcon, cls: "text-muted-foreground" },
  track: { label: "Track", icon: GaugeIcon, cls: "text-chart-4" },
  note: { label: "Note", icon: NotebookPenIcon, cls: "text-muted-foreground" },
}

export function IntentBadge({ intent }: { intent: CardIntent }) {
  const m = intentMeta[intent] ?? intentMeta.note
  return (
    <Badge variant="outline" className="gap-1 font-normal text-muted-foreground">
      <m.icon className={cn("size-3", m.cls)} />
      {m.label}
    </Badge>
  )
}

export function UrgencyDot({ urgency }: { urgency: Urgency }) {
  return (
    <span
      className={cn(
        "block size-2 shrink-0 rounded-full",
        urgency === "urgent" ? "bg-destructive ring-4 ring-destructive/15" : urgency === "today" ? "bg-warning" : "bg-muted-foreground/25",
      )}
    />
  )
}

export function Tag({ children }: { children: React.ReactNode }) {
  return <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">#{children}</span>
}

export const deliveryMeta: Record<DeliveryStatus, { label: string; icon: typeof CheckIcon; cls: string; spin?: boolean; help: string }> = {
  recorded: { label: "Recorded", icon: CircleDashedIcon, cls: "text-muted-foreground", help: "Not sent yet." },
  pinging: { label: "Waking agent", icon: Loader2Icon, cls: "text-primary", spin: true, help: "Sending." },
  delivered: { label: "Delivered", icon: RadioIcon, cls: "text-info", help: "Waiting for agent." },
  acked: { label: "Agent has it", icon: CheckCheckIcon, cls: "text-success", help: "Agent fetched it." },
  retrying: { label: "Delivery pending", icon: RotateCwIcon, cls: "text-warning", help: "Ping failed. Retrying." },
  failed: { label: "Delivery failed", icon: XIcon, cls: "text-destructive", help: "Retry manually." },
}

export function DeliveryBadge({ status, attempts, className }: { status: DeliveryStatus; attempts?: number; className?: string }) {
  const m = deliveryMeta[status] ?? deliveryMeta.recorded
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn("inline-flex items-center gap-1 text-xs font-medium", m.cls, className)}>
          <m.icon className={cn("size-3.5", m.spin && "animate-spin")} />
          {m.label}
          {status === "retrying" && attempts ? <span className="font-normal opacity-80">· try {attempts}</span> : null}
        </span>
      </TooltipTrigger>
      <TooltipContent>{m.help}</TooltipContent>
    </Tooltip>
  )
}

export const resolutionMeta: Record<Resolution["kind"], { icon: typeof CheckIcon; cls: string; badge: string }> = {
  Done: { icon: CheckIcon, cls: "text-success", badge: "bg-success/10 text-success border-success/20" },
  Resolved: { icon: ZapIcon, cls: "text-info", badge: "bg-info/10 text-info border-info/20" },
  Dismissed: { icon: XIcon, cls: "text-muted-foreground", badge: "bg-muted text-muted-foreground" },
  Acknowledged: { icon: EyeIcon, cls: "text-muted-foreground", badge: "bg-muted text-muted-foreground" },
  Withdrawn: { icon: Undo2Icon, cls: "text-muted-foreground", badge: "bg-muted text-muted-foreground" },
}

export function ResolutionBadge({ kind, className }: { kind: Resolution["kind"]; className?: string }) {
  const m = resolutionMeta[kind]
  return (
    <Badge variant="outline" className={cn("gap-1", m.badge, className)}>
      <m.icon className="size-3" />
      {kind}
    </Badge>
  )
}

/** Date chip from the next linked calendar event (+N when the
 * card carries more). */
export function EventChip({ card, className }: { card: Card; className?: string }) {
  const next = nextCalendarEvent(card.events)
  if (!next) return null
  const extra = (card.events?.length ?? 0) - 1
  return (
    <Badge
      variant="outline"
      title={next.title}
      className={cn("gap-1 border-info/30 bg-info/10 font-normal text-info", className)}
    >
      <CalendarIcon className="size-3" />
      {eventLabel(next.start_at, next.end_at)}
      {extra > 0 ? <span className="text-info/70">+{extra}</span> : null}
    </Badge>
  )
}

export function ExpiredChip({
  card,
  className,
}: {
  card: Pick<Card, "status" | "expires_at">
  className?: string
}) {
  if (!isExpired(card) || !card.expires_at) return null
  return (
    <Badge
      variant="outline"
      className={cn(
        "max-w-full gap-1 border-warning/45 bg-warning/12 font-medium text-warning",
        className,
      )}
    >
      <TimerOffIcon className="size-3 shrink-0" />
      <span className="truncate">{expiredLabel(card.expires_at)}</span>
    </Badge>
  )
}

export function DeadlineChip({ card, className }: { card: Card; className?: string }) {
  if (!card.deadline) return null
  const terminal = ["done", "dismissed", "resolved", "withdrawn", "acknowledged"].includes(card.status)
  const tone = terminal ? "later" : deadlineTone(card.deadline)
  return (
    <Badge
      variant="outline"
      className={cn(
        "gap-1 font-normal",
        tone === "overdue" && "border-destructive/40 bg-destructive/10 text-destructive",
        tone === "near" && "border-warning/40 bg-warning/10 text-warning",
        tone === "later" && "text-muted-foreground",
        className,
      )}
    >
      <AlarmClockIcon className="size-3" />
      {deadlineLabel(card.deadline)}
    </Badge>
  )
}

export function BlockedChip({
  card,
  cardsById,
  className,
}: {
  card: Pick<Card, "status" | "relations" | "relation_targets">
  cardsById?: ReadonlyMap<string, Pick<Card, "id" | "title" | "status" | "intent" | "urgency">>
  className?: string
}) {
  if (isTerminalStatus(card.status)) return null
  const blockers = getOpenBlockers(card, cardsById)
  if (blockers.length === 0) return null
  return (
    <Badge
      variant="outline"
      title={`Blocked by: ${blockers.map((b) => b.title).join(", ")}`}
      className={cn(
        "gap-1 border-warning/40 bg-warning/10 font-medium text-warning",
        className,
      )}
    >
      <BanIcon className="size-3" />
      Blocked
    </Badge>
  )
}

const cardStatusMeta: Record<CardStatus, { label: string; cls: string }> = {
  open: { label: "Open", cls: "border-primary/25 bg-primary/8 text-primary" },
  responded: { label: "Responded", cls: "border-success/30 bg-success/10 text-success" },
  snoozed: { label: "Snoozed", cls: "border-border bg-muted/60 text-muted-foreground" },
  done: { label: "Done", cls: "border-success/25 bg-success/10 text-success" },
  resolved: { label: "Resolved", cls: "border-info/25 bg-info/10 text-info" },
  dismissed: { label: "Dismissed", cls: "border-border bg-muted/60 text-muted-foreground" },
  acknowledged: { label: "Acknowledged", cls: "border-border bg-muted/60 text-muted-foreground" },
  withdrawn: { label: "Withdrawn", cls: "border-border bg-muted/60 text-muted-foreground" },
}

export function CardStatusChip({ status, className }: { status: CardStatus | string; className?: string }) {
  const m = (cardStatusMeta as Record<string, { label: string; cls: string }>)[status] ?? {
    label: typeof status === "string" && status ? status : "Unknown",
    cls: "border-border bg-muted/60 text-muted-foreground",
  }
  return (
    <Badge variant="outline" className={cn("h-5 shrink-0 px-1.5 text-[10px] font-medium", m.cls, className)}>
      {m.label}
    </Badge>
  )
}

export function StatusBadge({ card, className }: { card: Card; className?: string }) {
  if (card.status === "responded")
    return (
      <Badge variant="outline" className={cn("gap-1 border-success/30 bg-success/10 text-success", className)}>
        <CheckCheckIcon className="size-3" />
        Responded
      </Badge>
    )
  if (card.resolution) return <ResolutionBadge kind={card.resolution.kind} className={className} />
  if (card.status === "snoozed")
    return (
      <Badge variant="outline" className={cn("gap-1 font-normal text-muted-foreground", className)}>
        <ClockIcon className="size-3" />
        Snoozed
      </Badge>
    )
  return null
}

export function statusLabel(c: Card) {
  if (c.status === "responded") return "Responded"
  if (c.resolution) return c.resolution.kind
  if (c.status === "snoozed") return "Snoozed"
  return "Open"
}
