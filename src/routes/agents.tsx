import * as React from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { BotIcon, SettingsIcon } from "lucide-react"
import type { Agent } from "@/lib/types"
import { toast } from "@/lib/toast"
import {
  useAgents,
  useMe,
  useRevokeAgentKey,
  useRotateAgentKey,
  useTestPushAgent,
} from "@/lib/queries"
import { Page, PageTitle } from "@/components/page"
import { AgentDirectoryCard, RevokeAgentKeyDialog } from "@/components/agent-directory"
import { TokenReveal } from "@/components/token-reveal"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"

export const Route = createFileRoute("/agents")({
  component: AgentsPage,
})

function AgentCardSkeleton() {
  return (
    <Card className="py-4 shadow-none sm:py-5" aria-hidden>
      <CardContent className="space-y-4 px-4 sm:px-5">
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-4 w-36 max-w-full" />
            <Skeleton className="h-3 w-48 max-w-full" />
          </div>
          <Skeleton className="h-8 w-24 shrink-0 rounded-md" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 rounded-lg" />
          ))}
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-6 w-28 rounded-md" />
          <Skeleton className="h-6 w-24 rounded-full" />
        </div>
      </CardContent>
    </Card>
  )
}

function AgentsPage() {
  const { data: me, isPending: mePending } = useMe()
  const isOwner = me?.role === "owner"
  const { data: agents = [], isPending } = useAgents()
  const testPush = useTestPushAgent()
  const rotateKey = useRotateAgentKey()
  const revokeKey = useRevokeAgentKey()

  const [revealedToken, setRevealedToken] = React.useState<{ label: string; token: string } | null>(null)
  const [revokeTarget, setRevokeTarget] = React.useState<Agent | null>(null)
  const [busyByAgent, setBusyByAgent] = React.useState<Record<string, "test-push" | "rotate" | "revoke">>({})

  const setBusy = (id: string, action: "test-push" | "rotate" | "revoke" | null) => {
    setBusyByAgent((prev) => {
      if (action === null) {
        const next = { ...prev }
        delete next[id]
        return next
      }
      return { ...prev, [id]: action }
    })
  }

  const handleTestPush = async (agent: Agent) => {
    setBusy(agent.id, "test-push")
    try {
      await testPush.mutateAsync(agent.id)
    } catch {
      // Handled by mutation onError toast.
    } finally {
      setBusy(agent.id, null)
    }
  }

  const handleRotateKey = async (agent: Agent) => {
    setBusy(agent.id, "rotate")
    try {
      const res = await rotateKey.mutateAsync(agent.id)
      setRevealedToken({ label: `${agent.name} API key`, token: res.token })
      toast.success(`Issued a new API key for ${agent.name}`)
    } catch {
      // Handled by mutation onError toast.
    } finally {
      setBusy(agent.id, null)
    }
  }

  const handleConfirmRevoke = async (agent: Agent) => {
    setBusy(agent.id, "revoke")
    try {
      await revokeKey.mutateAsync(agent.id)
      setRevokeTarget(null)
      toast.success(`Revoked ${agent.name}'s API key`)
    } catch {
      // Handled by mutation onError toast.
    } finally {
      setBusy(agent.id, null)
    }
  }

  return (
    <Page crumbs={[{ label: "Agents" }]}>
      <PageTitle
        title="Agents"
        badge={
          !mePending && !isPending && isOwner ? (
            <Badge variant="outline" className="font-normal text-muted-foreground tabular">
              {agents.length}
            </Badge>
          ) : undefined
        }
      >
        {isOwner && (
          <Button size="sm" variant="outline" asChild>
            <Link to="/settings" search={{ section: "agents" }}>
              <SettingsIcon className="size-3.5" />
              Manage in Settings
            </Link>
          </Button>
        )}
      </PageTitle>

      {mePending ? (
        <div className="space-y-4">
          <AgentCardSkeleton />
          <AgentCardSkeleton />
        </div>
      ) : !isOwner ? (
        <Empty className="my-12 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BotIcon />
            </EmptyMedia>
            <EmptyTitle>Owner access required</EmptyTitle>
            <EmptyDescription>
              The agent directory and key controls are available to the owner account only.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-4">
          {revealedToken && (
            <TokenReveal
              label={revealedToken.label}
              token={revealedToken.token}
              onDismiss={() => setRevealedToken(null)}
            />
          )}

          {isPending ? (
            <div className="space-y-4">
              <AgentCardSkeleton />
              <AgentCardSkeleton />
            </div>
          ) : agents.length === 0 ? (
            <Empty className="my-12 border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <BotIcon />
                </EmptyMedia>
                <EmptyTitle>No agents enrolled yet</EmptyTitle>
                <EmptyDescription>
                  Add an agent manually or create a single-use enrollment token in Settings.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" asChild>
                  <Link to="/settings" search={{ section: "agents" }}>Open Settings</Link>
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="space-y-4">
              {agents.map((agent) => (
                <AgentDirectoryCard
                  key={agent.id}
                  agent={agent}
                  busyAction={busyByAgent[agent.id] ?? null}
                  onTestPush={handleTestPush}
                  onRotateKey={handleRotateKey}
                  onRequestRevoke={setRevokeTarget}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <RevokeAgentKeyDialog
        agent={revokeTarget}
        revoking={Boolean(revokeTarget && busyByAgent[revokeTarget.id] === "revoke")}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={handleConfirmRevoke}
      />
    </Page>
  )
}
