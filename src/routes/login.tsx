import { createFileRoute, useNavigate } from "@tanstack/react-router"
import * as React from "react"
import { KeyRoundIcon, Loader2Icon } from "lucide-react"
import { useLogin } from "@/lib/queries"
import { LogoMark } from "@/components/logo"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export const Route = createFileRoute("/login")({ component: LoginPage })

function LoginPage() {
  const navigate = useNavigate()
  const login = useLogin()
  const [key, setKey] = React.useState("")

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    login.mutate(key, { onSuccess: () => navigate({ to: "/" }) })
  }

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
          <Input
            id="api-key"
            type="password"
            autoFocus
            autoComplete="off"
            placeholder="cfx_…"
            value={key}
            disabled={login.isPending}
            onChange={(e) => setKey(e.target.value)}
          />
          {login.isError && <p className="text-sm text-destructive">That key did not work.</p>}
          <p className="text-xs text-muted-foreground">Mock backend: any key works. Try cfx_demo.</p>
        </div>
        <Button type="submit" className="w-full" disabled={!key.trim() || login.isPending}>
          {login.isPending ? <Loader2Icon className="animate-spin" /> : <KeyRoundIcon />}
          {login.isPending ? "Checking…" : "Log in"}
        </Button>
      </form>
    </main>
  )
}
