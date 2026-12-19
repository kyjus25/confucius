import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../errors"
import { schemaDocument } from "../../schema"
defineRouteMeta({ openAPI: { summary: "Versioned ticket/component schema", tags: ["System"], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/SchemaDocument" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  return Response.json(schemaDocument)
}))
