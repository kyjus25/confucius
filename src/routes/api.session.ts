// POST /api/session: paste-a-key login. Sets the httpOnly session cookie.
// DELETE /api/session: logout. Clears it.

import { createFileRoute } from "@tanstack/react-router"
import { deleteCookie, setCookie } from "@tanstack/react-start/server"
import { meForKey, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/session"

export const Route = createFileRoute("/api/session")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = (await request.json().catch(() => null)) as { key?: string } | null
        const key = body?.key?.trim() ?? ""
        const me = meForKey(key)
        if (!me) return Response.json({ error: "That key did not work." }, { status: 401 })
        const secure =
          new URL(request.url).protocol === "https:" ||
          request.headers.get("x-forwarded-proto") === "https"
        setCookie(SESSION_COOKIE, key, {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: SESSION_MAX_AGE,
          secure,
        })
        return Response.json(me)
      },
      DELETE: async () => {
        deleteCookie(SESSION_COOKIE, { path: "/" })
        return new Response(null, { status: 204 })
      },
    },
  },
})
