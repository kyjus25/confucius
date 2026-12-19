import { defineHandler, defineRouteMeta } from "nitro"
import { AGENT_GUIDE } from "../../guide"

defineRouteMeta({ openAPI: { tags: ["Agent"], summary: "Agent guide (markdown)", description: "The same guide embedded in the OpenAPI info.description: auth, push flow, questions/options, dedupe, delivery poll/ack, follow-ups, dismiss reasons, and every component block type with examples.", responses: { 200: { description: "Markdown guide" } } } })

export default defineHandler(() => new Response(AGENT_GUIDE, { headers: { "Content-Type": "text/markdown; charset=utf-8" } }))
