import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../errors"
import { ensureMigrated, isSetupComplete } from "../db"
defineRouteMeta({ openAPI: { summary: "Health check", tags: ["System"], responses: { "200": { description: "OK" } } } })
export default defineHandler(async (event) => handle(async () => {
  ensureMigrated()
  return Response.json({ ok: true, setupComplete: isSetupComplete() })
}))
