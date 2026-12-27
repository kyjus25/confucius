import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import { AlertTriangleIcon, ArchiveIcon, CheckCircle2Icon, DownloadIcon, ShieldAlertIcon, UploadIcon } from "lucide-react"
import { api } from "@/lib/api"
import { useMe } from "@/lib/queries"
import { toast } from "@/lib/toast"
import {
  BACKUP_MAX_IMPORT_BYTES,
  type BackupCounts,
  type BackupDryRunResult,
  type BackupFormat,
  type BackupImportResult,
} from "@/lib/types"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"

export interface CountEntry {
  key: string
  label: string
  count: number
}

const COUNT_LABELS: [keyof BackupCounts, string][] = [
  ["cards", "Cards"],
  ["agents", "Agents"],
  ["calendar_events", "Calendar events"],
  ["chat", "Chat messages"],
  ["responses", "Responses"],
  ["block_submissions", "Block submissions"],
  ["webhooks", "Webhooks"],
  ["attachments", "Attachments"],
]

/** Extract displayable count entries safely from a dry-run or restore payload. */
export function backupCountEntries(counts: Partial<BackupCounts> | null | undefined): CountEntry[] {
  const safe = counts ?? {}
  return COUNT_LABELS.map(([key, label]) => {
    const raw = safe[key]
    const count = typeof raw === "number" && Number.isFinite(raw) ? raw : 0
    return { key, label, count }
  })
}

export function formatBackupLabel(format: string | undefined): string {
  if (format === "sqlite") return "SQLite"
  if (format === "json") return "JSON"
  return "Backup"
}

export function formatBackupBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "unknown size"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function buildConfirmCopy(plan: Pick<BackupDryRunResult, "format">): {
  whatHappens: string
  authorizationBoundary: string
} {
  const isSqlite = plan.format === "sqlite"
  const whatHappens = isSqlite
    ? "Restoring replaces the current SQLite database with this backup (replace mode only). Confucius saves an automatic rollback snapshot in data/backups before swapping files and keeps the latest 3 snapshots. API keys, wake secrets, and webhook signing secrets from the backup replace current keys; if your owner key changed, sign back in with the backup key."
    : "Restoring wipes current cards, agents, calendar events, chat, responses, block submissions, webhooks, and attachments, then loads this JSON backup (replace mode only). Confucius saves an automatic rollback snapshot in data/backups first and keeps the latest 3 snapshots. Your current owner API key stays valid so you are not locked out; agents are restored without keys and must re-enroll or rotate keys, and restored webhooks stay disabled until you rotate their signing secrets and re-enable them."

  const authorizationBoundary =
    "Owner-only action. Confucius stores intent and never executes external actions on its own. Restored cards and decisions remain inert records until your agents reconnect and run their own authorization checks."

  return { whatHappens, authorizationBoundary }
}

export interface BackupSectionProps {
  /** Optional overrides for isolated rendering/tests. */
  isOwnerOverride?: boolean
  initialPlan?: BackupDryRunResult | null
  initialResult?: BackupImportResult | null
}

export function BackupSection({ isOwnerOverride, initialPlan = null, initialResult = null }: BackupSectionProps = {}) {
  const { data: me } = useMe()
  const qc = useQueryClient()
  const isOwner = isOwnerOverride ?? me?.role === "owner"

  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null)
  const [plan, setPlan] = React.useState<BackupDryRunResult | null>(initialPlan)
  const [result, setResult] = React.useState<BackupImportResult | null>(initialResult)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState<"export-json" | "export-sqlite" | "dry-run" | "import" | null>(null)
  const [confirmOpen, setConfirmOpen] = React.useState(false)

  const clearSelection = () => {
    setSelectedFile(null)
    setPlan(null)
    setError(null)
    if (fileInputRef.current) fileInputRef.current.value = ""
  }

  const downloadBackup = async (format: BackupFormat) => {
    setBusy(format === "json" ? "export-json" : "export-sqlite")
    try {
      const res = await fetch(api.backupExportUrl(format))
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error ?? `Export failed (${res.status})`)
      }
      const blob = await res.blob()
      const disp = res.headers.get("content-disposition") ?? ""
      const match = /filename="([^"]+)"/.exec(disp)
      const filename = match?.[1] ?? `confucius-backup.${format}`
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      toast.success(`Exported ${formatBackupLabel(format)} backup`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed")
    } finally {
      setBusy(null)
    }
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null
    setResult(null)
    setPlan(null)
    setError(null)
    setSelectedFile(file)
    if (!file) return
    if (file.size > BACKUP_MAX_IMPORT_BYTES) {
      const limitMb = Math.round(BACKUP_MAX_IMPORT_BYTES / (1024 * 1024))
      setError(`File exceeds the ${limitMb} MB import limit.`)
      return
    }
    setBusy("dry-run")
    try {
      const dryRun = await api.dryRunBackupImport(file)
      setPlan(dryRun)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not inspect backup file")
    } finally {
      setBusy(null)
    }
  }

  const runRestore = async () => {
    if (!selectedFile || !plan?.confirm_token) return
    setBusy("import")
    setError(null)
    try {
      const res = await api.importBackup(selectedFile, plan.confirm_token)
      setResult(res)
      setPlan(null)
      setSelectedFile(null)
      setConfirmOpen(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
      await qc.invalidateQueries()
      toast.success("Backup restored")
    } catch (err) {
      setConfirmOpen(false)
      const msg = err instanceof Error ? err.message : "Restore failed"
      setError(msg)
      toast.error(msg)
    } finally {
      setBusy(null)
    }
  }

  const planConflicts = Array.isArray(plan?.conflicts) ? plan.conflicts : []
  const planWarnings = Array.isArray(plan?.warnings) ? plan.warnings : []
  const planSkipped = Array.isArray(plan?.skipped) ? plan.skipped : []
  const confirmCopy = plan ? buildConfirmCopy(plan) : null

  return (
    <Card className="py-5 shadow-none">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center gap-2 text-sm">
          <ArchiveIcon className="size-4 text-muted-foreground" />
          Backup
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 px-4">
        {!isOwner ? (
          <p className="text-xs text-muted-foreground">Backup export and restore are available to the owner account only.</p>
        ) : (
          <>
            {/* Export */}
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => void downloadBackup("json")}
                >
                  <DownloadIcon className="size-3.5" />
                  {busy === "export-json" ? "Exporting JSON..." : "Export JSON"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => void downloadBackup("sqlite")}
                >
                  <DownloadIcon className="size-3.5" />
                  {busy === "export-sqlite" ? "Exporting SQLite..." : "Export SQLite"}
                </Button>
              </div>
              <div className="space-y-1 text-xs text-muted-foreground">
                <p>JSON excludes secrets (API keys, wake secrets, webhook signing secrets, enrollment tokens, push subscriptions).</p>
                <p className="flex items-start gap-1.5 text-foreground/80">
                  <ShieldAlertIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
                  <span>SQLite is a full instance backup and contains secrets. Store it safely.</span>
                </p>
              </div>
            </div>

            {/* Import */}
            <div className="space-y-3 border-t pt-4">
              <div className="space-y-1.5">
                <Label htmlFor="backup-import-file" className="text-xs font-medium">
                  Restore from backup
                </Label>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Input
                    ref={fileInputRef}
                    id="backup-import-file"
                    type="file"
                    accept=".json,.sqlite,.sqlite3,.db,application/json"
                    disabled={busy !== null}
                    onChange={(e) => void handleFileChange(e)}
                    className="w-full min-w-0 flex-1 text-xs"
                  />
                  {(selectedFile || plan || error) && (
                    <Button size="sm" variant="ghost" className="self-start sm:self-auto" disabled={busy !== null} onClick={clearSelection}>
                      Clear
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Upload a JSON or SQLite backup (up to 50 MB) to preview before restoring.
                </p>
              </div>

              {busy === "dry-run" && (
                <p className="text-xs text-muted-foreground">Checking backup compatibility...</p>
              )}

              {error && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
                  {error}
                </div>
              )}

              {/* Dry-run plan (progressive disclosure) */}
              {plan && (
                <div className="space-y-3 rounded-xl border p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium">Dry-run plan</span>
                    <Badge variant="outline" className="text-[11px] font-normal">
                      {formatBackupLabel(plan.format)}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-[11px] font-normal">
                      schema v{plan.schema_version ?? "?"}
                    </Badge>
                    <Badge variant="outline" className="text-[11px] font-normal">
                      replace mode
                    </Badge>
                  </div>

                  {selectedFile && (
                    <p className="font-mono text-xs text-muted-foreground break-all">
                      {selectedFile.name} ({formatBackupBytes(selectedFile.size)})
                    </p>
                  )}

                  <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 md:grid-cols-3">
                    {backupCountEntries(plan.counts).map((entry) => (
                      <div key={entry.key} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border px-2.5 py-2 sm:block">
                        <dt className="truncate text-muted-foreground">{entry.label}</dt>
                        <dd className="font-mono text-sm font-medium">{entry.count}</dd>
                      </div>
                    ))}
                  </dl>

                  {planConflicts.length > 0 && (
                    <div className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
                      <p className="flex items-center gap-1.5 font-medium">
                        <AlertTriangleIcon className="size-3.5 shrink-0" />
                        Conflicts found ({planConflicts.length})
                      </p>
                      <ul className="list-disc space-y-0.5 pl-4">
                        {planConflicts.slice(0, 6).map((c, idx) => (
                          <li key={idx} className="break-words">
                            {c}
                          </li>
                        ))}
                        {planConflicts.length > 6 && (
                          <li>And {planConflicts.length - 6} more conflicts.</li>
                        )}
                      </ul>
                    </div>
                  )}

                  {planSkipped.length > 0 && (
                    <div className="space-y-1 rounded-lg border p-3 text-xs">
                      <p className="font-medium">
                        Skipped attachments ({planSkipped.length})
                      </p>
                      <ul className="space-y-0.5 text-muted-foreground">
                        {planSkipped.slice(0, 5).map((item) => (
                          <li key={item.id} className="break-all">
                            <span className="font-mono text-foreground">{item.name}</span>: {item.reason}
                          </li>
                        ))}
                        {planSkipped.length > 5 && (
                          <li>And {planSkipped.length - 5} more attachments without embedded bytes.</li>
                        )}
                      </ul>
                    </div>
                  )}

                  {planWarnings.length > 0 && (
                    <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                      {planWarnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                      <AlertDialogTrigger asChild>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy !== null || planConflicts.length > 0 || !plan.confirm_token}
                        >
                          <UploadIcon className="size-3.5" />
                          {busy === "import" ? "Restoring..." : "Restore backup"}
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Replace instance data with this backup?</AlertDialogTitle>
                          <AlertDialogDescription asChild>
                            <div className="space-y-3 text-sm text-muted-foreground">
                              <p>{confirmCopy?.whatHappens}</p>
                              <p>{confirmCopy?.authorizationBoundary}</p>
                            </div>
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel disabled={busy === "import"}>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            variant="destructive"
                            disabled={busy === "import"}
                            onClick={(ev) => {
                              ev.preventDefault()
                              void runRestore()
                            }}
                          >
                            {busy === "import" ? "Restoring..." : "Yes, replace data"}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                    {planConflicts.length > 0 && (
                      <span className="text-xs text-destructive">Resolve conflicts in the backup file before restoring.</span>
                    )}
                  </div>
                </div>
              )}

              {/* Result summary */}
              {result && (
                <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <CheckCircle2Icon className="size-4 shrink-0 text-primary" />
                    <span className="font-medium">Restore complete</span>
                    <Badge variant="outline" className="text-[11px] font-normal">
                      {formatBackupLabel(result.format)}
                    </Badge>
                  </div>
                  <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                    {backupCountEntries(result.counts).map((entry) => (
                      <div key={entry.key} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border bg-background px-2.5 py-2 sm:block">
                        <dt className="truncate text-muted-foreground">{entry.label}</dt>
                        <dd className="font-mono text-sm font-medium">{entry.count}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="space-y-1 text-muted-foreground">
                    {result.rollback_snapshot && (
                      <p className="break-all">
                        Rollback snapshot: <code className="font-mono text-foreground">{result.rollback_snapshot}</code>
                      </p>
                    )}
                    {result.format === "json" ? (
                      <p>Your owner API key was preserved. Re-enroll or rotate keys for restored agents, and rotate secrets to re-enable restored webhooks.</p>
                    ) : (
                      <p>Database swapped and reopened. If the backup had a different owner key, sign in again with it.</p>
                    )}
                    {Array.isArray(result.skipped) && result.skipped.length > 0 && (
                      <p>{result.skipped.length} attachment{result.skipped.length === 1 ? "" : "s"} restored as metadata only.</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
