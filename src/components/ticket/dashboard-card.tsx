import * as React from "react"
import { Link } from "@tanstack/react-router"
import { ClockIcon, HourglassIcon, MaximizeIcon, MoreHorizontalIcon, RefreshCwIcon, XIcon } from "lucide-react"
import type { Ticket } from "@/lib/types"
import { relative, isStale } from "@/lib/format"
import { useCheckStatus, useRespond } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { Blocks } from "@/components/blocks/blocks"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { DismissDialog } from "./actions"
import { AgentAvatar } from "./meta"
import { agentName } from "@/lib/agents"

export function DashboardCard({ ticket, className, onOpen }: { ticket: Ticket; className?: string; onOpen?: () => void }) {
  const statusCheck = useCheckStatus()
  const respond = useRespond()
  const [dismissing, setDismissing] = React.useState(false)
  const stale = isStale(ticket.updated_at)

  return (
    <Card
      className={cn("h-full min-w-0 gap-4 py-5 shadow-none", onOpen && "cursor-pointer", className)}
      onClick={
        onOpen
          ? (e) => {
              if ((e.target as HTMLElement).closest("button, a, input, select, textarea, [role='button'], [data-no-drawer]")) return
              onOpen()
            }
          : undefined
      }
    >
      <CardHeader className="px-4">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-[0.95rem]">
            {onOpen ? (
              <button onClick={onOpen} className="text-left hover:underline underline-offset-4">
                {ticket.title}
              </button>
            ) : (
              <Link to="/tickets/$ticketId" params={{ ticketId: ticket.id }} className="hover:underline underline-offset-4">
                {ticket.title}
              </Link>
            )}
          </CardTitle>
          {stale ? (
            <button
              onClick={() => statusCheck.mutate({ id: ticket.id, isDash: true })}
              className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning hover:bg-warning/15"
            >
              <HourglassIcon className="size-3" />
              Stale · {relative(ticket.updated_at).replace(" ago", "")}
            </button>
          ) : (
            <Badge variant="secondary" className="gap-1 px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
              <ClockIcon className="size-3" />
              Updated {relative(ticket.updated_at)}
            </Badge>
          )}
        </div>
        <CardDescription className="text-[13px]">{ticket.summary}</CardDescription>
        <CardAction>
          <div className="flex items-center gap-1">
            <AgentAvatar id={ticket.source_agent} className="size-5 text-[9px]" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon-sm" variant="ghost" className="-mr-2 text-muted-foreground" aria-label="Ticket actions">
                  <MoreHorizontalIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {onOpen ? (
                  <DropdownMenuItem onClick={onOpen}>
                    <MaximizeIcon />
                    Open ticket
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem asChild>
                    <Link to="/tickets/$ticketId" params={{ ticketId: ticket.id }}>
                      <MaximizeIcon />
                      Open ticket
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => statusCheck.mutate({ id: ticket.id, isDash: true })}>
                  <RefreshCwIcon />
                  Ask {agentName(ticket.source_agent)} to recalculate
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => setDismissing(true)}>
                  <XIcon />
                  Dismiss…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </CardAction>
      </CardHeader>
      <CardContent className="flex min-h-0 min-w-0 flex-1 flex-col px-4">
        <Blocks
          blocks={ticket.components}
          className="min-h-0 flex-1"
          context={{
            ticketId: ticket.id,
            sourceAgent: ticket.source_agent,
            attachments: ticket.attachments,
            options: ticket.questions.flatMap((q) => q.options),
            disabled: ticket.status !== "open",
            onPickOption: (optionId, value) => {
              const q = ticket.questions.find((qq) => qq.options.some((o) => o.id === optionId))
              const o = q?.options.find((oo) => oo.id === optionId)
              // Dashboard cards carry at most one question; multi-question
              // tickets answer in the inbox/detail stepper.
              if (q && o && ticket.questions.length === 1)
                respond.mutate({ id: ticket.id, answers: [{ questionId: q.id, prompt: q.prompt, optionId: o.id, optionLabel: o.label, value }] })
            },
          }}
        />
      </CardContent>
      {ticket.change_note && !stale && (
        <div className="px-4 text-xs text-muted-foreground">
          <span className="font-medium text-foreground/80">Latest:</span> {ticket.change_note}
        </div>
      )}
      <DismissDialog ticket={ticket} open={dismissing} onOpenChange={setDismissing} />
    </Card>
  )
}
