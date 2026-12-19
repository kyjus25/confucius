import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param, query } from "../../../../http"
import { updateAgent } from "../../../../db"
import { forbidden } from "../../../../errors"
defineRouteMeta({ openAPI: { summary: "Edit an agent (owner)", tags: ["Agents"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/WakeTargetRequest" } } } }, responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Agent" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p=requireAuth(event); if(p.role!=="owner") throw forbidden("Owner only")
  const b=await jsonBody(event)
  try { return Response.json(updateAgent(param(event,"id"),{name:typeof b.name==="string"?b.name:undefined,description:typeof b.description==="string"?b.description:undefined,wakeUrl:typeof b.wakeUrl==="string"?b.wakeUrl:undefined,wakeToken:typeof b.wakeToken==="string"?b.wakeToken:undefined,pfpDataUrl:typeof b.pfpDataUrl==="string"?b.pfpDataUrl:undefined})) } catch(e:any){ return Response.json({error:e.message},{status:e.status??400}) }
}))
