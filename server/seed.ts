// Demo seed: neutral sample cards, persisted once. Only runs on
// CONFUCIUS_SEED_DEMO=1 installs (see db.ts envBootstrap).
import { MOCK_CARDS } from "./demo-data"
import { ensureMigrated } from "./db"
import { persistCard } from "./store"

export function seedDemoCards(): number {
  const db = ensureMigrated()
  const count = db.prepare("SELECT COUNT(*) AS n FROM cards").get() as { n: number }
  if (count.n > 0) return 0
  for (const t of structuredClone(MOCK_CARDS)) persistCard(t)
  return MOCK_CARDS.length
}
