import { defineHandler, defineRouteMeta } from "nitro"
import { AGENT_GUIDE } from "../../guide"

defineRouteMeta({ openAPI: { tags: ["Agent"], summary: "Agent guide (markdown)", description: "The full agent manual: auth, enrollment, push flow, questions/options, dedupe, delivery poll/ack, follow-ups, dismiss reasons, and every component block type with examples. Read this first.", responses: { 200: { description: "Markdown guide" } } } })

export default defineHandler(() => new Response(AGENT_GUIDE, { headers: { "Content-Type": "text/markdown; charset=utf-8" } }))
