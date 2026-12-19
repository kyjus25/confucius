import * as React from "react"
import { createFileRoute } from "@tanstack/react-router"
import { BellIcon, DatabaseIcon, KeyboardIcon, MonitorIcon, MoonIcon, ServerIcon, SunIcon } from "lucide-react"
import { useTheme } from "next-themes"
import { toast } from "@/lib/toast"
import { copyText } from "@/lib/copy"
import { useAgents, useMe, useRetryDelivery, useTickets, queryKeys } from "@/lib/queries"
import { useQueryClient } from "@tanstack/react-query"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { AgentAvatar, DeliveryBadge } from "@/components/ticket/meta"
import { relative } from "@/lib/format"
import { SCHEMA_VERSION } from "@/lib/types"
import { Page, PageTitle } from "@/components/page"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog"

export const Route = createFileRoute("/settings")({
  component: SettingsPage,
})

const SHORTCUTS: [string, string[]][] = [
  ["Next / previous ticket", ["j", "k"]],
  ["Expand or collapse ticket", ["e"]],
  ["Open full ticket", ["o"]],
  ["Pick option 1–9 (when expanded)", ["1", "…", "9"]],
  ["Snooze until tomorrow morning", ["s"]],
  ["Dismiss (asks why)", ["x"]],
  ["Ask agent to check status", ["r"]],
  ["Go to Home / Inbox / History", ["g", "h / i / y"]],
  ["Command palette", ["⌘", "K"]],
  ["Show shortcuts overlay", ["?"]],
]

const ENDPOINTS = [
  ["POST", "/api/tickets", "Create or update-in-place by dedupe_key"],
  ["PATCH", "/api/tickets/:id", "Partial update + change_note"],
  ["POST", "/api/tickets/:id/withdraw", "Agent withdraws ticket (resolved elsewhere)"],
  ["GET", "/api/tickets?status=open", "List tickets (agent view: own tickets)"],
  ["GET", "/api/decisions?since=...", "Poll for decisions on own tickets"],
  ["POST", "/api/tickets/:id/decide", "Record answers, wake agent"],
  ["POST", "/api/tickets/:id/snooze", "Defer ticket"],
  ["GET", "/api/schema", `Versioned component + ticket schema (v${SCHEMA_VERSION})`],
  ["GET", "/health", "Liveness + SQLite WAL status"],
] as const


async function apiJson(path: string, init?: RequestInit) {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error ?? "Request failed")
  return body
}
function TokenReveal({ label, token }: { label: string; token: string }) {
  return (
    <div className="space-y-1.5 rounded-lg border border-warning/40 bg-warning/5 p-3">
      <p className="text-xs font-medium">{label} — save it now, it will not be shown again.</p>
      <div className="flex gap-2">
        <Input readOnly value={token} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
        <Button size="sm" variant="outline" onClick={async () => {
          if (await copyText(token)) toast.success("Copied")
          else toast.error("Copy failed, select the token and copy manually")
        }}>Copy</Button>
      </div>
    </div>
  )
}
function ProfileCard() {
  const { data: me } = useMe()
  const qc = useQueryClient()
  const [first, setFirst] = React.useState("")
  const [last, setLast] = React.useState("")
  const [token, setToken] = React.useState<string>()
  React.useEffect(() => { if (me) { setFirst(me.firstName ?? ""); setLast(me.lastName ?? "") } }, [me?.id])
  const save = async () => {
    try { await apiJson("/api/me/profile", { method: "PATCH", body: JSON.stringify({ firstName: first, lastName: last }) }); qc.invalidateQueries({ queryKey: queryKeys.me }); toast.success("Profile saved") }
    catch (e) { toast.error(e instanceof Error ? e.message : "Failed") }
  }
  const upload = async (f: File) => {
    const form = new FormData(); form.append("file", f)
    const res = await fetch("/api/me/avatar", { method: "POST", body: form })
    if (!res.ok) { toast.error("Picture upload failed"); return }
    qc.invalidateQueries({ queryKey: queryKeys.me }); toast.success("Picture updated"); window.location.reload()
  }
  return (
    <Card className="py-5 shadow-none">
      <CardHeader className="px-4"><CardTitle className="text-sm">Your profile</CardTitle></CardHeader>
      <CardContent className="space-y-4 px-4">
        <div className="flex flex-col items-center gap-2 text-center">
          <AgentAvatar id="owner" className="size-20 rounded-2xl text-2xl" />
          <p className="text-base font-medium">{me?.name ?? "Owner"}</p>
          <div className="space-y-1"><Label htmlFor="pfp">Profile picture</Label>
            <Input id="pfp" type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="max-w-56"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f) }} /></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2"><Label>First name</Label><Input value={first} onChange={(e) => setFirst(e.target.value)} /></div>
          <div className="space-y-2"><Label>Last name</Label><Input value={last} onChange={(e) => setLast(e.target.value)} /></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={save} disabled={!first.trim()}>Save profile</Button>
          <Button size="sm" variant="outline" onClick={async () => { const r = await apiJson("/api/me/token", { method: "POST" }); setToken(r.token) }}>Regenerate my API token</Button>
        </div>
        {token && <TokenReveal label="New owner token" token={token} />}
      </CardContent>
    </Card>
  )
}
function AgentsCard() {
  const { data: agents = [] } = useAgents()
  const qc = useQueryClient()
  const [draft, setDraft] = React.useState({ name: "", wakeUrl: "", wakeToken: "" })
  const [edits, setEdits] = React.useState<Record<string, { name: string; wakeUrl: string; wakeToken: string }>>({})
  const [token, setToken] = React.useState<{ label: string; token: string }>()
  const [enrollToken, setEnrollToken] = React.useState<string>()
  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.agents })
  const run = async (fn: () => Promise<void>) => { try { await fn(); refresh() } catch (e) { toast.error(e instanceof Error ? e.message : "Failed") } }
  return (
    <Card className="py-5 shadow-none">
      <CardHeader className="px-4"><CardTitle className="text-sm">Agents</CardTitle></CardHeader>
      <CardContent className="space-y-4 px-4">
        {token && <TokenReveal label={token.label} token={token.token} />}
        {agents.map((a) => {
          const e = edits[a.id] ?? { name: a.name, wakeUrl: a.wakeUrl ?? "", wakeToken: "" }
          const set = (patch: Partial<typeof e>) => setEdits({ ...edits, [a.id]: { ...e, ...patch } })
          return (
            <fieldset key={a.id} className="space-y-3 rounded-xl border p-4">
              <div className="relative flex flex-col items-center gap-2 text-center">
                <AgentAvatar id={a.id} className="size-20 rounded-2xl text-2xl" />
                <div className="min-w-0">
                  <p className="truncate text-base font-medium">{a.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">{a.id} · {a.keyPrefix || "no key"}</p>
                </div>
                <Button size="sm" variant="ghost" className="absolute top-0 right-0 text-destructive"
                  onClick={() => run(async () => { await apiJson(`/api/agents/${a.id}`, { method: "DELETE" }); toast.success("Agent removed") })}>Remove</Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2"><Label>Name</Label><Input value={e.name} onChange={(ev) => set({ name: ev.target.value })} /></div>
                <div className="space-y-2"><Label>Profile picture</Label>
                  <Input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={async (ev) => {
                    const f = ev.target.files?.[0]; if (!f) return
                    const form = new FormData(); form.append("file", f)
                    const res = await fetch(`/api/agents/${a.id}/avatar`, { method: "POST", body: form })
                    if (res.ok) { toast.success("Picture updated"); refresh(); window.location.reload() } else toast.error("Upload failed")
                  }} /></div>
                <div className="space-y-2"><Label>Wake URL</Label><Input placeholder="https://…/wake" value={e.wakeUrl} onChange={(ev) => set({ wakeUrl: ev.target.value })} /></div>
                <div className="space-y-2"><Label>Wake secret{a.hasWakeToken ? " (set; blank keeps it)" : ""}</Label>
                  <Input type="password" autoComplete="off" value={e.wakeToken} onChange={(ev) => set({ wakeToken: ev.target.value })} /></div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => run(async () => { await apiJson(`/api/agents/${a.id}`, { method: "PATCH", body: JSON.stringify({ name: e.name, wakeUrl: e.wakeUrl, ...(e.wakeToken ? { wakeToken: e.wakeToken } : {}) }) }); toast.success("Agent saved") })}>Save</Button>
                <Button size="sm" variant="outline" onClick={() => run(async () => { const r = await apiJson(`/api/agents/${a.id}/key`, { method: "POST" }); setToken({ label: `${a.name} API key`, token: r.token }) })}>Regenerate API key</Button>
                <Button size="sm" variant="outline" onClick={() => run(async () => {
                  const r = await apiJson(`/api/agents/${a.id}/test-push`, { method: "POST" })
                  qc.invalidateQueries({ queryKey: queryKeys.tickets })
                  toast.success("Test ticket pushed", { description: r.wake === "sent" ? "Wake ping sent." : r.wake === "failed" ? "Wake ping failed; agent can still poll." : "No wake URL; agent polls for decisions." })
                })}>Test push</Button>
              </div>
            </fieldset>
          )
        })}
        <div className="space-y-2 rounded-xl border border-dashed p-4">
          <p className="text-sm font-medium">Let an agent enroll itself</p>
          <p className="text-xs text-muted-foreground">
            Create a single-use enrollment token (valid 24 hours) and hand it to the agent.
            It signs up via <code className="font-mono">POST /api/agents/enroll</code> and gets its own API key,
            plus a generated wake secret if it enrolls with a wake URL.
          </p>
          <Button size="sm" variant="outline" onClick={async () => {
            try { const r = await apiJson("/api/agents/enrollment-token", { method: "POST" }); setEnrollToken(r.token) }
            catch (e) { toast.error(e instanceof Error ? e.message : "Failed") }
          }}>Create enrollment token</Button>
          {enrollToken && <TokenReveal label="Enrollment token (single use, 24 hours)" token={enrollToken} />}
        </div>
        <fieldset className="space-y-3 rounded-xl border border-dashed p-4">
          <legend className="text-sm font-medium">Add agent</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-2"><Label>Name</Label><Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
            <div className="space-y-2"><Label>Wake URL</Label><Input placeholder="https://…/wake" value={draft.wakeUrl} onChange={(e) => setDraft({ ...draft, wakeUrl: e.target.value })} /></div>
            <div className="space-y-2"><Label>Wake secret</Label><Input type="password" autoComplete="off" value={draft.wakeToken} onChange={(e) => setDraft({ ...draft, wakeToken: e.target.value })} /></div>
          </div>
          <Button size="sm" disabled={!draft.name.trim()} onClick={() => run(async () => {
            const r = await apiJson("/api/agents", { method: "POST", body: JSON.stringify(draft) })
            setToken({ label: `${r.name} API key`, token: r.token }); setDraft({ name: "", wakeUrl: "", wakeToken: "" })
          })}>Add agent</Button>
        </fieldset>
      </CardContent>
    </Card>
  )
}


function DeliveryCard() {
  const { data: tickets = [], isPending } = useTickets()
  const retryDelivery = useRetryDelivery()
  const decisions = tickets
    .filter((c) => c.decision)
    .sort((a, b) => +new Date(b.decision!.at) - +new Date(a.decision!.at))
    .slice(0, 10)
  return (
    <Card className="py-5 shadow-none">
      <CardHeader className="px-4"><CardTitle className="text-sm">Decision delivery</CardTitle></CardHeader>
      <CardContent className="space-y-2 px-4">
        {isPending ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : decisions.length === 0 ? (
          <p className="text-xs text-muted-foreground">No decisions yet. Answers you give in the inbox show up here with their delivery state.</p>
        ) : (
          decisions.map((c) => {
            const d = c.decision!
            const needsRetry = d.delivery === "retrying" || d.delivery === "failed"
            return (
              <div key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="min-w-0 flex-1 truncate font-medium">{c.title}</span>
                <span className="text-muted-foreground">{d.optionLabel ?? "Dismissed"} · {relative(d.at)}</span>
                <DeliveryBadge status={d.delivery} attempts={d.attempts} />
                {needsRetry && (
                  <Button size="xs" variant="outline" onClick={() => retryDelivery.mutate({ id: c.id })}>Retry</Button>
                )}
              </div>
            )
          })
        )}
      </CardContent>
    </Card>
  )
}

function DangerZoneCard() {
  const [wiping, setWiping] = React.useState(false)
  const wipe = async () => {
    setWiping(true)
    try {
      await apiJson("/api/wipe", { method: "POST" })
      // Server cleared the session cookie; full reload lands on onboarding.
      window.location.href = "/login"
    } catch (e) {
      setWiping(false)
      toast.error(e instanceof Error ? e.message : "Wipe failed")
    }
  }
  return (
    <Card className="border-destructive/40 py-5 shadow-none">
      <CardHeader className="px-4"><CardTitle className="text-sm text-destructive">Danger zone</CardTitle></CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3 px-4">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          Wipe deletes everything: profile, agents, keys, tickets, attachments. You land back on onboarding.
        </p>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" disabled={wiping}>Wipe everything</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Wipe everything?</AlertDialogTitle>
              <AlertDialogDescription>
                Your profile, every agent and API key, all tickets, decisions, chat and attachments are
                deleted for good. There is no undo. You will be signed out and taken back to onboarding
                to set up from scratch.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" disabled={wiping} onClick={wipe}>
                {wiping ? "Wiping…" : "Yes, wipe it all"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  )
}

function SettingsPage() {
  const { theme, setTheme } = useTheme()
  const [staleDays, setStaleDays] = React.useState("7")
  const [pushNow, setPushNow] = React.useState(true)
  const [offlineDigest, setOfflineDigest] = React.useState(true)

  return (
    <Page crumbs={[{ label: "Settings" }]}>
      <PageTitle title="Settings" />

      <div className="max-w-3xl space-y-6">
        <ProfileCard />
        <AgentsCard />
        <DeliveryCard />
        {/* Appearance */}
        <Card className="py-5 shadow-none">
          <CardHeader className="px-4">
            <CardTitle className="text-sm">Appearance</CardTitle>
          </CardHeader>
          <CardContent className="px-4">
            <ToggleGroup type="single" value={theme} onValueChange={(v) => v && setTheme(v)} variant="outline" size="sm">
              <ToggleGroupItem value="light">
                <SunIcon />
                Light
              </ToggleGroupItem>
              <ToggleGroupItem value="dark">
                <MoonIcon />
                Dark
              </ToggleGroupItem>
              <ToggleGroupItem value="system">
                <MonitorIcon />
                System
              </ToggleGroupItem>
            </ToggleGroup>
          </CardContent>
        </Card>

        {/* Inbox rules & notifications */}
        <Card className="py-5 shadow-none">
          <CardHeader className="px-4">
            <CardTitle className="flex items-center gap-2 text-sm">
              <BellIcon className="size-4 text-muted-foreground" />
              Inbox & notifications
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4">
            <FieldGroup>
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="push-now">Web push for urgency: now</FieldLabel>
                  <FieldDescription>Push when a ticket is Now.</FieldDescription>
                </FieldContent>
                <Switch
                  id="push-now"
                  checked={pushNow}
                  onCheckedChange={(v) => {
                    setPushNow(v)
                    toast(v ? "Push on" : "Push off")
                  }}
                />
              </Field>
              <FieldSeparator />
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="offline-digest">Offline pile-up ping</FieldLabel>
                  <FieldDescription>One ping if tickets pile up.</FieldDescription>
                </FieldContent>
                <Switch id="offline-digest" checked={offlineDigest} onCheckedChange={setOfflineDigest} />
              </Field>
              <FieldSeparator />
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel>Staleness threshold</FieldLabel>
                  <FieldDescription>Flag older tickets as Stale.</FieldDescription>
                </FieldContent>
                <Select value={staleDays} onValueChange={setStaleDays}>
                  <SelectTrigger size="sm" className="w-40 shrink-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="3">3 days</SelectItem>
                    <SelectItem value="7">7 days (default)</SelectItem>
                    <SelectItem value="14">14 days</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
          </CardContent>
        </Card>

        {/* Keyboard navigation */}
        <Card className="py-5 shadow-none">
          <CardHeader className="px-4">
            <CardTitle className="flex items-center gap-2 text-sm">
              <KeyboardIcon className="size-4 text-muted-foreground" />
              Keyboard navigation
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4">
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-x-8 divide-y text-xs sm:grid-cols-2">
              {SHORTCUTS.map(([label, keys]) => (
                <li key={label} className="flex items-center justify-between gap-2 py-2">
                  <span className="text-muted-foreground">{label}</span>
                  <KbdGroup>
                    {keys.map((k) =>
                      k === "…" ? (
                        <span key={k} className="text-muted-foreground">
                          –
                        </span>
                      ) : (
                        <Kbd key={k}>{k}</Kbd>
                      ),
                    )}
                  </KbdGroup>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        {/* Hosting & wake receiver */}
        <Card className="py-5 shadow-none">
          <CardHeader className="px-4">
            <CardTitle className="flex items-center gap-2 text-sm">
              <ServerIcon className="size-4 text-muted-foreground" />
              Instance & wake receiver
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4">
            <dl className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm sm:grid-cols-[minmax(8rem,auto)_minmax(0,1fr)]">
              <dt className="text-muted-foreground">Host</dt>
              <dd className="min-w-0 font-mono text-xs break-all">confucius.example.com (private network)</dd>
              <dt className="text-muted-foreground">Storage</dt>
              <dd className="inline-flex min-w-0 flex-wrap items-center gap-1.5 text-xs break-all">
                <DatabaseIcon className="size-3.5 text-muted-foreground" />
                SQLite (WAL) · <span className="font-mono">/data/confucius.db</span>
              </dd>
              <dt className="text-muted-foreground">Wake receiver</dt>
              <dd className="min-w-0 font-mono text-xs break-all">http://relay-receiver.example.internal:4100/wake</dd>
              <dt className="text-muted-foreground">Schema version</dt>
              <dd>
                <Badge variant="outline" className="font-mono text-[11px]">
                  v{SCHEMA_VERSION} (accepts N / N-1)
                </Badge>
              </dd>
            </dl>
          </CardContent>
        </Card>

        {/* API sketch */}
        <Card className="py-5 shadow-none">
          <CardHeader className="px-4">
            <CardTitle className="text-sm">HTTP API contract</CardTitle>
          </CardHeader>
          <CardContent className="px-4">
            <ul className="divide-y text-xs">
              {ENDPOINTS.map(([method, path, desc]) => (
                <li key={path} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
                  <span className="w-12 font-mono font-semibold text-primary">{method}</span>
                  <code className="font-mono text-foreground">{path}</code>
                  <span className="text-muted-foreground sm:ml-auto">{desc}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <DangerZoneCard />
      </div>
    </Page>
  )
}
