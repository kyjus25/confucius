import { defineHandler, defineRouteMeta } from "nitro"
import { handle, badRequest } from "../../errors"
import { completeSetup } from "../../db"
import { sessionCookieHeader } from "../../auth"
import { jsonBody } from "../../http"
import { seedDemoTickets } from "../../seed"
defineRouteMeta({ openAPI: { summary: "Complete first-run setup (login wizard)", tags: ["Auth"], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/SetupRequest" } } } }, responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/SetupResult" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const body = await jsonBody(event)
  const wake = Array.isArray(body.wakeTargets) ? body.wakeTargets : []
  for (const w of wake as any[]) { if (w?.url) { try { new URL(w.url) } catch { throw badRequest("Wake URL must be a valid URL") } } }
  let result
  try { result = completeSetup({ firstName: String(body.firstName ?? body.name ?? ""), lastName: String(body.lastName ?? ""), pfpDataUrl: typeof body.pfpDataUrl === "string" ? body.pfpDataUrl : undefined, agents: Array.isArray(body.agents) ? body.agents as any : undefined, wakeTargets: wake as any, loadSample: body.loadSample === true }) }
  catch (e: any) { return Response.json({ error: e.message }, { status: e.status ?? 400 }) }
  if (result.demo) seedDemoTickets()
  return Response.json(result, { headers: { "Set-Cookie": sessionCookieHeader(result.ownerToken, event.req) } })
}))
