import { badRequest } from "./errors"
export async function jsonBody(event: { req: Request }): Promise<Record<string, unknown>> {
  const body = await event.req.json().catch(() => null)
  if (!body || typeof body !== "object" || Array.isArray(body)) throw badRequest("JSON object body required")
  return body as Record<string, unknown>
}
export function param(event: any, name: string): string {
  const v = event.context?.params?.[name] ?? event.params?.[name]
  if (!v) throw badRequest(`Missing path parameter ${name}`)
  return decodeURIComponent(String(v))
}
export function query(event: { req: Request }): URLSearchParams { return new URL(event.req.url).searchParams }
