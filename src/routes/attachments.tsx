import * as React from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import {
  ArrowUpRightIcon,
  DownloadIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  ImageIcon,
  PaperclipIcon,
} from "lucide-react"
import { toast } from "@/lib/toast"
import { useAttachments, useTickets } from "@/lib/queries"
import type { Attachment, Ticket } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { relative } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Page, PageTitle } from "@/components/page"
import { AgentAvatar } from "@/components/ticket/meta"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"

export const Route = createFileRoute("/attachments")({
  component: AttachmentsPage,
})

interface AttachmentRow {
  attachment: Attachment
  ticket?: Ticket
  source: "ticket" | "thread" | "standalone"
  at: string
}

export function extractAttachments(tickets: Ticket[]): AttachmentRow[] {
  const rows: AttachmentRow[] = []
  for (const c of tickets) {
    for (const a of c.attachments) {
      rows.push({ attachment: a, ticket: c, source: "ticket", at: c.updated_at })
    }
    for (const m of c.chat) {
      if (m.attachments) {
        for (const a of m.attachments) {
          rows.push({ attachment: a, ticket: c, source: "thread", at: m.at })
        }
      }
    }
  }
  return rows.sort((a, b) => +new Date(b.at) - +new Date(a.at))
}

function fileIcon(mime: Attachment["mime"]) {
  if (mime === "text/csv") return { icon: FileSpreadsheetIcon, cls: "bg-success/10 text-success", label: "CSV" }
  if (mime === "image/png") return { icon: ImageIcon, cls: "bg-info/10 text-info", label: "Image" }
  if (mime === "application/pdf") return { icon: FileTextIcon, cls: "bg-primary/10 text-primary", label: "PDF" }
  return { icon: FileTextIcon, cls: "bg-muted text-muted-foreground", label: "Log / Text" }
}

function AttachmentsPage() {
  const { data: tickets = [], isPending: ticketsPending } = useTickets()
  const { data: standalone = [], isPending: attachmentsPending } = useAttachments()
  const isPending = ticketsPending || attachmentsPending
  const [kind, setKind] = React.useState<string>("all")

  const all = React.useMemo(() => {
    const rows = extractAttachments(tickets)
    const seen = new Set(rows.map((r) => r.attachment.id))
    for (const a of standalone) {
      if (seen.has(a.id)) continue
      const ticket = a.ticket_id ? tickets.find((t) => t.id === a.ticket_id) : undefined
      rows.push({ attachment: a, ticket, source: ticket ? "ticket" : "standalone", at: a.created_at ?? "" })
    }
    return rows.sort((x, y) => +new Date(y.at) - +new Date(x.at))
  }, [tickets, standalone])
  const filtered = React.useMemo(() => {
    if (kind === "all") return all
    if (kind === "csv") return all.filter((r) => r.attachment.mime === "text/csv")
    if (kind === "image") return all.filter((r) => r.attachment.mime === "image/png")
    return all.filter((r) => r.attachment.mime === "application/pdf" || r.attachment.mime === "text/plain")
  }, [all, kind])

  return (
    <Page crumbs={[{ label: "Attachments" }]}>
      <PageTitle
        title="Attachments"
      >
        <ToggleGroup type="single" value={kind} onValueChange={(v) => setKind(v || "all")} variant="outline" size="sm">
          <ToggleGroupItem value="all">All ({isPending ? "\u00a0" : all.length})</ToggleGroupItem>
          <ToggleGroupItem value="csv">CSV</ToggleGroupItem>
          <ToggleGroupItem value="image">Images</ToggleGroupItem>
          <ToggleGroupItem value="doc">Docs & logs</ToggleGroupItem>
        </ToggleGroup>
      </PageTitle>

      {!isPending && filtered.length === 0 ? (
        <Empty className="my-12 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PaperclipIcon />
            </EmptyMedia>
            <EmptyTitle>No attachments match</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table className="[&_td]:px-3 [&_th]:px-3 [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="h-9 text-xs">File</TableHead>
                <TableHead className="hidden h-9 text-xs sm:table-cell">Ticket</TableHead>
                <TableHead className="hidden h-9 text-xs sm:table-cell">From</TableHead>
                <TableHead className="hidden h-9 text-xs md:table-cell">Added</TableHead>
                <TableHead className="h-9 text-right text-xs">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isPending &&
                [0, 1, 2, 3].map((i) => (
                  <TableRow key={i} aria-hidden>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Skeleton className="size-8 shrink-0 rounded-lg" />
                        <div className="space-y-1.5">
                          <Skeleton className="h-4 w-40 max-w-full" />
                          <Skeleton className="h-3.5 w-24" />
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <Skeleton className="h-4 w-48 max-w-full" />
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <Skeleton className="h-4 w-20" />
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <Skeleton className="h-4 w-16" />
                    </TableCell>
                    <TableCell />
                  </TableRow>
                ))}
              {filtered.map((r) => {
                const f = fileIcon(r.attachment.mime)
                return (
                  <TableRow key={r.attachment.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", f.cls)}>
                          <f.icon className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="max-w-[10.5rem] truncate text-sm font-medium sm:max-w-none">{r.attachment.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {f.label} · {r.attachment.size}
                            {r.source === "thread" ? " · in thread" : r.source === "standalone" ? " · standalone" : ""}
                          </p>
                          <p className="max-w-[10.5rem] truncate text-xs text-muted-foreground sm:hidden">{r.ticket?.title ?? "Standalone"}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden max-w-xs sm:table-cell">
                      {r.ticket ? (
                        <Link
                          to="/tickets/$ticketId"
                          params={{ ticketId: r.ticket.id }}
                          className="inline-flex max-w-full items-center gap-1 truncate text-sm font-medium hover:text-primary hover:underline underline-offset-4"
                        >
                          <span className="truncate">{r.ticket.title}</span>
                          <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                        </Link>
                      ) : (
                        <span className="text-sm text-muted-foreground">Standalone</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <AgentAvatar id={r.attachment.from} className="size-5 text-[9px]" />
                        {agentName(r.attachment.from)}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground tabular md:table-cell">
                      {relative(r.at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        {r.attachment.mime === "text/csv" && (
                          <Badge variant="outline" className="hidden text-[10px] font-normal lg:inline-flex">
                            Editable CSV
                          </Badge>
                        )}
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => { window.location.href = `/api/attachments/${r.attachment.id}` }}
                        >
                          <DownloadIcon />
                          Download
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </Page>
  )
}
