// Browser session auth. The API key lives in an httpOnly cookie set by
// POST /api/session (Nitro route), so SSR can see it and redirect to
// /login before any shell renders, and page JS can never read the key.
// Validation is against hashed keys in SQLite (server/db.ts).
import { createServerFn } from "@tanstack/react-start"
import { getCookie } from "@tanstack/react-start/server"

export interface Me {
  id: string
  name: string
  role: "owner" | "agent"
  firstName?: string
  lastName?: string
  pfpUrl?: string
}

export const SESSION_COOKIE = "confucius_key"
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30 // 30 days, seconds

/** Who is signed in, from the session cookie. Runs on the server during
 * SSR (direct call) and over RPC on client navigations. */
export const getSessionMe = createServerFn({ method: "GET" }).handler(
  async (): Promise<Me | null> => {
    const key = getCookie(SESSION_COOKIE)
    if (!key) return null
    const { meForKey, getOwnerProfile } = await import("../../server/db")
    const me = meForKey(key)
    return me ? (me.role === "owner" ? getOwnerProfile() : { id: me.id, name: me.name, role: me.role }) : null
  },
)
