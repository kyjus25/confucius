import * as React from "react"
import { createFileRoute, Link, useNavigate, useRouterState } from "@tanstack/react-router"
import { ArrowUpRightIcon, BellIcon, BotIcon, CheckIcon, CloudOffIcon, DatabaseIcon, DownloadIcon, KeyboardIcon, MonitorIcon, MoonIcon, PaletteIcon, PlugIcon, RefreshCwIcon, ServerIcon, SunIcon, UserIcon } from "lucide-react"
import { useTheme } from "next-themes"
import {
  ACCENTS,
  DEFAULT_CUSTOM_ACCENT_HEX,
  getAccentTokens,
  normalizeThemeMode,
  parseCustomAccentHex,
  toCustomAccentId,
  useAccent,
} from "@/lib/theme"
import { cn } from "@/lib/utils"
import { toast } from "@/lib/toast"
import { useAgents, useMe, useRetryDelivery, useCards, queryKeys } from "@/lib/queries"
import { TokenReveal } from "@/components/token-reveal"
import { useQueryClient } from "@tanstack/react-query"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { AgentAvatar, DeliveryBadge } from "@/components/card/meta"
import { relative } from "@/lib/format"
import { SCHEMA_VERSION } from "@/lib/types"
import { cleanupLocalPushSubscription, usePushNotifications } from "@/lib/pwa"
import { clearAllOfflineData, syncOfflineQueueNow, useOfflineState } from "@/lib/offline"
import { loadCardsSnapshot } from "@/lib/offline-queue"
import { OfflineQueueList } from "@/components/offline-banner"
import { Page, PageTitle } from "@/components/page"
import { WebhooksCard } from "@/components/settings/webhooks-card"
import { BackupSection } from "@/components/backup-section"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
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

export type SettingsSectionId =
  | "profile"
  | "appearance"
  | "notifications"
  | "agents"
  | "integrations"
  | "keyboard"
  | "data"

export const DEFAULT_SETTINGS_SECTION: SettingsSectionId = "profile"

export const SETTINGS_SECTIONS: readonly {
  id: SettingsSectionId
  label: string
}[] = [
  { id: "profile", label: "Profile" },
  { id: "appearance", label: "Appearance" },
  { id: "notifications", label: "Notifications" },
  { id: "agents", label: "Agents & keys" },
  { id: "integrations", label: "Integrations" },
  { id: "keyboard", label: "Keyboard" },
  { id: "data", label: "Data" },
]

const SETTINGS_SECTION_IDS = new Set<string>(SETTINGS_SECTIONS.map((s) => s.id))

export function isSettingsSection(value: unknown): value is SettingsSectionId {
  return typeof value === "string" && SETTINGS_SECTION_IDS.has(value)
}

export function normalizeSettingsSection(value: unknown): SettingsSectionId | undefined {
  if (typeof value !== "string") return undefined
  const normalized = value.trim().replace(/^#/, "").toLowerCase()
  return isSettingsSection(normalized) ? normalized : undefined
}

export function validateSettingsSearch(search: Record<string, unknown>): { section?: SettingsSectionId } {
  const section = normalizeSettingsSection(search.section)
  return section ? { section } : {}
}

export function resolveSettingsSection(
  sectionParam?: string | null,
  hash?: string | null,
): SettingsSectionId {
  return (
    normalizeSettingsSection(sectionParam) ??
    normalizeSettingsSection(hash) ??
    DEFAULT_SETTINGS_SECTION
  )
}

const SECTION_ICONS: Record<SettingsSectionId, typeof UserIcon> = {
  profile: UserIcon,
  appearance: PaletteIcon,
  notifications: BellIcon,
  agents: BotIcon,
  integrations: PlugIcon,
  keyboard: KeyboardIcon,
  data: DatabaseIcon,
}

export const Route = createFileRoute("/settings")({
  validateSearch: validateSettingsSearch,
  component: SettingsPage,
})

const SHORTCUTS: [string, string[]][] = [
  ["Next / previous card", ["j", "k"]],
  ["Expand or collapse card", ["e"]],
  ["Open full card", ["o"]],
  ["Pick option 1–9 (when expanded)", ["1", "…", "9"]],
  ["Snooze until tomorrow morning", ["s"]],
  ["Dismiss (asks why)", ["x"]],
  ["Ask agent to check status", ["r"]],
  ["Go to Home / Inbox / History", ["g", "h / i / y"]],
  ["Command palette", ["⌘", "K"]],
  ["Show shortcuts overlay", ["?"]],
]

const ENDPOINTS = [
  ["POST", "/api/cards", "Create or update-in-place by dedupe_key"],
  ["PATCH", "/api/cards/:id", "Partial update + change_note"],
  ["POST", "/api/cards/:id/withdraw", "Agent withdraws card (resolved elsewhere)"],
  ["GET", "/api/cards?status=open", "List cards (read-only across all agents)"],
  ["GET", "/api/decisions?since=...", "List decisions (optional source_agent filter)"],
  ["POST", "/api/cards/:id/decide", "Record answers, wake agent"],
  ["POST", "/api/cards/:id/snooze", "Defer card"],
  ["GET", "/api/webhooks", "Signed outbound webhooks (owner only)"],
  ["GET", "/api/schema", `Versioned component + card schema (v${SCHEMA_VERSION})`],
  ["GET", "/api/backup/export?format=json|sqlite", "Export backup (owner only)"],
  ["POST", "/api/backup/import", "Dry-run or restore backup (owner only)"],
  ["GET", "/health", "Liveness + SQLite WAL status"],
] as const


async function apiJson(path: string, init?: RequestInit) {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error ?? "Request failed")
  return body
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
      <CardHeader className="flex flex-row items-center justify-between gap-2 px-4">
        <CardTitle className="text-sm">Agents</CardTitle>
        <Button size="xs" variant="outline" asChild>
          <Link to="/agents">
            Open directory
            <ArrowUpRightIcon className="size-3.5" />
          </Link>
        </Button>
      </CardHeader>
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
                  <p className="font-mono text-xs text-muted-foreground">
                    {a.id} · {a.keyRevoked ? `${a.keyPrefix || "key"} (revoked)` : a.keyPrefix || "no key"}
                  </p>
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
                  qc.invalidateQueries({ queryKey: queryKeys.cards })
                  toast.success("Test card pushed", { description: r.wake === "sent" ? "Wake ping sent." : r.wake === "failed" ? "Wake ping failed; agent can still poll." : "No wake URL; agent polls for decisions." })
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
  const { data: cards = [], isPending } = useCards()
  const retryDelivery = useRetryDelivery()
  const decisions = cards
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
      await cleanupLocalPushSubscription({ deleteServer: false }).catch(() => undefined)
      await clearAllOfflineData().catch(() => undefined)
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
          Wipe deletes everything: profile, agents, keys, cards, attachments. You land back on onboarding.
        </p>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" disabled={wiping}>Wipe everything</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Wipe everything?</AlertDialogTitle>
              <AlertDialogDescription>
                Your profile, every agent and API key, all cards, decisions, chat and attachments are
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

function NotificationsSection() {
  const { data: me } = useMe()
  const meId = me?.id
  const isOwner = me?.role === "owner"
  const {
    state,
    deviceCount,
    busy,
    installGuidance,
    enable,
    disable,
    sendTest,
    installApp,
  } = usePushNotifications({
    enabled: Boolean(meId),
    isOwner,
    sessionKey: meId ?? null,
    refreshOnMount: true,
    toasts: true,
  })

  const deviceLabel =
    !isOwner || deviceCount === null ? null : deviceCount === 1 ? "1 device" : `${deviceCount} devices`

  const description = (() => {
    switch (state) {
      case "loading":
        return "Checking notification support..."
      case "owner-only":
        return "Notifications are available to the owner account only."
      case "insecure":
        return "Notifications require HTTPS."
      case "unsupported":
        return "This browser does not support web push notifications."
      case "ios-not-installed":
        return "On iOS, tap Share then Add to Home Screen first, then open Confucius from the home screen to enable notifications."
      case "denied":
        return "Notifications are blocked for this site. Allow them in your browser settings to enable."
      case "enabled":
        return "Enabled on this device for new cards, escalations, follow-ups, and agent chat."
      case "disabled":
        return "Get notified for new cards, escalations, follow-ups, and agent chat."
    }
  })()

  return (
    <>
      <Field orientation="responsive">
        <FieldContent>
          <div className="flex flex-wrap items-center gap-2">
            <FieldLabel>Notifications</FieldLabel>
            {deviceLabel && (
              <Badge variant="outline" className="text-[11px] font-normal">
                {deviceLabel}
              </Badge>
            )}
          </div>
          <FieldDescription>{description}</FieldDescription>
        </FieldContent>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {state === "disabled" && (
            <Button size="sm" onClick={() => void enable()} disabled={busy !== null}>
              {busy === "enable" ? "Enabling..." : "Enable"}
            </Button>
          )}
          {state === "enabled" && (
            <>
              <Button size="sm" variant="outline" onClick={() => void sendTest()} disabled={busy !== null}>
                {busy === "test" ? "Sending..." : "Send test"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => void disable()} disabled={busy !== null}>
                {busy === "disable" ? "Disabling..." : "Disable"}
              </Button>
            </>
          )}
        </div>
      </Field>
      {installGuidance.variant !== "insecure-hidden" && (
        <>
          <FieldSeparator />
          <Field orientation="responsive">
            <FieldContent>
              <FieldLabel>Install app</FieldLabel>
              <FieldDescription>{installGuidance.instruction}</FieldDescription>
            </FieldContent>
            {installGuidance.canPrompt && (
              <div className="flex shrink-0">
                <Button size="sm" variant="outline" onClick={() => void installApp()} disabled={busy !== null}>
                  <DownloadIcon className="size-3.5" />
                  {busy === "install" ? "Installing..." : "Install"}
                </Button>
              </div>
            )}
          </Field>
        </>
      )}
    </>
  )
}

const CUSTOM_SWATCH_GRADIENT =
  "conic-gradient(#ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #3b82f6, #8b5cf6, #ec4899, #ef4444)"

export function AppearanceCard() {
  const { theme, resolvedTheme, setTheme } = useTheme()
  const { accent, setAccent, mounted } = useAccent()
  const activeMode = mounted ? normalizeThemeMode(theme) : ""
  const previewMode = mounted && resolvedTheme === "dark" ? "dark" : "light"
  const swatchRefs = React.useRef<Array<HTMLButtonElement | null>>([])
  const colorInputRef = React.useRef<HTMLInputElement | null>(null)
  const storedCustomHex = parseCustomAccentHex(accent)
  const [customHex, setCustomHex] = React.useState<string>(storedCustomHex ?? DEFAULT_CUSTOM_ACCENT_HEX)
  React.useEffect(() => {
    if (storedCustomHex) setCustomHex(storedCustomHex)
  }, [storedCustomHex])

  const isCustomSelected = mounted && storedCustomHex !== null
  const customIndex = ACCENTS.length
  const totalSwatches = ACCENTS.length + 1
  const customAccentId = toCustomAccentId(customHex) ?? (`custom:${DEFAULT_CUSTOM_ACCENT_HEX}` as const)
  const customTokens = getAccentTokens(customAccentId, previewMode)

  const handleCustomHexChange = (hex: string) => {
    const nextId = toCustomAccentId(hex)
    if (!nextId) return
    setCustomHex(hex.toLowerCase())
    setAccent(nextId)
  }

  const onSwatchKeyDown = (index: number, e: React.KeyboardEvent<HTMLButtonElement>) => {
    let nextIndex: number | null = null
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIndex = (index + 1) % totalSwatches
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIndex = (index - 1 + totalSwatches) % totalSwatches
    } else if (e.key === "Home") {
      nextIndex = 0
    } else if (e.key === "End") {
      nextIndex = totalSwatches - 1
    }
    if (nextIndex === null) return
    e.preventDefault()
    if (nextIndex === customIndex) {
      setAccent(customAccentId)
      swatchRefs.current[customIndex]?.focus()
      return
    }
    const nextAccent = ACCENTS[nextIndex]
    if (!nextAccent) return
    setAccent(nextAccent.id)
    swatchRefs.current[nextIndex]?.focus()
  }

  return (
    <Card className="py-5 shadow-none">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">Appearance</CardTitle>
      </CardHeader>
      <CardContent className="px-4">
        <FieldGroup>
          <Field orientation="responsive">
            <FieldContent>
              <FieldLabel>Theme</FieldLabel>
              <FieldDescription>Follows your device when set to Auto.</FieldDescription>
            </FieldContent>
            <ToggleGroup
              type="single"
              value={activeMode}
              onValueChange={(v) => v && setTheme(normalizeThemeMode(v))}
              variant="outline"
              size="sm"
              aria-label="Theme mode"
              className="shrink-0"
            >
              <ToggleGroupItem value="light" className="flex-1 @md/field-group:flex-none">
                <SunIcon />
                Light
              </ToggleGroupItem>
              <ToggleGroupItem value="dark" className="flex-1 @md/field-group:flex-none">
                <MoonIcon />
                Dark
              </ToggleGroupItem>
              <ToggleGroupItem value="system" className="flex-1 @md/field-group:flex-none">
                <MonitorIcon />
                Auto
              </ToggleGroupItem>
            </ToggleGroup>
          </Field>

          <FieldSeparator />

          <Field orientation="vertical">
            <FieldContent>
              <FieldLabel>Accent</FieldLabel>
              <FieldDescription>Saved on this device.</FieldDescription>
            </FieldContent>
            <div role="radiogroup" aria-label="Accent color" className="flex flex-wrap gap-2">
              {ACCENTS.map((item, index) => {
                const selected = mounted && accent === item.id
                const isFocusable = mounted ? accent === item.id : index === 0
                const tokens = getAccentTokens(item.id, previewMode)
                return (
                  <button
                    key={item.id}
                    ref={(el) => {
                      swatchRefs.current[index] = el
                    }}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={isFocusable ? 0 : -1}
                    onClick={() => setAccent(item.id)}
                    onKeyDown={(e) => onSwatchKeyDown(index, e)}
                    className={cn(
                      "inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
                      selected
                        ? "border-primary bg-accent/60 text-foreground ring-2 ring-ring/30"
                        : "border-border bg-card text-muted-foreground hover:border-foreground/25 hover:text-foreground",
                    )}
                  >
                    <span
                      aria-hidden
                      className="flex size-4 shrink-0 items-center justify-center rounded-full ring-1 ring-black/10 dark:ring-white/15"
                      style={{ backgroundColor: tokens.primary, color: tokens.primaryForeground }}
                    >
                      {selected ? <CheckIcon className="size-2.5 stroke-[3]" /> : null}
                    </span>
                    <span>{item.label}</span>
                  </button>
                )
              })}
              <span className="relative inline-flex">
                <button
                  ref={(el) => {
                    swatchRefs.current[customIndex] = el
                  }}
                  type="button"
                  role="radio"
                  aria-checked={isCustomSelected}
                  tabIndex={isCustomSelected ? 0 : -1}
                  onClick={() => {
                    setAccent(customAccentId)
                    colorInputRef.current?.click()
                  }}
                  onKeyDown={(e) => onSwatchKeyDown(customIndex, e)}
                  className={cn(
                    "inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    isCustomSelected
                      ? "border-primary bg-accent/60 text-foreground ring-2 ring-ring/30"
                      : "border-border bg-card text-muted-foreground hover:border-foreground/25 hover:text-foreground",
                  )}
                >
                  <span
                    aria-hidden
                    className="flex size-4 shrink-0 items-center justify-center rounded-full p-[1.5px] ring-1 ring-black/10 dark:ring-white/15"
                    style={{ backgroundImage: CUSTOM_SWATCH_GRADIENT }}
                  >
                    {isCustomSelected ? (
                      <span
                        className="flex size-full items-center justify-center rounded-full"
                        style={{
                          backgroundColor: customTokens.primary,
                          color: customTokens.primaryForeground,
                        }}
                      >
                        <CheckIcon className="size-2.5 stroke-[3]" />
                      </span>
                    ) : null}
                  </span>
                  <span>Custom</span>
                </button>
                <input
                  ref={colorInputRef}
                  type="color"
                  value={customHex}
                  tabIndex={-1}
                  aria-label="Choose custom accent color"
                  onChange={(e) => handleCustomHexChange(e.target.value)}
                  className="sr-only"
                />
              </span>
            </div>
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

function OfflineSettingsCard() {
  const qc = useQueryClient()
  const { isOffline, pendingCount, conflictCount, syncing } = useOfflineState()
  const [savedCount, setSavedCount] = React.useState<number | null>(null)
  const [clearing, setClearing] = React.useState(false)

  React.useEffect(() => {
    const snap = loadCardsSnapshot()
    setSavedCount(snap ? snap.cards.length : 0)
  }, [pendingCount, conflictCount])

  const clearOffline = async () => {
    setClearing(true)
    try {
      await clearAllOfflineData()
      setSavedCount(0)
      toast("Offline cache and queue cleared")
    } finally {
      setClearing(false)
    }
  }

  return (
    <Card className="py-5 shadow-none">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center gap-2 text-sm">
          <CloudOffIcon className="size-4 text-muted-foreground" />
          Offline & sync
          <Badge variant="outline" className="ml-auto text-[11px] font-normal">
            {isOffline ? "Offline" : "Online"}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 px-4">
        <p className="text-xs text-muted-foreground">
          Cards are cached on this device so you can read and queue decisions offline. Logging out clears all saved cards, caches, and queued actions on this device.
        </p>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>Saved cards: {savedCount ?? 0}</span>
          <span>·</span>
          <span>Queued: {pendingCount}</span>
          {conflictCount > 0 && (
            <>
              <span>·</span>
              <span className="font-medium text-destructive">Conflicts: {conflictCount}</span>
            </>
          )}
        </div>

        <OfflineQueueList />

        <div className="flex flex-wrap gap-2">
          {!isOffline && pendingCount > 0 && (
            <Button size="sm" variant="outline" disabled={syncing} onClick={() => void syncOfflineQueueNow(qc)}>
              <RefreshCwIcon className={syncing ? "size-3.5 animate-spin" : "size-3.5"} />
              Sync queue now
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={clearing} onClick={() => void clearOffline()}>
            Clear offline data
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

export function SettingsWorkspace({
  activeSection,
  onSelectSection,
}: {
  activeSection: SettingsSectionId
  onSelectSection: (section: SettingsSectionId) => void
}) {
  const [staleDays, setStaleDays] = React.useState("7")
  const [host, setHost] = React.useState("")
  const tabRefs = React.useRef<Array<HTMLButtonElement | null>>([])

  React.useEffect(() => {
    setHost(window.location.host)
  }, [])

  const onTabKeyDown = (index: number, e: React.KeyboardEvent<HTMLButtonElement>) => {
    let nextIndex: number | null = null
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      nextIndex = (index + 1) % SETTINGS_SECTIONS.length
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      nextIndex = (index - 1 + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length
    } else if (e.key === "Home") {
      nextIndex = 0
    } else if (e.key === "End") {
      nextIndex = SETTINGS_SECTIONS.length - 1
    }
    if (nextIndex === null) return
    e.preventDefault()
    const nextSection = SETTINGS_SECTIONS[nextIndex]
    if (!nextSection) return
    onSelectSection(nextSection.id)
    tabRefs.current[nextIndex]?.focus()
  }

  return (
    <div
      data-slot="settings-workspace"
      className="flex min-w-0 flex-col gap-6 md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:items-start lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-8"
    >
      <nav aria-label="Settings sections" className="min-w-0 md:sticky md:top-20">
        <div
          role="tablist"
          aria-label="Settings sections"
          className="flex gap-1 overflow-x-auto border-b pb-2.5 md:flex-col md:overflow-visible md:border-b-0 md:pb-0"
        >
          {SETTINGS_SECTIONS.map((sec, index) => {
            const Icon = SECTION_ICONS[sec.id]
            const active = activeSection === sec.id
            return (
              <button
                key={sec.id}
                ref={(el) => {
                  tabRefs.current[index] = el
                }}
                id={`settings-tab-${sec.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`settings-panel-${sec.id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => onSelectSection(sec.id)}
                onKeyDown={(e) => onTabKeyDown(index, e)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:w-full md:justify-start",
                  active
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span>{sec.label}</span>
              </button>
            )
          })}
        </div>
      </nav>

      {/* Keep section panels mounted while hidden so in-progress form edits and token reveals survive switching tabs. */}
      <div className="min-w-0">
        <section
          id="settings-panel-profile"
          role="tabpanel"
          aria-labelledby="settings-tab-profile"
          hidden={activeSection !== "profile"}
          className="space-y-6"
        >
          <ProfileCard />
        </section>

        <section
          id="settings-panel-appearance"
          role="tabpanel"
          aria-labelledby="settings-tab-appearance"
          hidden={activeSection !== "appearance"}
          className="space-y-6"
        >
          <AppearanceCard />
        </section>

        <section
          id="settings-panel-notifications"
          role="tabpanel"
          aria-labelledby="settings-tab-notifications"
          hidden={activeSection !== "notifications"}
          className="space-y-6"
        >
          <Card className="py-5 shadow-none">
            <CardHeader className="px-4">
              <CardTitle className="flex items-center gap-2 text-sm">
                <BellIcon className="size-4 text-muted-foreground" />
                Inbox & notifications
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4">
              <FieldGroup>
                <NotificationsSection />
                <FieldSeparator />
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel>Staleness threshold</FieldLabel>
                    <FieldDescription>Flag older cards as Stale.</FieldDescription>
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

          <OfflineSettingsCard />
        </section>

        <section
          id="settings-panel-agents"
          role="tabpanel"
          aria-labelledby="settings-tab-agents"
          hidden={activeSection !== "agents"}
          className="space-y-6"
        >
          <AgentsCard />
          <DeliveryCard />
        </section>

        <section
          id="settings-panel-integrations"
          role="tabpanel"
          aria-labelledby="settings-tab-integrations"
          hidden={activeSection !== "integrations"}
          className="space-y-6"
        >
          <WebhooksCard />

          <Card className="py-5 shadow-none">
            <CardHeader className="px-4">
              <CardTitle className="flex items-center gap-2 text-sm">
                <ServerIcon className="size-4 text-muted-foreground" />
                Instance & wake receiver
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4">
              <dl className="grid grid-cols-1 gap-y-2.5 text-sm sm:grid-cols-[minmax(8rem,auto)_minmax(0,1fr)] sm:gap-x-4">
                <div className="min-w-0 space-y-0.5 sm:contents">
                  <dt className="text-xs text-muted-foreground sm:text-sm">Host</dt>
                  <dd className="min-w-0 font-mono text-xs break-all">{host || "-"}</dd>
                </div>
                <div className="min-w-0 space-y-0.5 sm:contents">
                  <dt className="text-xs text-muted-foreground sm:text-sm">Storage</dt>
                  <dd className="inline-flex min-w-0 flex-wrap items-center gap-1.5 text-xs break-all">
                    <DatabaseIcon className="size-3.5 text-muted-foreground" />
                    SQLite (WAL) · <span className="font-mono">/data/confucius.db</span>
                  </dd>
                </div>
                <div className="min-w-0 space-y-0.5 sm:contents">
                  <dt className="text-xs text-muted-foreground sm:text-sm">Wake receiver</dt>
                  <dd className="min-w-0 text-xs">Per agent, set in Agents & keys</dd>
                </div>
                <div className="min-w-0 space-y-0.5 sm:contents">
                  <dt className="text-xs text-muted-foreground sm:text-sm">Schema version</dt>
                  <dd>
                    <Badge variant="outline" className="font-mono text-[11px]">
                      v{SCHEMA_VERSION} (accepts N / N-1)
                    </Badge>
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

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
        </section>

        <section
          id="settings-panel-keyboard"
          role="tabpanel"
          aria-labelledby="settings-tab-keyboard"
          hidden={activeSection !== "keyboard"}
          className="space-y-6"
        >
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
        </section>

        <section
          id="settings-panel-data"
          role="tabpanel"
          aria-labelledby="settings-tab-data"
          hidden={activeSection !== "data"}
          className="space-y-6"
        >
          <BackupSection />
          <div className="border-t pt-6">
            <DangerZoneCard />
          </div>
        </section>
      </div>
    </div>
  )
}

function SettingsPage() {
  const { section: searchSection } = Route.useSearch()
  const hash = useRouterState({ select: (s) => s.location.hash })
  const navigate = useNavigate()
  const activeSection = resolveSettingsSection(searchSection, hash)

  const handleSelectSection = React.useCallback(
    (next: SettingsSectionId) => {
      void navigate({
        to: "/settings",
        search: next === DEFAULT_SETTINGS_SECTION ? {} : { section: next },
        hash: "",
        replace: true,
      })
    },
    [navigate],
  )

  return (
    <Page crumbs={[{ label: "Settings" }]}>
      <PageTitle title="Settings" />
      <SettingsWorkspace activeSection={activeSection} onSelectSection={handleSelectSection} />
    </Page>
  )
}
