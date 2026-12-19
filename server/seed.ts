// Demo seed: the neutral mock tickets, persisted once. Only runs when
// explicitly chosen in setup or CONFUCIUS_SEED_DEMO=1.
import { MOCK_TICKETS } from "../src/lib/mock-data"
import { ensureMigrated } from "./db"
import { persistTicket } from "./store"

export function seedDemoTickets(): number {
  const db = ensureMigrated()
  const count = db.prepare("SELECT COUNT(*) AS n FROM tickets").get() as { n: number }
  if (count.n > 0) return 0
  for (const t of structuredClone(MOCK_TICKETS)) persistTicket(t)
  return MOCK_TICKETS.length
}
