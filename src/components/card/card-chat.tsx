import * as React from "react"
import { ArrowUpIcon, DownloadIcon, ExternalLinkIcon, LightbulbIcon, PaperclipIcon, XIcon } from "lucide-react"
import type { Attachment, Card } from "@/lib/types"
import { useMe, useSendChat } from "@/lib/queries"
import { cancelOfflineAction, discardOfflineConflict, isCurrentlyOffline, useCardOfflineQueue } from "@/lib/offline"
import { toast } from "@/lib/toast"
import { agentName } from "@/lib/agents"
import { useFileDrop } from "@/hooks/use-file-drop"
import { clock, relative } from "@/lib/format"
import { cn } from "@/lib/utils"
import {
  attachmentDownloadUrl,
  attachmentPreviewUrl,
  getAttachmentPreviewKind,
  isOverPreviewSizeLimit,
} from "@/lib/attachment-preview"
import { attachmentIconMeta, ImagePreviewDialog } from "@/components/blocks/attachment-preview"
import { MarkdownLite } from "@/components/blocks/markdown-lite"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { AgentAvatar } from "./meta"

export function AttachmentChip({
  a,
  onRemove,
  saved,
}: {
  a: Attachment
  onRemove?: () => void
  /** When true, attachment exists on the server and gets preview/download actions. */
  saved?: boolean
}) {
  const safeName = a.name || "Untitled attachment"
  const meta = attachmentIconMeta(a.mime)
  const Icon = meta.icon
  const kind = getAttachmentPreviewKind(a.mime)
  const sizeExceeded = isOverPreviewSizeLimit(a.size)
  const previewUrl = attachmentPreviewUrl(a.id)
  const downloadUrl = attachmentDownloadUrl(a.id)
  const [thumbFailed, setThumbFailed] = React.useState(false)
  const [lightboxOpen, setLightboxOpen] = React.useState(false)

  const showThumb = Boolean(saved && kind === "image" && !sizeExceeded && !thumbFailed)
  const canOpenInline = Boolean(saved && kind !== "other" && !sizeExceeded)

  if (saved) {
    return (
      <>
        <div className="inline-flex max-w-full items-center gap-2 rounded-lg border bg-background py-1.5 pr-2 pl-2 text-xs">
          {showThumb ? (
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              aria-label={`Preview ${safeName}`}
              className="size-7 shrink-0 cursor-zoom-in overflow-hidden rounded-md border bg-muted/30 outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
          ) : (
            <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-md", meta.cls)}>
              <Icon className="size-3.5" />
            </span>
          )}
          {showThumb ? (
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              className="min-w-0 flex-1 cursor-pointer text-left outline-none hover:underline"
            >
              <span className="block truncate font-medium">{safeName}</span>
              {a.size && <span className="block text-[11px] text-muted-foreground tabular">{a.size}</span>}
            </button>
          ) : (
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate font-medium">{safeName}</span>
              {a.size && <span className="block text-[11px] text-muted-foreground tabular">{a.size}</span>}
            </span>
          )}
          {canOpenInline && !showThumb && (
            <a
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${safeName}`}
              className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ExternalLinkIcon className="size-3.5" />
            </a>
          )}
          <a
            href={downloadUrl}
            download={safeName}
            aria-label={`Download ${safeName}`}
            className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <DownloadIcon className="size-3.5" />
          </a>
        </div>
        {showThumb && (
          <ImagePreviewDialog
            open={lightboxOpen}
            onOpenChange={setLightboxOpen}
            name={safeName}
            previewUrl={previewUrl}
            downloadUrl={downloadUrl}
            size={a.size}
          />
        )}
      </>
    )
  }

  return (
    <span className="inline-flex max-w-full items-center gap-2 rounded-lg border bg-background py-1.5 pr-2 pl-2 text-xs">
      <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-md", meta.cls)}>
        <Icon className="size-3.5" />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate font-medium">{safeName}</span>
        {a.size && <span className="text-muted-foreground tabular">{a.size}</span>}
      </span>
      {onRemove && (
        <button type="button" onClick={onRemove} className="ml-1 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Remove">
          <XIcon className="size-3" />
        </button>
      )}
    </span>
  )
}

function Typing() {
  return (
    <span className="inline-flex gap-1 py-1">
      {[0, 1, 2].map((i) => (
        <span key={i} className="size-1.5 animate-bounce rounded-full bg-muted-foreground/50" style={{ animationDelay: `${i * 120}ms` }} />
      ))}
    </span>
  )
}

export function CardChat({ card }: { card: Card }) {
  const sendChat = useSendChat()
  const { data: me } = useMe()
  const { items: queuedItems } = useCardOfflineQueue(card.id)
  const queuedChats = React.useMemo(
    () => queuedItems.filter((i): i is Extract<typeof i, { action: "chat" }> => i.action === "chat"),
    [queuedItems],
  )
  const displayName = (from: string) => (from === "owner" && me?.name ? me.name : agentName(from))
  const [body, setBody] = React.useState("")
  const [files, setFiles] = React.useState<File[]>([])
  const [sending, setSending] = React.useState(false)
  // Files already on the server, so retrying a failed send doesn't upload them twice.
  const uploaded = React.useRef(new WeakMap<File, Attachment>())
  const fileInput = React.useRef<HTMLInputElement>(null)
  const endRef = React.useRef<HTMLDivElement>(null)
  const frozen = card.status !== "open" && card.status !== "snoozed" && card.status !== "responded"

  const addFiles = (picked: File[]) => setFiles((fs) => [...fs, ...picked])
  const { dragging, dropProps } = useFileDrop(addFiles, frozen || sending)

  // Scroll to the newest message only when one arrives, never on open:
  // the drawer/detail page should start at the headline.
  const prevChatLength = React.useRef(card.chat.length)
  React.useEffect(() => {
    if (card.chat.length > prevChatLength.current) {
      endRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
    }
    prevChatLength.current = card.chat.length
  }, [card.chat.length])

  const send = async () => {
    if (sending || (!body.trim() && !files.length)) return
    if (files.length && isCurrentlyOffline()) {
      toast.error("Attachments require a connection")
      return
    }
    if (!files.length) {
      sendChat.mutate({ id: card.id, body: body.trim() })
      setBody("")
      return
    }
    // Keep the draft until the reply is saved, so a failure loses nothing.
    setSending(true)
    try {
      const { api } = await import("@/lib/api")
      const attachments: Attachment[] = []
      for (const f of files) {
        try {
          const att = uploaded.current.get(f) ?? (await api.uploadAttachment(card.id, f))
          uploaded.current.set(f, att)
          attachments.push(att)
        } catch (err) {
          toast.error(`${f.name}: ${err instanceof Error && err.message ? err.message : "Upload failed"}`)
          return
        }
      }
      await sendChat.mutateAsync({ id: card.id, body: body.trim() || `Attached ${files.map((f) => f.name).join(", ")}`, attachments })
      setBody("")
      setFiles([])
    } catch {
      // useSendChat already showed the error.
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {card.chat.length === 0 && queuedChats.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          Ask {agentName(card.source_agent)} anything about this card. It replies here and updates the card if the answer changes anything.
        </p>
      ) : (
        <ol className="space-y-4">
          {card.chat.map((m) => {
            const me = m.from === "owner"
            if (m.suggestion)
              return (
                <li key={m.id} className="rounded-lg border border-dashed border-info/40 bg-info/5 p-3">
                  <div className="mb-1.5 flex items-center gap-2 text-xs">
                    <LightbulbIcon className="size-3.5 text-info" />
                    <span className="font-medium">{agentName(m.suggestion.by)} suggested a change</span>
                    <span className="text-muted-foreground">· {relative(m.at)}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    <MarkdownLite body={m.suggestion.summary} />
                  </p>
                  <p className="mt-2 text-[11px] text-muted-foreground">Only {agentName(card.source_agent)} can apply changes to this card.</p>
                </li>
              )
            return (
              <li key={m.id} className={cn("flex gap-2.5", me && "flex-row-reverse")}>
                <AgentAvatar id={m.from} className="mt-0.5" />
                <div className={cn("max-w-[85%] space-y-1.5", me && "items-end text-right")}>
                  <div className={cn("flex items-baseline gap-2 text-xs text-muted-foreground", me && "justify-end")}>
                    <span className="font-medium text-foreground">{displayName(m.from)}</span>
                    <Tooltip>
                      <TooltipTrigger className="tabular">{clock(m.at)}</TooltipTrigger>
                      <TooltipContent>{new Date(m.at).toLocaleString()}</TooltipContent>
                    </Tooltip>
                  </div>
                  <div
                    className={cn(
                      "inline-block rounded-2xl px-3.5 py-2 text-left text-sm leading-relaxed",
                      me ? "rounded-tr-sm bg-primary text-primary-foreground" : "rounded-tl-sm bg-muted",
                    )}
                  >
                    {m.pending ? <Typing /> : <MarkdownLite body={m.body} />}
                  </div>
                  {m.attachments?.map((a) => (
                    <div key={a.id}>
                      <AttachmentChip a={a} saved />
                    </div>
                  ))}
                </div>
              </li>
            )
          })}
          {queuedChats.map((q) => (
            <li key={q.id} className="flex flex-row-reverse gap-2.5">
              <AgentAvatar id="owner" className="mt-0.5" />
              <div className="max-w-[85%] space-y-1.5 text-right">
                <div className="flex items-baseline justify-end gap-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{displayName("owner")}</span>
                  <span className={q.status === "conflicted" ? "text-destructive" : "text-warning"}>
                    {q.status === "conflicted" ? "Conflict" : "Queued"}
                  </span>
                  <button
                    type="button"
                    onClick={() => (q.status === "conflicted" ? discardOfflineConflict(q.id) : cancelOfflineAction(q.id))}
                    className="underline underline-offset-2 hover:text-foreground"
                  >
                    {q.status === "conflicted" ? "Discard" : "Cancel"}
                  </button>
                </div>
                <div
                  className={cn(
                    "inline-block rounded-2xl rounded-tr-sm border border-dashed px-3.5 py-2 text-left text-sm leading-relaxed",
                    q.status === "conflicted"
                      ? "border-destructive/50 bg-destructive/10 text-foreground"
                      : "border-warning/50 bg-warning/10 text-foreground",
                  )}
                >
                  <MarkdownLite body={q.payload.body} />
                </div>
                {q.status === "conflicted" && q.conflict && (
                  <p className="text-[11px] text-destructive">{q.conflict.message}</p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      <div ref={endRef} />

      {frozen ? (
        <p className="rounded-lg bg-muted px-3 py-2 text-center text-xs text-muted-foreground">
          This card is closed and frozen. New information becomes a new, linked card.
        </p>
      ) : (
        <div className="space-y-2" {...dropProps}>
          {files.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <AttachmentChip key={`${f.name}-${i}`} a={{ id: String(i), name: f.name, size: `${Math.max(1, Math.round(f.size / 1024))} KB`, mime: (f.type || "application/octet-stream") as Attachment["mime"], from: "owner" }} onRemove={sending ? undefined : () => setFiles((fs) => fs.filter((_, j) => j !== i))} />
              ))}
            </div>
          )}
          <InputGroup className={cn("bg-background", dragging && "border-primary bg-primary/5 ring-2 ring-primary/30")}>
            <InputGroupTextarea
              value={body}
              readOnly={sending}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  send()
                }
                e.stopPropagation()
              }}
              placeholder={dragging ? "Drop to attach" : `Message ${agentName(card.source_agent)}…`}
              className="min-h-14"
            />
            <InputGroupAddon align="block-end">
              <InputGroupButton
                size="icon-xs"
                variant="ghost"
                aria-label="Attach file"
                disabled={sending}
                onClick={() => fileInput.current?.click()}
              >
                <PaperclipIcon />
              </InputGroupButton>
              <input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = "" }} />
              <span className="text-[11px] text-muted-foreground">{sending ? "Sending…" : `Enter to send · wakes ${agentName(card.source_agent)}`}</span>
              <InputGroupButton size="icon-xs" variant="default" className="ml-auto rounded-full" onClick={send} disabled={sending || (!body.trim() && !files.length)} aria-label="Send">
                <ArrowUpIcon />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </div>
      )}
    </div>
  )
}
