import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param, query } from "../../../../http"
import { brevityWarnings } from "../../../../brevity"
import { patchCard } from "../../../../service"
import { validatePatch } from "../../../../validate"
defineRouteMeta({ openAPI: { summary: "Partial update with change_note (owning agent)", tags: ["Cards"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CardPush" } } } }, responses: { "200": { description: "Updated card plus advisory brevity warnings[] (empty array when clean; never blocks or rejects). See Best practices in GET /api/guide.", content: { "application/json": { schema: { $ref: "#/components/schemas/Card" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  const id = param(event, "id")
  const card = patchCard(p, id, validatePatch(await jsonBody(event), id))
  return Response.json({ ...card, warnings: brevityWarnings(card) })
}))
