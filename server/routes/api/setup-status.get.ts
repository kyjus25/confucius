import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../errors"
import { setupStatus } from "../../db"
defineRouteMeta({ openAPI: { summary: "First-run setup status", tags: ["Auth"], responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/SetupStatus" } } } }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Conflict" } } } })
export default defineHandler(async (event) => handle(async () => {
  return Response.json(setupStatus())
}))
