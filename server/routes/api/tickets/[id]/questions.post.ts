import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param, query } from "../../../../http"
import { addQuestions } from "../../../../service"
defineRouteMeta({ openAPI: { summary: "Append follow-up questions, reopens responded ticket (owning agent)", tags: ["Tickets"], security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/QuestionsRequest" } } } }, responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Ticket" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event); const b = await jsonBody(event)
  return Response.json(addQuestions(p, param(event, "id"), b.questions, typeof b.note === "string" ? b.note : undefined))
}))
