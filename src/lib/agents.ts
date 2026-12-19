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

export function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return "?"
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase()
}

export function agentInitials(id: string) {
  return initialsOf(agentName(id))
}
