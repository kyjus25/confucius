import * as React from "react"
import { createFileRoute } from "@tanstack/react-router"
import {
  ChevronRightIcon,
  DownloadIcon,
  ExternalLinkIcon,
  PaperclipIcon,
} from "lucide-react"
import { useAttachments, useCards } from "@/lib/queries"
import type { Attachment, Card } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { relative } from "@/lib/format"
import { cn } from "@/lib/utils"
import {
  attachmentDownloadUrl,
  attachmentPreviewUrl,
  getAttachmentPreviewKind,
  isOverPreviewSizeLimit,
  normalizeMime,
} from "@/lib/attachment-preview"
import { attachmentIconMeta } from "@/components/blocks/attachment-preview"
import { Page, PageTitle } from "@/components/page"
import { preloadCardDrawer, useCardDrawer } from "@/components/card/card-drawer"
import { AgentAvatar } from "@/components/card/meta"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"

export const Route = createFileRoute("/attachments")({
  component: AttachmentsPage,
})

interface AttachmentRow {
  attachment: Attachment
  card?: Card
  source: "card" | "thread" | "standalone"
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
  return attachmentIconMeta(mime)
}

function AttachmentsPage() {
  const { data: cards = [], isPending: cardsPending } = useCards()
  const { data: standalone = [], isPending: attachmentsPending } = useAttachments()
  const { openCard } = useCardDrawer()
  const isPending = cardsPending || attachmentsPending
  const [kind, setKind] = React.useState<string>("all")

  const all = React.useMemo(() => {
    const rows = extractAttachments(cards)
    const seen = new Set(rows.map((r) => r.attachment.id))
    for (const a of standalone) {
      if (seen.has(a.id)) continue
      const card = a.card_id ? cards.find((t) => t.id === a.card_id) : undefined
      rows.push({ attachment: a, card, source: card ? "card" : "standalone", at: a.created_at ?? "" })
    }
    return rows.sort((x, y) => +new Date(y.at) - +new Date(x.at))
  }, [cards, standalone])
  const filtered = React.useMemo(() => {
    if (kind === "all") return all
    if (kind === "csv") return all.filter((r) => normalizeMime(r.attachment.mime) === "text/csv")
    if (kind === "image") return all.filter((r) => getAttachmentPreviewKind(r.attachment.mime) === "image")
    return all.filter((r) => {
      const k = getAttachmentPreviewKind(r.attachment.mime)
      return k === "pdf" || (k === "text" && normalizeMime(r.attachment.mime) !== "text/csv")
    })
  }, [all, kind])

  return (
    <Page crumbs={[{ label: "Attachments" }]}>
      <PageTitle
        title="Attachments"
      >
        <ToggleGroup
          type="single"
          value={kind}
          onValueChange={(v) => setKind(v || "all")}
          variant="outline"
          size="sm"
          className="max-w-full flex-nowrap overflow-x-auto"
        >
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
          <Table className="table-fixed [&_td]:px-2.5 [&_th]:px-2.5 sm:[&_td]:px-3 sm:[&_th]:px-3 [&_td:first-child]:pl-3.5 [&_th:first-child]:pl-3.5 sm:[&_td:first-child]:pl-4 sm:[&_th:first-child]:pl-4 [&_td:last-child]:pr-3.5 [&_th:last-child]:pr-3.5 sm:[&_td:last-child]:pr-4 sm:[&_th:last-child]:pr-4">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="h-9 text-xs">File</TableHead>
                <TableHead className="hidden h-9 text-xs lg:table-cell lg:w-[34%] xl:w-[28%]">Card</TableHead>
                <TableHead className="hidden h-9 w-[7.5rem] text-xs xl:table-cell">From</TableHead>
                <TableHead className="hidden h-9 w-[5.5rem] text-xs xl:table-cell">Added</TableHead>
                <TableHead className="h-9 w-[6.25rem] text-right text-xs sm:w-48">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isPending &&
                [0, 1, 2, 3].map((i) => (
                  <TableRow key={i} aria-hidden>
                    <TableCell>
                      <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                        <Skeleton className="size-8 shrink-0 rounded-lg" />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <Skeleton className="h-4 w-40 max-w-full" />
                          <Skeleton className="h-3.5 w-24 max-w-full" />
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <Skeleton className="h-4 w-48 max-w-full" />
                    </TableCell>
                    <TableCell className="hidden xl:table-cell">
                      <Skeleton className="h-4 w-20 max-w-full" />
                    </TableCell>
                    <TableCell className="hidden xl:table-cell">
                      <Skeleton className="h-4 w-14 max-w-full" />
                    </TableCell>
                    <TableCell />
                  </TableRow>
                ))}
              {filtered.map((r) => {
                const f = fileIcon(r.attachment.mime)
                const canPreview =
                  getAttachmentPreviewKind(r.attachment.mime) !== "other" &&
                  !isOverPreviewSizeLimit(r.attachment.size)
                return (
                  <TableRow key={r.attachment.id}>
                    <TableCell className="overflow-hidden">
                      <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", f.cls)}>
                          <f.icon className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium" title={r.attachment.name}>
                            {r.attachment.name}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {f.label} · {r.attachment.size}
                            {r.source === "thread" ? " · in thread" : r.source === "standalone" ? " · standalone" : ""}
                          </p>
                          {r.card ? (
                            <button
                              type="button"
                              onClick={() => openCard(r.card!.id)}
                              onMouseEnter={preloadCardDrawer}
                              onFocus={preloadCardDrawer}
                              title={r.card.title}
                              className="block max-w-full cursor-pointer truncate text-left text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline lg:hidden"
                            >
                              {r.card.title}
                            </button>
                          ) : (
                            <p className="truncate text-xs text-muted-foreground lg:hidden">Standalone</p>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden overflow-hidden lg:table-cell">
                      {r.card ? (
                        <button
                          type="button"
                          onClick={() => openCard(r.card!.id)}
                          onMouseEnter={preloadCardDrawer}
                          onFocus={preloadCardDrawer}
                          title={r.card.title}
                          className="inline-flex max-w-full cursor-pointer items-center gap-1 text-left text-sm font-medium underline-offset-4 hover:text-primary hover:underline"
                        >
                          <span className="min-w-0 truncate">{r.card.title}</span>
                          <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                        </button>
                      ) : (
                        <span className="block truncate text-sm text-muted-foreground">Standalone</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden overflow-hidden xl:table-cell">
                      <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                        <AgentAvatar id={r.attachment.from} className="size-5 shrink-0 text-[9px]" />
                        <span className="truncate">{agentName(r.attachment.from)}</span>
                      </span>
                    </TableCell>
                    <TableCell className="hidden truncate text-xs text-muted-foreground tabular xl:table-cell">
                      {relative(r.at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1.5 sm:gap-1">
                        {canPreview && (
                          <Button
                            asChild
                            size="xs"
                            variant="ghost"
                            className="size-8 p-0 has-[>svg]:px-0 [&_svg:not([class*='size-'])]:size-3.5 sm:h-6 sm:w-auto sm:px-2 sm:has-[>svg]:px-1.5 sm:[&_svg:not([class*='size-'])]:size-3"
                          >
                            <a
                              href={attachmentPreviewUrl(r.attachment.id)}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open ${r.attachment.name}`}
                              title={`Open ${r.attachment.name}`}
                            >
                              <ExternalLinkIcon aria-hidden />
                              <span className="hidden sm:inline">Open</span>
                            </a>
                          </Button>
                        )}
                        <Button
                          asChild
                          size="xs"
                          variant="outline"
                          className="size-8 p-0 has-[>svg]:px-0 [&_svg:not([class*='size-'])]:size-3.5 sm:h-6 sm:w-auto sm:px-2 sm:has-[>svg]:px-1.5 sm:[&_svg:not([class*='size-'])]:size-3"
                        >
                          <a
                            href={attachmentDownloadUrl(r.attachment.id)}
                            download={r.attachment.name}
                            aria-label={`Download ${r.attachment.name}`}
                            title={`Download ${r.attachment.name}`}
                          >
                            <DownloadIcon aria-hidden />
                            <span className="hidden sm:inline">Download</span>
                          </a>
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
