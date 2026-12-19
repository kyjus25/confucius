import { createFileRoute, useNavigate } from "@tanstack/react-router"
import * as React from "react"
import { CheckIcon, CopyIcon, KeyRoundIcon, Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react"
import { useLogin } from "@/lib/queries"
import { LogoMark } from "@/components/logo"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export const Route = createFileRoute("/login")({ component: LoginPage })

interface AgentDraft { name: string; wakeUrl: string; wakeToken: string; pfpDataUrl?: string; pfpName?: string }
interface SetupResult { ownerToken: string; agents: { id: string; name: string; token: string }[]; demo: boolean }

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = reject
    r.readAsDataURL(file)
  })
}

function PfpPicker({ label, value, onChange }: { label: string; value?: string; onChange: (v?: string) => void }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="flex items-center gap-3">
        {value ? <img src={value} alt="" className="size-10 rounded-full object-cover" /> : <div className="size-10 rounded-full bg-muted" aria-hidden />}
        <Input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="max-w-56"
          onChange={async (e) => { const f = e.target.files?.[0]; if (f) onChange(await readFile(f)) }} />
        {value && <Button type="button" variant="ghost" size="sm" onClick={() => onChange(undefined)}>Remove</Button>}
      </div>
      <p className="text-xs text-muted-foreground">Optional. PNG, JPEG, WebP or GIF, under 2 MB. Initials are used without one.</p>
    </div>
  )
}

function TokenRow({ label, token }: { label: string; token: string }) {
  const [copied, setCopied] = React.useState(false)
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex gap-2">
        <Input readOnly value={token} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
        <Button type="button" variant="outline" size="icon" aria-label={`Copy ${label}`}
          onClick={async () => { await navigator.clipboard.writeText(token).catch(() => {}); setCopied(true) }}>
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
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
  const [loadSample, setLoadSample] = React.useState(false)
  const [agents, setAgents] = React.useState<AgentDraft[]>([{ name: "Sage", wakeUrl: "", wakeToken: "" }])
  const [result, setResult] = React.useState<SetupResult>()
  const [error, setError] = React.useState<string>()
  const [busy, setBusy] = React.useState(false)

  const finish = async () => {
    setBusy(true); setError(undefined)
    try {
      const res = await fetch("/api/setup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firstName, lastName, pfpDataUrl: pfp, loadSample,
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
        <ol className="flex gap-2 text-xs" aria-label="Setup progress">
          {["Your profile", "Your agents", "Your API token"].map((label, i) => (
            <li key={label} className={i === step ? "font-semibold text-foreground" : "text-muted-foreground"}>
              {i + 1}. {label}{i < 2 ? " ·" : ""}
            </li>
          ))}
        </ol>
      </div>

      {step === 0 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2"><Label htmlFor="first">First name</Label>
              <Input id="first" autoFocus value={firstName} onChange={(e) => setFirstName(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="last">Last name</Label>
              <Input id="last" value={lastName} onChange={(e) => setLastName(e.target.value)} /></div>
          </div>
          <PfpPicker label="Profile picture" value={pfp} onChange={setPfp} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={loadSample} onChange={(e) => setLoadSample(e.target.checked)} />
            <span>Load sample tickets<span className="block text-xs text-muted-foreground">Demo data to explore with. Also enables the cfx_demo key. Leave off for a real install.</span></span>
          </label>
          <Button className="w-full" disabled={!firstName.trim()} onClick={() => setStep(1)}>Continue</Button>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Agents push tickets and get woken when you answer. Wake URL and token are optional; agents can also poll for decisions. You can add or edit agents later in Settings.</p>
          {agents.map((a, i) => (
            <fieldset key={i} className="space-y-3 rounded-xl border p-4">
              <div className="flex items-center justify-between">
                <legend className="text-sm font-medium">Agent {i + 1}</legend>
                {agents.length > 1 && <Button type="button" variant="ghost" size="icon" aria-label="Remove agent" onClick={() => setAgents(agents.filter((_, j) => j !== i))}><Trash2Icon /></Button>}
              </div>
              <div className="space-y-2"><Label>Name</Label>
                <Input value={a.name} onChange={(e) => setAgents(agents.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></div>
              <PfpPicker label="Profile picture" value={a.pfpDataUrl} onChange={(v) => setAgents(agents.map((x, j) => j === i ? { ...x, pfpDataUrl: v } : x))} />
              <div className="space-y-2"><Label>Wake URL</Label>
                <Input placeholder="https://…/wake" value={a.wakeUrl} onChange={(e) => setAgents(agents.map((x, j) => j === i ? { ...x, wakeUrl: e.target.value } : x))} /></div>
              <div className="space-y-2"><Label>Wake token</Label>
                <Input type="password" autoComplete="off" value={a.wakeToken} onChange={(e) => setAgents(agents.map((x, j) => j === i ? { ...x, wakeToken: e.target.value } : x))} /></div>
            </fieldset>
          ))}
          <Button type="button" variant="outline" onClick={() => setAgents([...agents, { name: "", wakeUrl: "", wakeToken: "" }])}><PlusIcon /> Add agent</Button>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStep(0)}>Back</Button>
            <Button className="flex-1" disabled={busy} onClick={finish}>{busy ? <Loader2Icon className="animate-spin" /> : null} Finish setup</Button>
          </div>
        </div>
      )}

      {step === 2 && result && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Save these tokens now. They are stored hashed and will not be shown again. You are already signed in on this browser.</p>
          <TokenRow label="Your API token" token={result.ownerToken} />
          {result.agents.map((a) => <TokenRow key={a.id} label={`${a.name} agent key`} token={a.token} />)}
          {result.demo && <p className="text-xs text-muted-foreground">Sample data loaded. The demo key cfx_demo also works.</p>}
          <Button className="w-full" onClick={() => navigate({ to: "/" })}>Open Confucius</Button>
        </div>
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
