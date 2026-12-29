import * as React from "react"
import {
  DownloadIcon,
  ExternalLinkIcon,
  FileIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  ImageIcon,
  Maximize2Icon,
} from "lucide-react"
import type { Attachment } from "@/lib/types"
import { ATTACHMENT_TEXT_PREVIEW_MAX_BYTES } from "@/lib/types"
import { agentName } from "@/lib/agents"
import { cn } from "@/lib/utils"
import {
  attachmentDownloadUrl,
  attachmentPreviewUrl,
  formatTextTruncationNote,
  getAttachmentPreviewKind,
  isOverPreviewSizeLimit,
  normalizeMime,
  readBoundedTextStream,
  sliceTextPreview,
  type TextPreviewSlice,
} from "@/lib/attachment-preview"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"

export interface AttachmentPreviewOverride {
  previewUrl?: string
  downloadUrl?: string
  inlineText?: string
}

export function attachmentIconMeta(mime: unknown) {
  const base = normalizeMime(mime)
  if (base === "text/csv") {
    return { icon: FileSpreadsheetIcon, cls: "bg-success/10 text-success", label: "CSV" }
  }
  const kind = getAttachmentPreviewKind(base)
  if (kind === "image") {
    return { icon: ImageIcon, cls: "bg-info/10 text-info", label: "Image" }
  }
  if (kind === "pdf") {
    return { icon: FileTextIcon, cls: "bg-primary/10 text-primary", label: "PDF" }
  }
  if (kind === "text") {
    return { icon: FileTextIcon, cls: "bg-muted text-muted-foreground", label: "Text" }
  }
  return { icon: FileIcon, cls: "bg-muted text-muted-foreground", label: "File" }
}

/** Shared modal dialog for enlarging image attachments with Open + Download actions. */
export function ImagePreviewDialog({
  open,
  onOpenChange,
  name,
  previewUrl,
  downloadUrl,
  size,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  name: string
  previewUrl: string
  downloadUrl: string
  size?: string
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-[calc(100%-1.5rem)] gap-3 overflow-hidden p-4 sm:max-w-3xl sm:p-5">
        <DialogHeader className="min-w-0 pr-8 text-left">
          <DialogTitle className="truncate text-sm font-medium">{name}</DialogTitle>
          {size && <p className="text-xs text-muted-foreground tabular">{size}</p>}
        </DialogHeader>
        <div className="flex max-h-[70vh] min-h-36 items-center justify-center overflow-auto rounded-md border bg-muted/30 p-2">
          <img
            src={previewUrl}
            alt={name}
            className="max-h-[66vh] w-auto max-w-full rounded-sm object-contain"
          />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button asChild size="xs" variant="ghost">
            <a href={previewUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLinkIcon />
              Open
            </a>
          </Button>
          <Button asChild size="xs" variant="outline">
            <a href={downloadUrl} download={name}>
              <DownloadIcon />
              Download
            </a>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function TextAttachmentPreview({
  previewUrl,
  inlineText,
  onFallback,
}: {
  previewUrl: string
  inlineText?: string
  onFallback: (reason: "too_large" | "error") => void
}) {
  const initialSlice = React.useMemo(
    () => (inlineText !== undefined ? sliceTextPreview(inlineText) : null),
    [inlineText],
  )
  const [slice, setSlice] = React.useState<TextPreviewSlice | null>(initialSlice)
  const [loading, setLoading] = React.useState(initialSlice === null)

  React.useEffect(() => {
    if (inlineText !== undefined) {
      setSlice(sliceTextPreview(inlineText))
      setLoading(false)
      return
    }
    const controller = new AbortController()
    let active = true
    setLoading(true)

    fetch(previewUrl, { signal: controller.signal, credentials: "same-origin" })
      .then(async (res) => {
        if (!active) return
        if (res.status === 413) {
          onFallback("too_large")
          return
        }
        if (!res.ok) {
          onFallback("error")
          return
        }
        const servedMime = normalizeMime(res.headers.get("content-type"))
        if (servedMime !== "text/plain" && servedMime !== "text/csv") {
          onFallback("error")
          return
        }
        const { text, byteTruncated } = await readBoundedTextStream(res, ATTACHMENT_TEXT_PREVIEW_MAX_BYTES)
        if (!active) return
        setSlice(sliceTextPreview(text, { byteTruncated }))
        setLoading(false)
      })
      .catch((err) => {
        if (!active || (err instanceof DOMException && err.name === "AbortError")) return
        onFallback("error")
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [previewUrl, inlineText, onFallback])

  if (loading) {
    return (
      <div className="space-y-1.5 border-b bg-muted/25 px-3.5 py-3" aria-busy="true">
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-3 w-3/5" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    )
  }

  if (!slice) return null
  const note = formatTextTruncationNote(slice)

  return (
    <div className="border-b" data-no-drawer>
      <pre className="max-h-60 max-w-full overflow-auto bg-muted/30 p-3 font-mono text-xs leading-relaxed whitespace-pre text-foreground/90">
        <code>{slice.text || "(empty file)"}</code>
      </pre>
      {note && (
        <p className="border-t bg-muted/20 px-3 py-1.5 text-[11px] text-muted-foreground">
          {note}
        </p>
      )}
    </div>
  )
}

/**
 * Full inline attachment preview block (used by FileBlock in overview,
 * accordions, expanded rows, and dashboard cards).
 */
export function AttachmentPreview({
  attachment,
  override,
}: {
  attachment: Attachment
  override?: AttachmentPreviewOverride
}) {
  const safeName = attachment.name || "Untitled attachment"
  const previewUrl = override?.previewUrl ?? attachmentPreviewUrl(attachment.id)
  const downloadUrl = override?.downloadUrl ?? attachmentDownloadUrl(attachment.id)
  const kind = getAttachmentPreviewKind(attachment.mime)
  const sizeExceeded = !override && isOverPreviewSizeLimit(attachment.size)
  const [fallbackReason, setFallbackReason] = React.useState<"too_large" | "error" | null>(
    sizeExceeded ? "too_large" : null,
  )
  const [lightboxOpen, setLightboxOpen] = React.useState(false)

  React.useEffect(() => {
    setFallbackReason(sizeExceeded ? "too_large" : null)
  }, [attachment.id, sizeExceeded])

  const handleFallback = React.useCallback((reason: "too_large" | "error") => {
    setFallbackReason(reason)
  }, [])

  const meta = attachmentIconMeta(attachment.mime)
  const Icon = meta.icon
  const showInlinePreview = fallbackReason === null && kind !== "other"
  const canOpenInline = kind !== "other" && fallbackReason !== "too_large" && Boolean(previewUrl)
  const metaParts = [
    attachment.size || undefined,
    fallbackReason === "too_large" ? "Over 10 MB preview limit" : undefined,
    attachment.from ? `from ${agentName(attachment.from)}` : undefined,
  ].filter(Boolean)

  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-lg border bg-card" data-no-drawer>
      {showInlinePreview && kind === "image" && (
        <>
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label={`Enlarge ${safeName}`}
            className="group relative flex w-full cursor-zoom-in items-center justify-center border-b bg-muted/25 p-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <img
              src={previewUrl}
              alt={safeName}
              loading="lazy"
              decoding="async"
              onError={() => setFallbackReason("error")}
              className="max-h-64 w-full rounded-sm object-contain"
            />
            <span
              aria-hidden
              className="pointer-events-none absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-md border bg-background/90 px-1.5 py-1 text-[11px] font-medium text-foreground opacity-0 shadow-xs backdrop-blur-xs transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
            >
              <Maximize2Icon className="size-3" />
              Enlarge
            </span>
          </button>
          <ImagePreviewDialog
            open={lightboxOpen}
            onOpenChange={setLightboxOpen}
            name={safeName}
            previewUrl={previewUrl}
            downloadUrl={downloadUrl}
            size={attachment.size}
          />
        </>
      )}

      {showInlinePreview && kind === "pdf" && (
        <div className="border-b bg-muted/20">
          <iframe
            src={previewUrl}
            title={safeName}
            sandbox=""
            loading="lazy"
            className="block h-64 w-full border-0 bg-background sm:h-80"
          />
        </div>
      )}

      {showInlinePreview && kind === "text" && (
        <TextAttachmentPreview
          previewUrl={previewUrl}
          inlineText={override?.inlineText}
          onFallback={handleFallback}
        />
      )}

      <div className="flex min-w-0 flex-wrap items-center gap-2.5 px-3 py-2.5 sm:gap-3 sm:px-4">
        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md", meta.cls)}>
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1 basis-36">
          <p className="truncate text-sm font-medium">{safeName}</p>
          {metaParts.length > 0 && (
            <p className="truncate text-xs text-muted-foreground tabular">{metaParts.join(" · ")}</p>
          )}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {canOpenInline && (
            <Button asChild size="xs" variant="ghost">
              <a href={previewUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLinkIcon />
                Open
              </a>
            </Button>
          )}
          <Button asChild size="xs" variant="outline">
            <a href={downloadUrl} download={safeName}>
              <DownloadIcon />
              Download
            </a>
          </Button>
        </div>
      </div>
    </div>
  )
}

/**
 * Compact attachment row for Card Detail's Attachments list:
 * shows a lazy image thumbnail (tap to enlarge) for images, icon badge for
 * other types, plus real Open (new tab) and Download actions.
 */
export function AttachmentDetailRow({ attachment, note }: { attachment: Attachment; note?: string }) {
  const safeName = attachment.name || "Untitled attachment"
  const previewUrl = attachmentPreviewUrl(attachment.id)
  const downloadUrl = attachmentDownloadUrl(attachment.id)
  const kind = getAttachmentPreviewKind(attachment.mime)
  const sizeExceeded = isOverPreviewSizeLimit(attachment.size)
  const [thumbFailed, setThumbFailed] = React.useState(false)
  const [lightboxOpen, setLightboxOpen] = React.useState(false)
  const meta = attachmentIconMeta(attachment.mime)
  const Icon = meta.icon
  const showThumb = kind === "image" && !sizeExceeded && !thumbFailed
  const canOpenInline = kind !== "other" && !sizeExceeded

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2.5 rounded-lg border bg-background px-2.5 py-2 text-xs">
      {showThumb ? (
        <>
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label={`Preview ${safeName}`}
            className="size-10 shrink-0 cursor-zoom-in overflow-hidden rounded-md border bg-muted/30 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <img
              src={previewUrl}
              alt={safeName}
              loading="lazy"
              decoding="async"
              onError={() => setThumbFailed(true)}
              className="size-full object-cover"
            />
          </button>
          <ImagePreviewDialog
            open={lightboxOpen}
            onOpenChange={setLightboxOpen}
            name={safeName}
            previewUrl={previewUrl}
            downloadUrl={downloadUrl}
            size={attachment.size}
          />
        </>
      ) : (
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-md", meta.cls)}>
          <Icon className="size-4" />
        </span>
      )}

      <div className="min-w-0 flex-1 basis-32">
        <p className="truncate text-xs font-medium text-foreground">{safeName}</p>
        <p className="truncate text-[11px] text-muted-foreground tabular">
          {[attachment.size || undefined, attachment.from ? agentName(attachment.from) : undefined, note]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        {canOpenInline && (
          <Button asChild size="xs" variant="ghost" className="h-7 px-2 text-xs">
            <a href={previewUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${safeName}`}>
              <ExternalLinkIcon className="size-3.5" />
              <span className="hidden sm:inline">Open</span>
            </a>
          </Button>
        )}
        <Button asChild size="xs" variant="outline" className="h-7 px-2 text-xs">
          <a href={downloadUrl} download={safeName} aria-label={`Download ${safeName}`}>
            <DownloadIcon className="size-3.5" />
            <span className="hidden sm:inline">Download</span>
          </a>
        </Button>
      </div>
    </div>
  )
}
