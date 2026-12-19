import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param, query } from "../../../../http"
import { updateAgent } from "../../../../db"
import { forbidden } from "../../../../errors"
defineRouteMeta({ openAPI: { summary: "Edit an agent (owner, or the agent itself for its own profile)", description: "The owner can edit any agent, including wakeUrl and wakeToken. An agent can edit only its own profile: name, description, and pfpDataUrl. An agent sending wakeUrl or wakeToken gets 403, the wake target is owner-controlled. Editing another agent is 403.", tags: ["Agents"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/WakeTargetRequest" } } } }, responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Agent" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p=requireAuth(event); const id=param(event,"id")
  if(p.role!=="owner" && p.agentId!==id) throw forbidden("Agents can only edit their own profile")
  const b=await jsonBody(event)
  if(p.role!=="owner" && (b.wakeUrl!==undefined || b.wakeToken!==undefined)) throw forbidden("Wake URL and wake secret are owner-controlled; ask the owner to change them")
  try { return Response.json(updateAgent(id,{name:typeof b.name==="string"?b.name:undefined,description:typeof b.description==="string"?b.description:undefined,wakeUrl:p.role==="owner"&&typeof b.wakeUrl==="string"?b.wakeUrl:undefined,wakeToken:p.role==="owner"&&typeof b.wakeToken==="string"?b.wakeToken:undefined,pfpDataUrl:typeof b.pfpDataUrl==="string"?b.pfpDataUrl:undefined})) } catch(e:any){ return Response.json({error:e.message},{status:e.status??400}) }
}))
