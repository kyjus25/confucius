import type { Agent, AgentId } from "./types"
import { ago, hoursAgo } from "./format"

export const AGENTS: Record<AgentId, Agent> = {
  dex: {
    id: "dex",
    name: "Muse",
    description: "Dex — Justin's primary agent. Owns most cards and answers card chat.",
    keyPrefix: "cfx_dex_7Hq2",
    lastSeen: ago(1),
    online: true,
  },
  "pm-check": {
    id: "pm-check",
    name: "Ledger",
    description: "Scheduled job. Reconciles Jira time against commits and calendar.",
    owner: "dex",
    keyPrefix: "cfx_pmc_k91B",
    lastSeen: ago(14),
    online: true,
  },
  "pr-watcher": {
    id: "pr-watcher",
    name: "Scout",
    description: "Scheduled job. Watches GitHub reviews and issues that need Justin.",
    owner: "dex",
    keyPrefix: "cfx_prw_Zx0d",
    lastSeen: ago(6),
    online: true,
  },
  "e2e-watcher": {
    id: "e2e-watcher",
    name: "Runner",
    description: "Scheduled job. Keeps E2E batch dashboards current.",
    owner: "dex",
    keyPrefix: "cfx_e2e_P3mv",
    lastSeen: ago(3),
    online: true,
  },
  nanobot: {
    id: "nanobot",
    name: "Nanobot",
    description: "Board reviewer. Can suggest changes on other agents' cards.",
    keyPrefix: "cfx_nan_44aE",
    lastSeen: hoursAgo(2),
    online: true,
  },
  ember: {
    id: "ember",
    name: "Ember",
    description: "Code reviewer on the no-carrier board.",
    keyPrefix: "cfx_emb_Qw8s",
    lastSeen: hoursAgo(5),
    online: false,
  },
  cosmo: {
    id: "cosmo",
    name: "Cosmo",
    description: "Board reviewer. Suggests only; never owns cards.",
    keyPrefix: "cfx_cos_n2Lr",
    lastSeen: hoursAgo(26),
    online: false,
  },
}

export function agentName(id: string) {
  if (id === "justin") return "Justin"
  if (id === "system") return "Confucius"
  return AGENTS[id as AgentId]?.name ?? id
}

export function agentInitials(id: string) {
  if (id === "justin") return "J"
  const n = agentName(id)
  return n.slice(0, 1).toUpperCase()
}
