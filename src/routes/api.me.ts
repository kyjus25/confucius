// GET /api/me: current user from the session cookie (browser) or a
// bearer key (agents). 401 without either.

import { createFileRoute } from "@tanstack/react-router"
import { getCookie } from "@tanstack/react-start/server"
import { meForKey, SESSION_COOKIE } from "@/lib/session"

export const Route = createFileRoute("/api/me")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "")
        const me = meForKey(getCookie(SESSION_COOKIE)) ?? meForKey(bearer)
        if (!me) return Response.json({ error: "Missing API key" }, { status: 401 })
        return Response.json(me)
      },
    },
  },
})
