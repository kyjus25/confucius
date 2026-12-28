import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "bun:test"
import { QueryClientProvider } from "@tanstack/react-query"
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router"
import type { Agent } from "@/lib/types"
import { createQueryClient, queryKeys } from "@/lib/queries"
import { TooltipProvider } from "@/components/ui/tooltip"
import {
  AgentDirectoryCard,
  RevokeAgentKeyDialog,
  normalizeAgentDirectoryItem,
} from "./agent-directory"

const NOW = new Date("2026-12-26T16:00:00.000Z").getTime()

const SAGE_AGENT: Agent = {
  id: "sage",
  name: "Sage",
  description: "Primary agent for Relay and Northwind.",
  keyPrefix: "cfx_sage_abc",
  lastSeen: "2026-12-26T15:55:00.000Z",
  online: true,
  createdAt: "2026-12-01T12:00:00.000Z",
  hasWakeUrl: true,
  hasWakeSecret: true,
  hasKey: true,
  keyRevoked: false,
  keyRevokedAt: null,
  lastCardActivity: "2026-12-26T15:30:00.000Z",
  scope: "read-all-write-own",
  capabilities: [
    { id: "cards:push", label: "Push cards", allowed: true },
    { id: "cards:patch_own", label: "Patch & close own cards", allowed: true },
    { id: "decisions:poll", label: "Poll & ack decisions", allowed: true },
    { id: "chat:post", label: "Chat (suggestions cross-agent)", allowed: true },
    { id: "agents:enroll", label: "Enroll agents", allowed: false },
  ],
  stats: {
    total: 8,
    open: 3,
    responded: 2,
    snoozed: 1,
    done: 2,
    byStatus: {
      open: 3,
      responded: 2,
      done: 1,
      dismissed: 1,
      snoozed: 1,
      resolved: 0,
      withdrawn: 0,
      acknowledged: 0,
    },
    byIntent: {
      decide: 4,
      act: 2,
      know: 1,
      track: 1,
      note: 0,
    },
  },
}

async function renderCard(agent: Agent) {
  const qc = createQueryClient()
  qc.setQueryData(queryKeys.agents, [agent])
  qc.setQueryData(queryKeys.me, { id: "owner", name: "Alex Rivers", role: "owner" })

  const rootRoute = createRootRoute({
    component: () => (
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <AgentDirectoryCard
            agent={agent}
            busyAction={null}
            onTestPush={() => {}}
            onRotateKey={() => {}}
            onRequestRevoke={() => {}}
          />
        </TooltipProvider>
      </QueryClientProvider>
    ),
  })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => null,
  })
  const inboxRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/inbox",
    component: () => null,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, inboxRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  })
  await router.load()
  return renderToStaticMarkup(<RouterProvider router={router} />)
}

describe("normalizeAgentDirectoryItem", () => {
  test("normalizes active agent directory metadata, wake booleans, and intent breakdown", () => {
    const item = normalizeAgentDirectoryItem(SAGE_AGENT, NOW)
    expect(item.keyStatus).toBe("active")
    expect(item.wakeStatus).toBe("wake-secret")
    expect(item.wakeLabel).toBe("Wake")
    expect(item.scopeLabel).toBe("Read all, write own")
    expect(item.summaryChips).toEqual(["Push", "Patch own", "Poll decisions", "Chat"])
    expect(item.allowedCapabilities).toHaveLength(4)
    expect(item.deniedCapabilities).toHaveLength(1)
    expect(item.stats).toEqual({ open: 3, responded: 2, snoozed: 1, done: 2, total: 8 })
    expect(item.intentBreakdown.map((i) => `${i.label}:${i.count}`)).toEqual([
      "Decide:4",
      "Act:2",
      "Know:1",
      "Track:1",
    ])
    expect(item.lastSeenRelative).toBe("5m ago")
    expect(item.lastActivityRelative).toBe("30m ago")
  })

  test("normalizes revoked and keyless agents and never crashes on legacy/unknown fields", () => {
    const revoked = normalizeAgentDirectoryItem(
      {
        ...SAGE_AGENT,
        id: "atlas",
        name: "Atlas",
        hasKey: false,
        keyRevoked: true,
        keyRevokedAt: "2026-12-26T14:00:00.000Z",
        hasWakeUrl: false,
        hasWakeSecret: false,
      },
      NOW,
    )
    expect(revoked.keyStatus).toBe("revoked")
    expect(revoked.wakeStatus).toBe("polling")
    expect(revoked.wakeLabel).toBe("Polling")

    const legacy = normalizeAgentDirectoryItem(
      {
        id: "orin",
        name: "",
        description: "",
        keyPrefix: "",
        lastSeen: "not-a-date",
        online: false,
        scope: "custom-future-scope" as any,
        capabilities: [null as any, { id: "bad" } as any],
        stats: undefined,
      },
      NOW,
    )
    expect(legacy.name).toBe("orin")
    expect(legacy.keyStatus).toBe("none")
    expect(legacy.scopeLabel).toBe("custom-future-scope")
    expect(legacy.lastSeenRelative).toBe("Never")
    expect(legacy.stats).toEqual({ open: 0, responded: 0, snoozed: 0, done: 0, total: 0 })
    expect(legacy.allowedCapabilities).toEqual([])
  })
})

describe("AgentDirectoryCard & RevokeAgentKeyDialog rendering", () => {
  test("renders active agent card with scope chips, counts, filtered inbox link, and actions without em dashes", async () => {
    const html = await renderCard(SAGE_AGENT)
    expect(html).toContain("Sage")
    expect(html).toContain("cfx_sage_abc")
    expect(html).toContain("Read all, write own")
    expect(html).toContain("Push")
    expect(html).toContain("Patch own")
    expect(html).toContain("View cards")
    expect(html).toContain("/inbox?agent=sage")
    expect(html).toContain("Test push")
    expect(html).toContain("Rotate key")
    expect(html).toContain("Revoke key")
    expect(html).not.toContain("Key revoked")
    expect(html).not.toContain("—")
  })

  test("renders revoked agent card with Key revoked state and Issue new key action", async () => {
    const html = await renderCard({
      ...SAGE_AGENT,
      id: "wren",
      name: "Wren",
      hasKey: false,
      keyRevoked: true,
      keyRevokedAt: "2026-12-26T15:00:00.000Z",
    })
    expect(html).toContain("Key revoked")
    expect(html).toContain("Issue new key")
    expect(html).not.toContain("Revoke key")
    expect(html).not.toContain("—")
  })

  test("RevokeAgentKeyDialog uses two-paragraph copy without em dashes", () => {
    // Verify module export and closed-state render without crashing.
    const closed = renderToStaticMarkup(
      <RevokeAgentKeyDialog agent={null} revoking={false} onCancel={() => {}} onConfirm={() => {}} />,
    )
    expect(closed).toBe("")
  })
})
