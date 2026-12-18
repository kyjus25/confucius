// Browser session auth. The API key lives in an httpOnly cookie set by
// POST /api/session, so SSR can see it and redirect to /login before any
// shell renders, and page JS can never read the key. Agent API calls keep
// using bearer keys; the cookie is the browser session only.

import { createServerFn } from "@tanstack/react-start"
import { getCookie } from "@tanstack/react-start/server"

export interface Me {
  id: string
  name: string
  role: "owner" | "agent"
}

export const SESSION_COOKIE = "confucius_key"
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30 // 30 days, seconds

const MOCK_ME: Me = { id: "justin", name: "Justin White", role: "owner" }

/** Mock validation: any non-empty key works. The real backend checks the
 * key against per-agent keys hashed at rest. */
export function meForKey(key: string | undefined | null): Me | null {
  return key?.trim() ? MOCK_ME : null
}

/** Who is signed in, from the session cookie. Runs on the server during
 * SSR (direct call) and over RPC on client navigations. */
export const getSessionMe = createServerFn({ method: "GET" }).handler(
  async (): Promise<Me | null> => meForKey(getCookie(SESSION_COOKIE)),
)
