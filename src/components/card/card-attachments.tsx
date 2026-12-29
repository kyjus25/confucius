import * as React from "react"
import { PaperclipIcon, UploadIcon } from "lucide-react"
import type { Card } from "@/lib/types"
import { cardFiles } from "@/lib/card-attachments"
import { isCurrentlyOffline } from "@/lib/offline"
import { useUploadAttachments } from "@/lib/queries"
import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"
import { useFileDrop } from "@/hooks/use-file-drop"
import { AttachmentDetailRow } from "@/components/blocks/attachment-preview"
import { Button } from "@/components/ui/button"

/** Card Detail's Attachments tab: files on the card and in its thread, plus upload by picker or drop. */
export function CardAttachments({ card }: { card: Card }) {
  const upload = useUploadAttachments()
  const fileInput = React.useRef<HTMLInputElement>(null)
  const files = cardFiles(card)
  const frozen = card.status !== "open" && card.status !== "snoozed" && card.status !== "responded"

  const add = (picked: File[]) => {
    if (!picked.length || upload.isPending) return
    if (isCurrentlyOffline()) {
      toast.error("Attachments require a connection")
      return
    }
    upload.mutate({ id: card.id, files: picked })
  }
  const { dragging, dropProps } = useFileDrop(add, frozen || upload.isPending)

  return (
    <div className="space-y-4" {...dropProps}>
      {!frozen && (
        <div
          className={cn(
            "flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground transition-colors",
            dragging && "border-primary bg-primary/5 text-foreground",
          )}
        >
          <UploadIcon className="size-5" />
          <p>{upload.isPending ? "Uploading…" : dragging ? "Drop to attach" : "Drop files here to attach them to this card"}</p>
          <Button type="button" size="xs" variant="outline" disabled={upload.isPending} onClick={() => fileInput.current?.click()}>
            Choose files
          </Button>
          <p className="text-[11px]">Up to 25 MB each</p>
          <input
            ref={fileInput}
            type="file"
            multiple
            className="hidden"
            aria-label="Choose files to attach"
            onChange={(e) => {
              add(Array.from(e.target.files ?? []))
              e.target.value = ""
            }}
          />
        </div>
      )}

      {files.length === 0 ? (
        <p className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
          <PaperclipIcon className="size-4" />
          No attachments yet
        </p>
      ) : (
        <ul className="space-y-1.5">
          {files.map(({ attachment, source }) => (
            <li key={attachment.id}>
              <AttachmentDetailRow attachment={attachment} note={source === "thread" ? "in thread" : undefined} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
