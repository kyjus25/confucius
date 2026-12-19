import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../errors"
import { requireAuth } from "../../../auth"
import { jsonBody, param, query } from "../../../http"
import { saveAvatarBytes, setAvatarPath, getOwnerProfile } from "../../../db"
import { forbidden, badRequest } from "../../../errors"
defineRouteMeta({ openAPI: { summary: "Upload owner profile picture (multipart file, max 2 MB)", tags: ["Auth"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", properties: { file: { type: "string", format: "binary" } } } } } }, responses: { "200": { description: "Profile" }, "400": { description: "Bad image" }, "403": { description: "Forbidden" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p=requireAuth(event); if(p.role!=="owner") throw forbidden("Owner only")
  const form=await event.req.formData().catch(()=>null); const file=form?.get("file")
  if(!(file instanceof File)) throw badRequest("Multipart field `file` required")
  try { setAvatarPath("owner","owner",saveAvatarBytes("owner","owner",file.type,new Uint8Array(await file.arrayBuffer()))) } catch(e:any){ return Response.json({error:e.message},{status:e.status??400}) }
  return Response.json(getOwnerProfile())
}))
