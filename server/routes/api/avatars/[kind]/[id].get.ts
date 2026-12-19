import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param, query } from "../../../../http"
import { avatarPath } from "../../../../db"
import { notFound } from "../../../../errors"
import { readFileSync, existsSync } from "node:fs"
defineRouteMeta({ openAPI: { summary: "Profile picture (owner or agent)", tags: ["Auth"], security: [{ bearerAuth: [] }], responses: { "200": { description: "Image" }, "401": { description: "Unauthorized" }, "404": { description: "No picture" } } } })
export default defineHandler(async (event) => handle(async () => {
  requireAuth(event)
  const path=avatarPath(param(event,"kind"),param(event,"id"))
  if(!path||!existsSync(path)) throw notFound("No profile picture")
  const ext=path.split(".").pop(); const mime=ext==="png"?"image/png":ext==="webp"?"image/webp":ext==="gif"?"image/gif":"image/jpeg"
  return new Response(readFileSync(path),{headers:{"Content-Type":mime,"Cache-Control":"private, max-age=60"}})
}))
