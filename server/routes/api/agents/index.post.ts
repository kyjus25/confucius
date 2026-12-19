import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody, param, query } from "../../../http"
import { createAgent } from "../../../db"
import { forbidden } from "../../../errors"
defineRouteMeta({ openAPI: { summary: "Create an agent with scoped key (owner, token shown once)", description: "Owner-created agent (Settings). The response token is the agent API key (cfx_...), shown once. wakeToken here is the wake secret the owner supplies for wake pings to wakeUrl; unlike self-enrollment, no wake secret is generated on this path, so leave both wake fields blank and let the agent enroll itself if it should hold its own wake secret.", tags: ["Agents"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/WakeTargetRequest" } } } }, responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/AgentKey" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p=requireAuth(event); if(p.role!=="owner") throw forbidden("Owner only")
  const b=await jsonBody(event)
  try { return Response.json(createAgent({name:String(b.name??""),description:typeof b.description==="string"?b.description:undefined,wakeUrl:typeof b.wakeUrl==="string"?b.wakeUrl:undefined,wakeToken:typeof b.wakeToken==="string"?b.wakeToken:undefined,pfpDataUrl:typeof b.pfpDataUrl==="string"?b.pfpDataUrl:undefined})) } catch(e:any){ return Response.json({error:e.message},{status:e.status??400}) }
}))
