import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param, query } from "../../../../http"
import { saveAvatarBytes, setAvatarPath, listAgents } from "../../../../db"
import { forbidden, badRequest } from "../../../../errors"
defineRouteMeta({ openAPI: { summary: "Upload agent profile picture (owner, or the agent itself; multipart file, max 2 MB)", description: "The owner can set any agent picture. An agent can set only its own. Setting another agent picture is 403.", tags: ["Agents"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", properties: { file: { type: "string", format: "binary" } } } } } }, responses: { "200": { description: "Agent" }, "400": { description: "Bad image" }, "403": { description: "Forbidden" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p=requireAuth(event); const id=param(event,"id")
  if(p.role!=="owner" && p.agentId!==id) throw forbidden("Agents can only set their own profile picture")
  const form=await event.req.formData().catch(()=>null); const file=form?.get("file")
  if(!(file instanceof File)) throw badRequest("Multipart field `file` required")
  try { setAvatarPath("agent",id,saveAvatarBytes("agent",id,file.type,new Uint8Array(await file.arrayBuffer()))) } catch(e:any){ return Response.json({error:e.message},{status:e.status??400}) }
  return Response.json(listAgents().find(a=>a.id===id))
}))
