import { createFileRoute, useNavigate } from "@tanstack/react-router"
import * as React from "react"
import { CameraIcon, CheckIcon, CopyIcon, KeyRoundIcon, Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react"
import { useLogin } from "@/lib/queries"
import { copyText } from "@/lib/copy"
import { toast } from "@/lib/toast"
import { LogoMark } from "@/components/logo"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export const Route = createFileRoute("/login")({ component: LoginPage })

interface AgentDraft { name: string; wakeUrl: string; wakeToken: string; pfpDataUrl?: string; pfpName?: string }
interface SetupResult { ownerToken: string; agents: { id: string; name: string; token: string }[] }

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
        <Input readOnly value={token} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
        <Button type="button" variant="outline" size="icon" aria-label={`Copy ${label}`}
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

function SetupWizard() {
  const navigate = useNavigate()
  const [step, setStep] = React.useState(0)
  const [firstName, setFirstName] = React.useState("")
  const [lastName, setLastName] = React.useState("")
  const [pfp, setPfp] = React.useState<string>()
  const [agents, setAgents] = React.useState<AgentDraft[]>([{ name: "", wakeUrl: "", wakeToken: "" }])
  const [result, setResult] = React.useState<SetupResult>()
  const [error, setError] = React.useState<string>()
  const [busy, setBusy] = React.useState(false)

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
          <p className="text-sm text-muted-foreground">Agents push tickets and get woken when you answer. Wake URL and secret are optional; agents can also poll for decisions. Leave the name blank to skip agents for now; you can add or edit agents later in Settings, or hand an agent an enrollment token to sign itself up.</p>
          {agents.map((a, i) => (
            <fieldset key={i} className="space-y-3 rounded-xl border p-4">
              <div className="flex items-center justify-between">
                <legend className="text-sm font-medium">Agent {i + 1}</legend>
                {agents.length > 1 && <Button type="button" variant="ghost" size="icon" aria-label="Remove agent" onClick={() => setAgents(agents.filter((_, j) => j !== i))}><Trash2Icon /></Button>}
              </div>
              <PfpPicker name={a.name} value={a.pfpDataUrl} onChange={(v) => setAgents(agents.map((x, j) => j === i ? { ...x, pfpDataUrl: v } : x))} />
              <div className="space-y-2"><Label>Name</Label>
                <Input value={a.name} onChange={(e) => setAgents(agents.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></div>
              <div className="space-y-2"><Label>Wake URL</Label>
                <Input placeholder="https://…/wake" value={a.wakeUrl} onChange={(e) => setAgents(agents.map((x, j) => j === i ? { ...x, wakeUrl: e.target.value } : x))} /></div>
              <div className="space-y-2"><Label>Wake secret</Label>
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
