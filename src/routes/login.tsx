import { createFileRoute, useNavigate } from "@tanstack/react-router"
import * as React from "react"
import { BellIcon, CameraIcon, CheckCircle2Icon, CheckIcon, ChevronDownIcon, CopyIcon, DownloadIcon, KeyRoundIcon, Loader2Icon, PlusIcon, SmartphoneIcon, Trash2Icon } from "lucide-react"
import { useLogin } from "@/lib/queries"
import { copyText } from "@/lib/copy"
import { toast } from "@/lib/toast"
import { dismissPushPrompt, getWizardPushPresentation, IOS_INSTALL_INSTRUCTION, usePushNotifications } from "@/lib/pwa"
import { LogoMark } from "@/components/logo"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export const Route = createFileRoute("/login")({ component: LoginPage })

interface AgentDraft { name: string; wakeUrl: string; wakeToken: string; pfpDataUrl?: string; pfpName?: string }
interface SetupResult {
  ownerToken: string
  agents: { id: string; name: string; token: string }[]
  enrollmentToken: string | null
  enrollmentTokenExpiresAt: string | null
}

function buildEnrollPrompt(origin: string, enrollmentToken: string): string {
  return [
    `Enroll yourself in my Confucius instance at ${origin}.`,
    ``,
    `1. Redeem this single-use enrollment token (valid 24 hours; not an API key):`,
    `POST ${origin}/api/agents/enroll`,
    `Content-Type: application/json`,
    ``,
    JSON.stringify(
      {
        name: "<your agent name>",
        description: "<what you handle>",
        wakeUrl: "<optional https wake endpoint, or omit to poll>",
        enrollmentToken,
      },
      null,
      2,
    ),
    ``,
    `2. Save the response fields right away (shown once):`,
    `- token (cfx_...): your agent API key. Store it securely and send Authorization: Bearer <token> on API calls. You can read all cards and decisions read-only; writes stay restricted to your own cards.`,
    `- wakeSecret (cfw_...): returned only when you include wakeUrl without your own wakeToken. Put it in your wake receiver to verify incoming pings (Authorization: Bearer and X-Confucius-Secret). Do not send wakeSecret to the API (it returns 401). Omit wakeUrl to poll GET /api/decisions instead.`,
    ``,
    `3. Fetch the manual at GET ${origin}/api/guide for the card model, calendar rules, and decision polling/ack flow.`,
    ``,
    `4. Card best practices (full Do/Don't and field limits in GET ${origin}/api/guide):`,
    `- One card = one decision or topic; update in place via dedupe_key/PATCH and rewrite summary (1-2 sentences, current state only) instead of appending history.`,
    `- Keep the card face to decision/status plus stats or badges; prefer structured components (stat_row, badge_row, key_points, comparison, steps, results) over prose.`,
    `- Keep callouts to one line (one fact), text blocks short (<=280 chars), and accordion sections brief (bullets + link_list out to full logs/docs); check advisory warnings[] on POST/PATCH responses.`,
  ].join("\n")
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = reject
    r.readAsDataURL(file)
  })
}

function initials(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("")
}

function PfpPicker({ name, value, onChange }: { name: string; value?: string; onChange: (v?: string) => void }) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [error, setError] = React.useState<string>()
  const pick = async (f?: File) => {
    if (!f) return
    if (f.size > 2 * 1024 * 1024) { setError("That picture is over 2 MB."); return }
    setError(undefined)
    onChange(await readFile(f))
  }
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <button type="button" onClick={() => inputRef.current?.click()}
        aria-label={value ? "Change profile picture" : "Add profile picture"}
        className="group relative size-24 shrink-0 overflow-hidden rounded-3xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
        {value
          ? <img src={value} alt="" className="size-full object-cover" />
          : <span className="flex size-full items-center justify-center bg-primary/10 text-3xl font-semibold text-primary" aria-hidden>
              {initials(name) || <CameraIcon className="size-8" />}
            </span>}
        <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden>
          <CameraIcon className="size-6" />
        </span>
      </button>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" tabIndex={-1} aria-hidden
        onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = "" }} />
      <div className="flex items-center gap-1">
        <Button type="button" variant="ghost" size="sm" onClick={() => inputRef.current?.click()}>
          {value ? "Change picture" : "Add picture"}
        </Button>
        {value && <Button type="button" variant="ghost" size="sm" onClick={() => onChange(undefined)}>Remove</Button>}
      </div>
      {error
        ? <p className="text-xs text-destructive">{error}</p>
        : <p className="text-xs text-muted-foreground">Optional. Initials are used without one.</p>}
    </div>
  )
}

function TokenRow({ label, token }: { label: string; token: string }) {
  const [copied, setCopied] = React.useState(false)
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex gap-2">
        <Input readOnly value={token} className="min-w-0 font-mono text-xs" onFocus={(e) => e.target.select()} />
        <Button type="button" variant="outline" size="icon" className="shrink-0" aria-label={`Copy ${label}`}
          onClick={async () => {
            if (await copyText(token)) setCopied(true)
            else { setCopied(false); toast.error("Copy failed, select the token and copy manually") }
          }}>
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </div>
    </div>
  )
}

function EnrollPromptBlock({ prompt, defaultOpen }: { prompt: string; defaultOpen: boolean }) {
  const [open, setOpen] = React.useState(defaultOpen)
  const [copied, setCopied] = React.useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label>Prompt for your agent</Label>
        <div className="flex items-center gap-1.5">
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="sm">
              <ChevronDownIcon className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
              {open ? "Hide" : "Preview"}
            </Button>
          </CollapsibleTrigger>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={async () => {
              if (await copyText(prompt)) setCopied(true)
              else { setCopied(false); setOpen(true); toast.error("Copy failed, select the prompt and copy manually") }
            }}
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
            {copied ? "Copied" : "Copy prompt"}
          </Button>
        </div>
      </div>
      <CollapsibleContent>
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed select-all">
          {prompt}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  )
}

const SETUP_STEPS = ["Your profile", "Your agents", "Your tokens", "Notifications"] as const

function WizardNotificationsStep({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const push = usePushNotifications({
    enabled: true,
    isOwner: true,
    sessionKey: "owner",
    refreshOnMount: true,
    toasts: false,
  })
  const presentation = getWizardPushPresentation(push.state, push.installGuidance)

  const skipAndFinish = () => {
    dismissPushPrompt()
    onDone()
  }

  const icon =
    presentation.mode === "loading" ? (
      <Loader2Icon className="size-4 animate-spin text-muted-foreground" />
    ) : presentation.mode === "enabled" ? (
      <CheckCircle2Icon className="size-4 text-success" />
    ) : presentation.mode === "ios-install" ? (
      <SmartphoneIcon className="size-4 text-primary" />
    ) : (
      <BellIcon className="size-4 text-primary" />
    )

  const copy = (() => {
    switch (presentation.mode) {
      case "loading":
        return {
          title: "Push notifications",
          body: "Checking notification support on this device...",
        }
      case "ready":
        return {
          title: "Get notified on this device",
          body: "Receive alerts for new cards, escalations, follow-ups, and agent chat.",
        }
      case "ios-install":
        return {
          title: "Add to Home Screen for notifications",
          body: `${IOS_INSTALL_INSTRUCTION} Reopen Confucius from your Home Screen and enable notifications in Settings.`,
        }
      case "insecure":
        return {
          title: "Notifications require HTTPS",
          body: "Open Confucius over HTTPS to enable push notifications in Settings later.",
        }
      case "unsupported":
        return {
          title: "Notifications unavailable here",
          body: "This browser does not support web push notifications. You can enable them on another device in Settings.",
        }
      case "denied":
        return {
          title: "Notifications are blocked",
          body: "Allow notifications in your browser settings and enable them in Settings later.",
        }
      case "enabled":
        return {
          title: "Notifications enabled",
          body: "This device will receive alerts for new cards, escalations, follow-ups, and agent chat.",
        }
    }
  })()

  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
            {icon}
          </span>
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-medium">{copy.title}</h2>
            <p className="text-xs leading-relaxed text-muted-foreground">{copy.body}</p>
          </div>
        </div>

        {push.feedback && (
          <p
            className={
              push.feedback.tone === "error"
                ? "text-xs text-destructive"
                : push.feedback.tone === "success"
                  ? "text-xs text-success"
                  : "text-xs text-muted-foreground"
            }
          >
            {push.feedback.message}
          </p>
        )}

        {presentation.canEnable && (
          <Button
            type="button"
            className="w-full"
            disabled={push.busy !== null}
            onClick={() => void push.enable()}
          >
            {push.busy === "enable" ? <Loader2Icon className="animate-spin" /> : <BellIcon />}
            {push.busy === "enable" ? "Enabling..." : "Enable notifications"}
          </Button>
        )}

        {presentation.installRow !== "hidden" && (
          <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-medium">Install app</p>
              <p className="text-xs leading-relaxed text-muted-foreground">{push.installGuidance.instruction}</p>
            </div>
            {presentation.installRow === "prompt" && (
              <Button
                type="button"
                variant="outline"
                className="shrink-0"
                disabled={push.busy !== null}
                onClick={() => void push.installApp()}
              >
                <DownloadIcon className="size-4" />
                {push.busy === "install" ? "Installing..." : "Install"}
              </Button>
            )}
          </div>
        )}
      </section>

      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={onBack} disabled={push.busy !== null}>
          Back
        </Button>
        {presentation.mode === "ready" ? (
          <Button type="button" variant="outline" className="flex-1" disabled={push.busy !== null} onClick={skipAndFinish}>
            Not now
          </Button>
        ) : presentation.mode === "ios-install" ? (
          <Button type="button" className="flex-1" disabled={push.busy !== null} onClick={skipAndFinish}>
            Skip and open Confucius
          </Button>
        ) : presentation.mode === "loading" ? (
          <Button type="button" variant="outline" className="flex-1" onClick={onDone}>
            Skip for now
          </Button>
        ) : (
          <Button type="button" className="flex-1" onClick={onDone}>
            Open Confucius
          </Button>
        )}
      </div>
    </div>
  )
}

function SetupWizard() {
  const navigate = useNavigate()
  const [step, setStep] = React.useState(0)
  const [firstName, setFirstName] = React.useState("")
  const [lastName, setLastName] = React.useState("")
  const [pfp, setPfp] = React.useState<string>()
  const [agents, setAgents] = React.useState<AgentDraft[]>([])
  const [result, setResult] = React.useState<SetupResult>()
  const [error, setError] = React.useState<string>()
  const [busy, setBusy] = React.useState(false)

  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const enrollPrompt = React.useMemo(
    () => (result?.enrollmentToken ? buildEnrollPrompt(origin, result.enrollmentToken) : ""),
    [origin, result],
  )
  const hasNamedAgents = agents.some((a) => a.name.trim())

  const finish = async () => {
    setBusy(true); setError(undefined)
    try {
      const res = await fetch("/api/setup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firstName, lastName, pfpDataUrl: pfp,
          agents: agents.filter((a) => a.name.trim()).map((a) => ({ name: a.name, wakeUrl: a.wakeUrl || undefined, wakeToken: a.wakeToken || undefined, pfpDataUrl: a.pfpDataUrl })) }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Setup failed")
      setResult(body as SetupResult); setStep(2)
    } catch (e) { setError(e instanceof Error ? e.message : "Setup failed") } finally { setBusy(false) }
  }

  return (
    <div className="w-full max-w-lg space-y-6">
      <div className="space-y-3">
        <LogoMark className="size-10" />
        <h1 className="text-2xl font-semibold tracking-tight">Welcome to Confucius</h1>
        <p className="text-sm text-muted-foreground">No accounts exist yet. Set up your profile and agents; this takes a minute.</p>
        <ol className="flex flex-wrap gap-x-2 gap-y-1 text-xs" aria-label="Setup progress">
          {SETUP_STEPS.map((label, i) => (
            <li key={label} className={i === step ? "font-semibold text-foreground" : "text-muted-foreground"}>
              {i + 1}. {label}{i < SETUP_STEPS.length - 1 ? " ·" : ""}
            </li>
          ))}
        </ol>
      </div>

      {step === 0 && (
        <div className="space-y-4">
          <PfpPicker name={`${firstName} ${lastName}`} value={pfp} onChange={setPfp} />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2"><Label htmlFor="first">First name</Label>
              <Input id="first" autoFocus value={firstName} onChange={(e) => setFirstName(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="last">Last name</Label>
              <Input id="last" value={lastName} onChange={(e) => setLastName(e.target.value)} /></div>
          </div>
          <Button className="w-full" disabled={!firstName.trim()} onClick={() => setStep(1)}>Continue</Button>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div className="space-y-1 rounded-xl border bg-muted/30 p-3.5">
            <p className="text-sm font-medium">Two ways to add agents</p>
            <p className="text-xs text-muted-foreground">
              Skip this step to get a single-use enrollment token and copy-paste prompt on the next screen so an agent can enroll itself. Or add agents manually below.
            </p>
          </div>
          {agents.map((a, i) => (
            <fieldset key={i} className="space-y-3 rounded-xl border p-4">
              <div className="flex items-center justify-between">
                <legend className="text-sm font-medium">Agent {i + 1}</legend>
                <Button type="button" variant="ghost" size="icon" aria-label="Remove agent" onClick={() => setAgents(agents.filter((_, j) => j !== i))}><Trash2Icon /></Button>
              </div>
              <PfpPicker name={a.name} value={a.pfpDataUrl} onChange={(v) => setAgents(agents.map((x, j) => j === i ? { ...x, pfpDataUrl: v } : x))} />
              <div className="space-y-2"><Label htmlFor={`agent-name-${i}`}>Name</Label>
                <Input id={`agent-name-${i}`} value={a.name} onChange={(e) => setAgents(agents.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></div>
              <div className="space-y-2"><Label htmlFor={`agent-wake-url-${i}`}>Wake URL (optional)</Label>
                <Input id={`agent-wake-url-${i}`} placeholder="https://…/wake" value={a.wakeUrl} onChange={(e) => setAgents(agents.map((x, j) => j === i ? { ...x, wakeUrl: e.target.value } : x))} /></div>
              <div className="space-y-2"><Label htmlFor={`agent-wake-token-${i}`}>Wake secret (optional)</Label>
                <Input id={`agent-wake-token-${i}`} type="password" autoComplete="off" value={a.wakeToken} onChange={(e) => setAgents(agents.map((x, j) => j === i ? { ...x, wakeToken: e.target.value } : x))} /></div>
              <p className="text-xs text-muted-foreground">Wake URL and secret are optional. Agents without one can poll for decisions.</p>
            </fieldset>
          ))}
          <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setAgents([...agents, { name: "", wakeUrl: "", wakeToken: "" }])}>
            <PlusIcon /> {agents.length === 0 ? "Add an agent manually" : "Add another agent"}
          </Button>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStep(0)}>Back</Button>
            <Button className="flex-1" disabled={busy} onClick={finish}>
              {busy ? <Loader2Icon className="animate-spin" /> : null}
              {hasNamedAgents ? "Finish setup" : "Skip and finish setup"}
            </Button>
          </div>
        </div>
      )}

      {step === 2 && result && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Save these tokens now. They are stored hashed and will not be shown again. You are already signed in on this browser.</p>
          <TokenRow label="Your API token" token={result.ownerToken} />
          {result.agents.map((a) => <TokenRow key={a.id} label={`${a.name} agent key`} token={a.token} />)}
          {result.enrollmentToken && (
            <section className="space-y-3 rounded-xl border p-4">
              <div className="space-y-1">
                <h2 className="text-sm font-medium">Have an agent self-enroll</h2>
                <p className="text-xs text-muted-foreground">
                  Single-use token, expires in 24 hours. Hand it to an agent or paste the prompt below. You can create more tokens later in Settings.
                </p>
              </div>
              <TokenRow label="Enrollment token" token={result.enrollmentToken} />
              <EnrollPromptBlock prompt={enrollPrompt} defaultOpen />
            </section>
          )}
          <Button className="w-full" onClick={() => setStep(3)}>Continue</Button>
        </div>
      )}

      {step === 3 && result && (
        <WizardNotificationsStep onBack={() => setStep(2)} onDone={() => navigate({ to: "/" })} />
      )}
    </div>
  )
}

function LoginPage() {
  const navigate = useNavigate()
  const login = useLogin()
  const [key, setKey] = React.useState("")
  const [setupComplete, setSetupComplete] = React.useState<boolean | null>(null)

  React.useEffect(() => {
    fetch("/api/setup-status").then((r) => r.json()).then((b) => setSetupComplete(!!b.setupComplete)).catch(() => setSetupComplete(true))
  }, [])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    login.mutate(key, { onSuccess: () => navigate({ to: "/" }) })
  }

  if (setupComplete === null) return <main className="flex min-h-svh items-center justify-center px-4"><Loader2Icon className="animate-spin text-muted-foreground" /></main>
  if (!setupComplete) return <main className="flex min-h-svh items-center justify-center px-4 py-10"><SetupWizard /></main>

  return (
    <main className="flex min-h-svh items-center justify-center px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-6">
        <div className="space-y-3">
          <LogoMark className="size-10" />
          <h1 className="text-2xl font-semibold tracking-tight">Confucius</h1>
          <p className="text-sm text-muted-foreground">Paste your API key to continue.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="api-key">API key</Label>
          <Input id="api-key" type="password" autoFocus autoComplete="off" placeholder="cfx_…" value={key}
            disabled={login.isPending} onChange={(e) => setKey(e.target.value)} />
          {login.isError && <p className="text-sm text-destructive">That key did not work.</p>}
        </div>
        <Button type="submit" className="w-full" disabled={!key.trim() || login.isPending}>
          {login.isPending ? <Loader2Icon className="animate-spin" /> : <KeyRoundIcon />}
          {login.isPending ? "Checking…" : "Log in"}
        </Button>
      </form>
    </main>
  )
}
