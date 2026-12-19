import type { Agent } from "./types"

// Agent names come from the real registry (GET /api/agents), populated by
// useAgents/useMe in queries.ts. No static roster: an unknown id renders
// as itself until the registry loads.
const registry = new Map<string, Agent>()
let ownerDisplayName = "You"

export function setAgentRegistry(agents: Agent[]) {
  registry.clear()
  for (const a of agents) registry.set(a.id, a)
}

export function setOwnerName(name: string) {
  if (name.trim()) ownerDisplayName = name.trim()
}

export function agentName(id: string) {
  if (id === "owner") return ownerDisplayName
  if (id === "system") return "Confucius"
  return registry.get(id)?.name ?? id
}

export function agentInitials(id: string) {
  return agentName(id).slice(0, 1).toUpperCase()
}
