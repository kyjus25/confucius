import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param, query } from "../../../../http"
import { deleteAgent } from "../../../../db"
import { forbidden } from "../../../../errors"
defineRouteMeta({ openAPI: { summary: "Remove an agent with no tickets (owner)", tags: ["Agents"], security: [{ bearerAuth: [] }], responses: { "204": { description: "Removed" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Agent has tickets" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p=requireAuth(event); if(p.role!=="owner") throw forbidden("Owner only")
  try { deleteAgent(param(event,"id")) } catch(e:any){ return Response.json({error:e.message},{status:e.status??400}) }
  return new Response(null,{status:204})
}))
