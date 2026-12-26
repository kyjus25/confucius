import * as React from "react"
import { ChevronDownIcon, CopyIcon, PlusIcon, RefreshCwIcon, WebhookIcon } from "lucide-react"
import { toast } from "@/lib/toast"
import { copyText } from "@/lib/copy"
import { relative } from "@/lib/format"
import {
  useCreateWebhook,
  useDeleteWebhook,
  useMe,
  useRotateWebhookSecret,
  useTestWebhook,
  useUpdateWebhook,
  useWebhookDeliveries,
  useWebhooks,
} from "@/lib/queries"
import {
  WEBHOOK_EVENTS,
  type Webhook,
  type WebhookDelivery,
} from "@/lib/types"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Checkbox } from "@/components/ui/checkbox"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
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

// ---------------------------------------------------------------------------
// Pure UI helpers (safe fallbacks on unknown/legacy values; unit-tested)
// ---------------------------------------------------------------------------

export function webhookDisplayLabel(webhook: Pick<Webhook, "label" | "url">): string {
  const trimmed = webhook.label?.trim()
  if (trimmed) return trimmed
  try {
    return new URL(webhook.url).host || webhook.url
  } catch {
    return webhook.url || "Webhook"
  }
}

export function toggleEventSelection(events: string[], eventName: string, checked: boolean): string[] {
  const set = new Set(events)
  if (checked) set.add(eventName)
  else set.delete(eventName)
  return Array.from(set)
}

export function formatAttempts(attempts: number): string {
  const safe = Number.isFinite(attempts) && attempts >= 0 ? Math.floor(attempts) : 0
  return safe === 1 ? "1 attempt" : `${safe} attempts`
}

export function deliveryStatusPresentation(status: string): {
  label: string
  className: string
} {
  switch (status) {
    case "delivered":
      return {
        label: "Delivered",
        className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
      }
    case "pending":
      return {
        label: "Pending",
        className: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
      }
    case "failed":
      return {
        label: "Failed",
        className: "border-destructive/40 bg-destructive/10 text-destructive",
      }
    default:
      return {
        label: status || "Unknown",
        className: "border-border bg-muted text-muted-foreground",
      }
  }
}

export function eventOptionChoices(current: string[]): string[] {
  const merged = new Set<string>(WEBHOOK_EVENTS)
  for (const ev of current) {
    if (typeof ev === "string" && ev.trim()) merged.add(ev.trim())
  }
  return Array.from(merged)
}

// ---------------------------------------------------------------------------
// Copyable once-only secret dialog
// ---------------------------------------------------------------------------

interface SecretRevealState {
  mode: "created" | "rotated"
  label: string
  secret: string
}

export function WebhookSecretDialog({
  reveal,
  onClose,
}: {
  reveal: SecretRevealState | null
  onClose: () => void
}) {
  const [copied, setCopied] = React.useState(false)
  React.useEffect(() => {
    setCopied(false)
  }, [reveal?.secret])

  const copy = async () => {
    if (!reveal) return
    if (await copyText(reveal.secret)) {
      setCopied(true)
      toast.success("Signing secret copied")
    } else {
      toast.error("Copy failed. Select the secret and copy it manually.")
    }
  }

  return (
    <Dialog open={!!reveal} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {reveal?.mode === "rotated" ? "New signing secret" : "Signing secret"}
          </DialogTitle>
          <DialogDescription>
            {reveal?.mode === "rotated"
              ? "Copy this secret now. The previous secret stops working immediately and this value will not be shown again."
              : "Copy this secret now. It will not be shown again."}
          </DialogDescription>
        </DialogHeader>
        {reveal && (
          <div className="space-y-3">
            {reveal.label && (
              <p className="text-xs font-medium text-muted-foreground">{reveal.label}</p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                readOnly
                value={reveal.secret}
                aria-label="Webhook signing secret"
                className="min-w-0 flex-1 font-mono text-xs"
                onFocus={(e) => e.target.select()}
              />
              <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={copy}>
                <CopyIcon className="size-3.5" />
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button type="button" size="sm" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Expandable delivery log
// ---------------------------------------------------------------------------

function DeliveryRow({ delivery }: { delivery: WebhookDelivery }) {
  const badge = deliveryStatusPresentation(delivery.status)
  const codeText = delivery.last_status_code !== null ? `HTTP ${delivery.last_status_code}` : null
  const showError = delivery.last_error && delivery.last_error !== codeText
  return (
    <li className="space-y-1 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge variant="outline" className={`text-[11px] font-normal ${badge.className}`}>
          {badge.label}
        </Badge>
        <code className="font-mono text-foreground break-all">{delivery.event_type}</code>
        <span className="text-muted-foreground">{formatAttempts(delivery.attempts)}</span>
        {codeText && <span className="font-mono text-muted-foreground">{codeText}</span>}
        <span className="text-muted-foreground sm:ml-auto">{relative(delivery.created_at)}</span>
      </div>
      {showError && (
        <p className="text-destructive/90 break-words">{delivery.last_error}</p>
      )}
      {delivery.status === "pending" && delivery.next_retry_at && (
        <p className="text-muted-foreground">Next retry {relative(delivery.next_retry_at)}</p>
      )}
    </li>
  )
}

function WebhookDeliveriesPanel({ webhookId, open }: { webhookId: string; open: boolean }) {
  const { data: deliveries = [], isPending, isFetching, refetch } = useWebhookDeliveries(webhookId, open)
  return (
    <div className="space-y-2 border-t pt-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">Recent deliveries</p>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          <RefreshCwIcon className={`size-3 ${isFetching ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>
      {isPending ? (
        <p className="text-xs text-muted-foreground">Loading deliveries...</p>
      ) : deliveries.length === 0 ? (
        <p className="text-xs text-muted-foreground">No deliveries yet.</p>
      ) : (
        <ul className="divide-y">
          {deliveries.map((d) => (
            <DeliveryRow key={d.id} delivery={d} />
          ))}
        </ul>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Single webhook item
// ---------------------------------------------------------------------------

function WebhookRow({
  webhook,
  onRevealSecret,
}: {
  webhook: Webhook
  onRevealSecret: (reveal: SecretRevealState) => void
}) {
  const updateWebhook = useUpdateWebhook()
  const rotateSecret = useRotateWebhookSecret()
  const deleteWebhook = useDeleteWebhook()
  const testWebhook = useTestWebhook()

  const [deliveriesOpen, setDeliveriesOpen] = React.useState(false)
  const [editing, setEditing] = React.useState(false)
  const [label, setLabel] = React.useState(webhook.label)
  const [url, setUrl] = React.useState(webhook.url)
  const [events, setEvents] = React.useState<string[]>(webhook.events)

  React.useEffect(() => {
    if (!editing) {
      setLabel(webhook.label)
      setUrl(webhook.url)
      setEvents(webhook.events)
    }
  }, [editing, webhook.label, webhook.url, webhook.events])

  const displayName = webhookDisplayLabel(webhook)
  const eventChoices = eventOptionChoices(events)
  const busy =
    updateWebhook.isPending || rotateSecret.isPending || deleteWebhook.isPending || testWebhook.isPending

  const handleToggleEnabled = async (checked: boolean) => {
    try {
      await updateWebhook.mutateAsync({ id: webhook.id, patch: { enabled: checked } })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update webhook")
    }
  }

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (events.length === 0) {
      toast.error("Select at least one event")
      return
    }
    try {
      await updateWebhook.mutateAsync({
        id: webhook.id,
        patch: { label: label.trim(), url: url.trim(), events },
      })
      setEditing(false)
      toast.success("Webhook saved")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save webhook")
    }
  }

  const handleRotate = async () => {
    try {
      const updated = await rotateSecret.mutateAsync(webhook.id)
      onRevealSecret({ mode: "rotated", label: webhookDisplayLabel(updated), secret: updated.secret })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not rotate secret")
    }
  }

  const handleDelete = async () => {
    try {
      await deleteWebhook.mutateAsync(webhook.id)
      toast.success("Webhook deleted")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete webhook")
    }
  }

  const handleTest = async () => {
    try {
      const delivery = await testWebhook.mutateAsync(webhook.id)
      setDeliveriesOpen(true)
      if (delivery.status === "delivered") {
        toast.success(`Test delivered (HTTP ${delivery.last_status_code ?? 200})`)
      } else {
        toast.error(delivery.last_error || "Test delivery failed")
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send test delivery")
    }
  }

  return (
    <Collapsible open={deliveriesOpen} onOpenChange={setDeliveriesOpen}>
      <div className="space-y-3 rounded-xl border p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="truncate text-sm font-medium">{displayName}</p>
            <p className="font-mono text-xs text-muted-foreground break-all">{webhook.url}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Switch
              checked={webhook.enabled}
              disabled={busy}
              aria-label={`Enable ${displayName}`}
              onCheckedChange={(checked) => void handleToggleEnabled(checked)}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {webhook.events.map((ev) => (
            <Badge key={ev} variant="outline" className="font-mono text-[11px] font-normal">
              {ev}
            </Badge>
          ))}
        </div>

        {editing && (
          <form onSubmit={handleSaveEdit} className="space-y-3 rounded-lg border bg-muted/20 p-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`wh-label-${webhook.id}`}>Label</Label>
                <Input
                  id={`wh-label-${webhook.id}`}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Relay receiver"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`wh-url-${webhook.id}`}>Endpoint URL</Label>
                <Input
                  id={`wh-url-${webhook.id}`}
                  type="url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://receiver.example/webhooks/confucius"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Events</Label>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-4">
                {eventChoices.map((ev) => {
                  const id = `wh-ev-${webhook.id}-${ev}`
                  return (
                    <label key={ev} htmlFor={id} className="flex items-center gap-2 text-xs">
                      <Checkbox
                        id={id}
                        checked={events.includes(ev)}
                        onCheckedChange={(c) => setEvents((prev) => toggleEventSelection(prev, ev, c === true))}
                      />
                      <span className="font-mono">{ev}</span>
                    </label>
                  )
                })}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" disabled={busy || !url.trim() || events.length === 0}>
                Save
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="xs" variant="outline" disabled={busy} onClick={handleTest}>
            {testWebhook.isPending ? "Testing..." : "Test"}
          </Button>
          <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => setEditing((v) => !v)}>
            {editing ? "Close edit" : "Edit"}
          </Button>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" size="xs" variant="outline" disabled={busy}>
                Rotate secret
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Rotate signing secret?</AlertDialogTitle>
                <AlertDialogDescription>
                  The current secret stops working immediately. Update your receiver with the new secret shown next.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction disabled={rotateSecret.isPending} onClick={handleRotate}>
                  Rotate secret
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" size="xs" variant="ghost" className="text-destructive" disabled={busy}>
                Delete
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete webhook?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes {displayName} and its delivery history. There is no undo.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction variant="destructive" disabled={deleteWebhook.isPending} onClick={handleDelete}>
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <CollapsibleTrigger asChild>
            <Button type="button" size="xs" variant="ghost" className="sm:ml-auto">
              Deliveries
              <ChevronDownIcon
                className={`size-3.5 transition-transform ${deliveriesOpen ? "rotate-180" : ""}`}
              />
            </Button>
          </CollapsibleTrigger>
        </div>

        <CollapsibleContent>
          <WebhookDeliveriesPanel webhookId={webhook.id} open={deliveriesOpen} />
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}

// ---------------------------------------------------------------------------
// Main Settings section
// ---------------------------------------------------------------------------

export function WebhooksCard() {
  const { data: me } = useMe()
  const isOwner = me?.role === "owner"
  const { data: webhooks = [], isPending } = useWebhooks(isOwner)
  const createWebhook = useCreateWebhook()

  const [adding, setAdding] = React.useState(false)
  const [label, setLabel] = React.useState("")
  const [url, setUrl] = React.useState("")
  const [events, setEvents] = React.useState<string[]>([...WEBHOOK_EVENTS])
  const [reveal, setReveal] = React.useState<SecretRevealState | null>(null)

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!url.trim()) return
    if (events.length === 0) {
      toast.error("Select at least one event")
      return
    }
    try {
      const created = await createWebhook.mutateAsync({
        label: label.trim(),
        url: url.trim(),
        events,
      })
      setLabel("")
      setUrl("")
      setEvents([...WEBHOOK_EVENTS])
      setAdding(false)
      setReveal({ mode: "created", label: webhookDisplayLabel(created), secret: created.secret })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create webhook")
    }
  }

  return (
    <Card className="py-5 shadow-none">
      <CardHeader className="flex flex-row items-center justify-between gap-2 px-4">
        <CardTitle className="flex items-center gap-2 text-sm">
          <WebhookIcon className="size-4 text-muted-foreground" />
          Webhooks
        </CardTitle>
        {isOwner && (
          <Button type="button" size="xs" variant="outline" onClick={() => setAdding((v) => !v)}>
            <PlusIcon className="size-3.5" />
            {adding ? "Cancel" : "Add webhook"}
          </Button>
        )}
      </CardHeader>

      <CardContent className="space-y-4 px-4">
        {!isOwner ? (
          <p className="text-xs text-muted-foreground">Webhooks are managed by the owner account only.</p>
        ) : (
          <>
            {adding && (
              <form onSubmit={handleCreate} className="space-y-3 rounded-xl border border-dashed p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="new-webhook-label">Label</Label>
                    <Input
                      id="new-webhook-label"
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      placeholder="Relay receiver"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="new-webhook-url">Endpoint URL</Label>
                    <Input
                      id="new-webhook-url"
                      type="url"
                      required
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="https://receiver.example/webhooks/confucius"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Events</Label>
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-4">
                    {WEBHOOK_EVENTS.map((ev) => {
                      const id = `new-wh-ev-${ev}`
                      return (
                        <label key={ev} htmlFor={id} className="flex items-center gap-2 text-xs">
                          <Checkbox
                            id={id}
                            checked={events.includes(ev)}
                            onCheckedChange={(c) => setEvents((prev) => toggleEventSelection(prev, ev, c === true))}
                          />
                          <span className="font-mono">{ev}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={createWebhook.isPending || !url.trim() || events.length === 0}
                  >
                    {createWebhook.isPending ? "Creating..." : "Create webhook"}
                  </Button>
                </div>
              </form>
            )}

            {isPending ? (
              <p className="text-xs text-muted-foreground">Loading...</p>
            ) : webhooks.length === 0 ? (
              <p className="text-xs text-muted-foreground">No webhooks configured.</p>
            ) : (
              <div className="space-y-3">
                {webhooks.map((wh) => (
                  <WebhookRow key={wh.id} webhook={wh} onRevealSecret={setReveal} />
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>

      <WebhookSecretDialog reveal={reveal} onClose={() => setReveal(null)} />
    </Card>
  )
}
