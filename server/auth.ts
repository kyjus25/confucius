// Request auth for Nitro handlers: bearer API key (agents) or the httpOnly
// session cookie (browser). Role rules live in service.ts; this module only
// resolves *who* is calling.

import { meForKey, type Principal } from "./db"
import { SESSION_COOKIE, SESSION_MAX_AGE } from "./session-constants"
import { unauthorized } from "./errors"

export type { Principal }

interface ReqLike {
  req: Request
}

export function cookieValue(req: Request, name: string): string | undefined {
  const header = req.headers.get("cookie") ?? ""
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=")
    if (k === name) {
      try {
        return decodeURIComponent(v.join("="))
      } catch {
        return v.join("=")
      }
    }
  }
  return undefined
}

export function principalFromRequest(req: Request): Principal | null {
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")
  return meForKey(bearer) ?? meForKey(cookieValue(req, SESSION_COOKIE))
}

export function requireAuth(event: ReqLike): Principal {
  const principal = principalFromRequest(event.req)
  if (!principal) throw unauthorized()
  return principal
}

export function sessionCookieHeader(key: string, req: Request): string {
  const url = new URL(req.url)
  const secure = url.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https"
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(key)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${SESSION_MAX_AGE}`,
  ]
  if (secure) parts.push("Secure")
  return parts.join("; ")
}

export function clearSessionCookieHeader(): string {
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
}
