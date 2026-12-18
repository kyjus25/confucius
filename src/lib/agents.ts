import type { Agent, AgentId } from "./types"
import { ago, hoursAgo } from "./format"

export const AGENTS: Record<AgentId, Agent> = {
  sage: {
    id: "sage",
    name: "Sage",
    description: "Primary agent.",
    keyPrefix: "cfx_sage_7Hq2",
    lastSeen: ago(1),
    online: true,
  },
  "pm-check": {
    id: "pm-check",
    name: "Ledger",
    description: "Work-log time checks.",
    owner: "sage",
    keyPrefix: "cfx_pmc_k91B",
    lastSeen: ago(14),
    online: true,
  },
  "pr-watcher": {
    id: "pr-watcher",
    name: "Scout",
    description: "GitHub reviews.",
    owner: "sage",
    keyPrefix: "cfx_prw_Zx0d",
    lastSeen: ago(6),
    online: true,
  },
  "e2e-watcher": {
    id: "e2e-watcher",
    name: "Runner",
    description: "E2E dashboards.",
    owner: "sage",
    keyPrefix: "cfx_e2e_P3mv",
    lastSeen: ago(3),
    online: true,
  },
  atlas: {
    id: "atlas",
    name: "Atlas",
    description: "Reviewer.",
    keyPrefix: "cfx_atl_44aE",
    lastSeen: hoursAgo(2),
    online: true,
  },
  wren: {
    id: "wren",
    name: "Wren",
    description: "Reviewer.",
    keyPrefix: "cfx_wre_Qw8s",
    lastSeen: hoursAgo(5),
    online: false,
  },
  orin: {
    id: "orin",
    name: "Orin",
    description: "Reviewer. Suggests only.",
    keyPrefix: "cfx_ori_n2Lr",
    lastSeen: hoursAgo(26),
    online: false,
  },
}

export function agentName(id: string) {
  if (id === "owner") return "Alex"
  if (id === "system") return "Confucius"
  return AGENTS[id as AgentId]?.name ?? id
}

export function agentInitials(id: string) {
  if (id === "owner") return "A"
  const n = agentName(id)
  return n.slice(0, 1).toUpperCase()
}
