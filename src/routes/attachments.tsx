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
import { toast } from "sonner"
import { useStore } from "@/lib/store"
import type { Attachment, Card } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { relative } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Page, PageTitle } from "@/components/page"
import { AgentAvatar } from "@/components/card/meta"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"

export const Route = createFileRoute("/attachments")({
  component: AttachmentsPage,
})

interface AttachmentRow {
  attachment: Attachment
  card: Card
  source: "card" | "thread"
  at: string
}

export function extractAttachments(cards: Card[]): AttachmentRow[] {
  const rows: AttachmentRow[] = []
  for (const c of cards) {
    for (const a of c.attachments) {
      rows.push({ attachment: a, card: c, source: "card", at: c.updated_at })
    }
    for (const m of c.chat) {
      if (m.attachments) {
        for (const a of m.attachments) {
          rows.push({ attachment: a, card: c, source: "thread", at: m.at })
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
  const { cards } = useStore()
  const [kind, setKind] = React.useState<string>("all")

  const all = React.useMemo(() => extractAttachments(cards), [cards])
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
        description="Every CSV, screenshot, PDF, and log attached to your cards and card threads — retained in the data volume."
      >
        <ToggleGroup type="single" value={kind} onValueChange={(v) => setKind(v || "all")} variant="outline" size="sm">
          <ToggleGroupItem value="all">All ({all.length})</ToggleGroupItem>
          <ToggleGroupItem value="csv">CSV</ToggleGroupItem>
          <ToggleGroupItem value="image">Images</ToggleGroupItem>
          <ToggleGroupItem value="doc">Docs & logs</ToggleGroupItem>
        </ToggleGroup>
      </PageTitle>

      {filtered.length === 0 ? (
        <Empty className="my-12 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PaperclipIcon />
            </EmptyMedia>
            <EmptyTitle>No attachments match</EmptyTitle>
            <EmptyDescription>Files pushed by agents or uploaded in card threads show up here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="h-9 text-xs">File</TableHead>
                <TableHead className="h-9 text-xs">Card</TableHead>
                <TableHead className="hidden h-9 text-xs sm:table-cell">From</TableHead>
                <TableHead className="hidden h-9 text-xs md:table-cell">Added</TableHead>
                <TableHead className="h-9 text-right text-xs">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((r) => {
                const f = fileIcon(r.attachment.mime)
                return (
                  <TableRow key={`${r.card.id}-${r.attachment.id}`}>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", f.cls)}>
                          <f.icon className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{r.attachment.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {f.label} · {r.attachment.size}
                            {r.source === "thread" ? " · in thread" : ""}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-xs">
                      <Link
                        to="/cards/$cardId"
                        params={{ cardId: r.card.id }}
                        className="inline-flex max-w-full items-center gap-1 truncate text-sm font-medium hover:text-primary hover:underline underline-offset-4"
                      >
                        <span className="truncate">{r.card.title}</span>
                        <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      </Link>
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
                          onClick={() => toast.success(`Downloaded ${r.attachment.name}`)}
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
