import { toast } from "@/lib/toast"
import { copyText } from "@/lib/copy"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export function TokenReveal({
  label,
  token,
  onDismiss,
}: {
  label: string
  token: string
  onDismiss?: () => void
}) {
  return (
    <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium">{label}. Save it now, it will not be shown again.</p>
        {onDismiss && (
          <Button size="xs" variant="ghost" onClick={onDismiss}>
            Dismiss
          </Button>
        )}
      </div>
      <div className="flex gap-2">
        <Input readOnly value={token} className="min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.target.select()} />
        <Button
          size="sm"
          variant="outline"
          className="shrink-0"
          onClick={async () => {
            if (await copyText(token)) toast.success("Copied")
            else toast.error("Copy failed, select the token and copy manually")
          }}
        >
          Copy
        </Button>
      </div>
    </div>
  )
}
