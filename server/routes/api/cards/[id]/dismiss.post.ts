import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param } from "../../../../http"
import { dismiss } from "../../../../service"
import { validateOptionalBaseUpdatedAt } from "../../../../validate"
defineRouteMeta({ openAPI: { summary: "Dismiss with a reason (owner)", tags: ["Cards"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/DismissRequest" } } } }, responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Card" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict (returns current card when frozen, already responded, or stale against base_updated_at)" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  const b = await jsonBody(event)
  return Response.json(dismiss(p, param(event, "id"), String(b.reason ?? ""), validateOptionalBaseUpdatedAt(b)))
}))
