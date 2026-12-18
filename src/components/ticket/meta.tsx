import {
  AlertCircleIcon,
  CheckCheckIcon,
  CheckIcon,
  CircleDashedIcon,
  ClockIcon,
  EyeIcon,
  GaugeIcon,
  HelpCircleIcon,
  Loader2Icon,
  RadioIcon,
  RotateCwIcon,
  Undo2Icon,
  XIcon,
  ZapIcon,
} from "lucide-react"
import type { AgentId, Ticket, TicketKind, DeliveryStatus, Resolution, Urgency } from "@/lib/types"
import { AGENTS, agentInitials, agentName } from "@/lib/agents"
import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

const agentHue: Record<string, string> = {
  dex: "bg-primary/15 text-primary",
  "pm-check": "bg-chart-2/15 text-chart-2",
  "pr-watcher": "bg-chart-3/20 text-chart-2",
  "e2e-watcher": "bg-chart-4/15 text-chart-4",
  nanobot: "bg-chart-5/20 text-warning",
  ember: "bg-destructive/10 text-destructive",
  cosmo: "bg-info/15 text-info",
  justin: "bg-foreground text-background",
}

export function AgentAvatar({ id, className }: { id: AgentId | "justin"; className?: string }) {
  return (
    <Avatar className={cn("size-6 shrink-0 text-[10px]", className)}>
      <AvatarFallback className={cn("font-semibold leading-none tracking-tight", agentHue[id])}>
        {agentInitials(id)}
      </AvatarFallback>
    </Avatar>
  )
}

export function AgentChip({ id }: { id: AgentId }) {
  const a = AGENTS[id]
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <AgentAvatar id={id} className="size-5 text-[9px]" />
          {agentName(id)}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-60">{a.description}</TooltipContent>
    </Tooltip>
  )
}

export const kindMeta: Record<TicketKind, { label: string; icon: typeof HelpCircleIcon; cls: string }> = {
  decision: { label: "Decision", icon: HelpCircleIcon, cls: "text-primary" },
  attention: { label: "Attention", icon: AlertCircleIcon, cls: "text-info" },
  fyi: { label: "FYI", icon: EyeIcon, cls: "text-muted-foreground" },
  dashboard: { label: "Dashboard", icon: GaugeIcon, cls: "text-chart-4" },
}

export function KindBadge({ kind }: { kind: TicketKind }) {
  const m = kindMeta[kind]
  return (
    <Badge variant="outline" className="gap-1 font-normal text-muted-foreground">
      <m.icon className={cn("size-3", m.cls)} />
      {m.label}
    </Badge>
  )
}

export function UrgencyBadge({ urgency, className }: { urgency: Urgency; className?: string }) {
  if (urgency === "now")
    return (
      <Badge className={cn("gap-1 bg-destructive/12 text-destructive hover:bg-destructive/15 shadow-none", className)}>
        <span className="relative flex size-1.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-destructive opacity-60" />
          <span className="relative inline-flex size-1.5 rounded-full bg-destructive" />
        </span>
        Now
      </Badge>
    )
  if (urgency === "today")
    return (
      <Badge variant="secondary" className={cn("gap-1 font-normal", className)}>
        <ClockIcon className="size-3" />
        Today
      </Badge>
    )
  return (
    <Badge variant="outline" className={cn("font-normal text-muted-foreground", className)}>
      Whenever
    </Badge>
  )
}

export function UrgencyDot({ urgency }: { urgency: Urgency }) {
  return (
    <span
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        urgency === "now" ? "bg-destructive ring-4 ring-destructive/15" : urgency === "today" ? "bg-primary/50" : "bg-muted-foreground/25",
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
  const m = deliveryMeta[status]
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

export function ResolutionBadge({ kind }: { kind: Resolution["kind"] }) {
  const m = resolutionMeta[kind]
  return (
    <Badge variant="outline" className={cn("gap-1", m.badge)}>
      <m.icon className="size-3" />
      {kind}
    </Badge>
  )
}

export function StatusBadge({ ticket, className }: { ticket: Ticket; className?: string }) {
  if (ticket.status === "responded")
    return (
      <Badge variant="outline" className={cn("gap-1 border-success/30 bg-success/10 text-success", className)}>
        <CheckCheckIcon className="size-3" />
        Responded
      </Badge>
    )
  if (ticket.resolution) return <ResolutionBadge kind={ticket.resolution.kind} />
  if (ticket.status === "snoozed")
    return (
      <Badge variant="outline" className={cn("gap-1 font-normal text-muted-foreground", className)}>
        <ClockIcon className="size-3" />
        Snoozed
      </Badge>
    )
  return null
}

export function statusLabel(c: Ticket) {
  if (c.status === "responded") return "Responded"
  if (c.resolution) return c.resolution.kind
  if (c.status === "snoozed") return "Snoozed"
  return "Open"
}
