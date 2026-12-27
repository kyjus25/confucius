import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../../../errors"
import { requireAuth } from "../../../../../../auth"
import { jsonBody, param } from "../../../../../../http"
import { submitBlock } from "../../../../../../service"
defineRouteMeta({
  openAPI: {
    summary: "Submit a poll vote or form response for an interactive block (owner)",
    tags: ["Cards"],
    security: [{ bearerAuth: [] }],
    requestBody: {
      required: true,
      content: { "application/json": { schema: { $ref: "#/components/schemas/BlockSubmitRequest" } } },
    },
    responses: {
      "200": { description: "Updated card", content: { "application/json": { schema: { $ref: "#/components/schemas/Card" } } } },
      "400": { description: "Validation error" },
      "401": { description: "Unauthorized" },
      "403": { description: "Owner only" },
      "404": { description: "Card or block not found" },
      "409": { description: "Frozen card or poll vote locked (allow_change=false)" },
    },
  },
})
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  return Response.json(submitBlock(p, param(event, "id"), param(event, "blockId"), await jsonBody(event)))
}))
