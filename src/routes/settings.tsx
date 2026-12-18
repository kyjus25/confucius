import * as React from "react"
import { createFileRoute } from "@tanstack/react-router"
import { BellIcon, DatabaseIcon, KeyboardIcon, MonitorIcon, MoonIcon, RotateCcwIcon, ServerIcon, SunIcon } from "lucide-react"
import { useTheme } from "next-themes"
import { toast } from "sonner"
import { useStore } from "@/lib/store"
import { SCHEMA_VERSION } from "@/lib/types"
import { Page, PageTitle } from "@/components/page"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field"

export const Route = createFileRoute("/settings")({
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
  ["GET", "/api/cards?status=open", "List cards (agent view: own cards)"],
  ["GET", "/api/decisions?since=...", "Poll for decisions on own cards"],
  ["POST", "/api/cards/:id/decide", "Human only (UI) — record decision + wake ping"],
  ["POST", "/api/cards/:id/snooze", "Human only (UI) — defer card"],
  ["GET", "/api/schema", `Versioned component + card schema (v${SCHEMA_VERSION})`],
  ["GET", "/health", "Liveness + SQLite WAL status"],
] as const

function SettingsPage() {
  const { theme, setTheme } = useTheme()
  const { reset } = useStore()
  const [staleDays, setStaleDays] = React.useState("7")
  const [pushNow, setPushNow] = React.useState(true)
  const [offlineDigest, setOfflineDigest] = React.useState(true)

  return (
    <Page crumbs={[{ label: "Settings" }]}>
      <PageTitle title="Settings" description="Self-hosted on the Pi, tailnet-only. Single user (Justin)." />

      <div className="max-w-3xl space-y-6">
        {/* Appearance */}
        <Card className="py-5 shadow-none">
          <CardHeader className="px-5">
            <CardTitle className="text-sm">Appearance</CardTitle>
            <CardDescription className="text-xs">Light, dark, or match your system.</CardDescription>
          </CardHeader>
          <CardContent className="px-5">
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
          <CardHeader className="px-5">
            <CardTitle className="flex items-center gap-2 text-sm">
              <BellIcon className="size-4 text-muted-foreground" />
              Inbox & notifications
            </CardTitle>
            <CardDescription className="text-xs">
              Confucius is a place you visit, not a firehose. Only urgent cards push to your phone.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-5">
            <FieldGroup>
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="push-now">Web push for urgency: now</FieldLabel>
                  <FieldDescription>Send a PWA push notification when a card arrives or escalates to Now.</FieldDescription>
                </FieldContent>
                <Switch
                  id="push-now"
                  checked={pushNow}
                  onCheckedChange={(v) => {
                    setPushNow(v)
                    toast(v ? "Push enabled for Now cards" : "Push disabled")
                  }}
                />
              </Field>
              <FieldSeparator />
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="offline-digest">Offline pile-up ping</FieldLabel>
                  <FieldDescription>If unread cards pile up while you're away, send one simple "check Confucius" ping.</FieldDescription>
                </FieldContent>
                <Switch id="offline-digest" checked={offlineDigest} onCheckedChange={setOfflineDigest} />
              </Field>
              <FieldSeparator />
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel>Staleness threshold</FieldLabel>
                  <FieldDescription>Cards and dashboard metrics older than this get flagged Stale for review.</FieldDescription>
                </FieldContent>
                <Select value={staleDays} onValueChange={setStaleDays}>
                  <SelectTrigger size="sm" className="w-32">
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
          <CardHeader className="px-5">
            <CardTitle className="flex items-center gap-2 text-sm">
              <KeyboardIcon className="size-4 text-muted-foreground" />
              Keyboard navigation
            </CardTitle>
            <CardDescription className="text-xs">
              Work through the inbox without touching the mouse. Press <Kbd>?</Kbd> anywhere to pull this up.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-5">
            <ul className="grid gap-x-8 divide-y text-xs sm:grid-cols-2">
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
          <CardHeader className="px-5">
            <CardTitle className="flex items-center gap-2 text-sm">
              <ServerIcon className="size-4 text-muted-foreground" />
              Instance & wake receiver
            </CardTitle>
            <CardDescription className="text-xs">Boring stack on the Raspberry Pi, reachable on the tailnet only.</CardDescription>
          </CardHeader>
          <CardContent className="px-5">
            <dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-2.5 text-sm">
              <dt className="text-muted-foreground">Host</dt>
              <dd className="font-mono text-xs">confucius.justinwhite.dev (tailnet)</dd>
              <dt className="text-muted-foreground">Storage</dt>
              <dd className="inline-flex items-center gap-1.5 text-xs">
                <DatabaseIcon className="size-3.5 text-muted-foreground" />
                SQLite (WAL) · <span className="font-mono">/data/confucius.db</span>
              </dd>
              <dt className="text-muted-foreground">Wake receiver</dt>
              <dd className="font-mono text-xs">http://no-carrier-receiver.tailnet:4100/wake</dd>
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
          <CardHeader className="px-5">
            <CardTitle className="text-sm">HTTP API contract</CardTitle>
            <CardDescription className="text-xs">The real backend endpoints this mock UI is designed to swap onto.</CardDescription>
          </CardHeader>
          <CardContent className="px-5">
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

        {/* Reset mock state */}
        <div className="flex items-center justify-between rounded-xl border border-dashed p-4">
          <div className="space-y-0.5">
            <p className="text-sm font-medium">Mock UI state</p>
            <p className="text-xs text-muted-foreground">Reset all cards, chat messages, and decisions back to the initial seed.</p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              reset()
              toast.success("Mock data reset")
            }}
          >
            <RotateCcwIcon />
            Reset mock data
          </Button>
        </div>
      </div>
    </Page>
  )
}
