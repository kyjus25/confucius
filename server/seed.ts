// Demo seed: neutral sample tickets, persisted once. Only runs on
// CONFUCIUS_SEED_DEMO=1 installs (see db.ts envBootstrap).
import { MOCK_TICKETS } from "./demo-data"
import { ensureMigrated } from "./db"
import { persistTicket } from "./store"

export function seedDemoTickets(): number {
  const db = ensureMigrated()
  const count = db.prepare("SELECT COUNT(*) AS n FROM tickets").get() as { n: number }
  if (count.n > 0) return 0
  for (const t of structuredClone(MOCK_TICKETS)) persistTicket(t)
  return MOCK_TICKETS.length
}
