import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../errors"
import { requireAuth } from "../../auth"
import { BOOT_ID, subscribeLive } from "../../events"

defineRouteMeta({
  openAPI: {
    summary: "Live updates (Server-Sent Events)",
    description:
      "One global SSE stream per session, consumed with sse.js (it rides XHR, so auth travels in the Authorization header or the session cookie, never the URL). Named events: card.created, card.updated, card.responded, card.done, card.dismissed, card.snoozed, card.resolved, card.withdrawn, card.acknowledged, dashboard.updated, calendar_event.created, calendar_event.updated, calendar_event.deleted, agent.created, agent.updated, agent.deleted, profile.updated, delivery.updated, instance.wiped, instance.hello (boot_id; changes on deploy/restart so clients reload stale bundles). Calendar-event CRUD lives at /api/calendar-events; this stream is only live-update hints. Frames carry ids/status only; re-read state through the REST endpoints. No replay: refetch on reconnect. Server sends `retry: 3000` and a comment heartbeat every 5s. Authenticated agents receive card, dashboard, calendar event, delivery, and attachment live events across all agents, plus agent events for themselves.",
    tags: ["Agent"],
    security: [{ bearerAuth: [] }],
    responses: {
      "200": { description: "text/event-stream", content: { "text/event-stream": { schema: { type: "string" } } } },
      "401": { description: "Unauthorized" },
    },
  },
})

export default defineHandler(async (event) =>
  handle(async () => {
    const principal = requireAuth(event)
    const encoder = new TextEncoder()
    let unsubscribe: (() => void) | undefined
    let heartbeat: ReturnType<typeof setInterval> | undefined
    const cleanup = () => {
      if (heartbeat) clearInterval(heartbeat)
      heartbeat = undefined
      unsubscribe?.()
      unsubscribe = undefined
    }
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (frame: string) => controller.enqueue(encoder.encode(frame))
        // no-carrier's shape: retry first, then a hello comment so the
        // client's open fires immediately, heartbeat comments after.
        send(`retry: 3000\n\nevent: instance.hello\ndata: ${JSON.stringify({ type: "instance.hello", boot_id: BOOT_ID })}\n\n`)
        unsubscribe = subscribeLive(principal, send)
        // 5s, under Bun.serve's default 10s idleTimeout: a quieter
        // heartbeat lets Bun reap the stream between beats.
        heartbeat = setInterval(() => {
          try {
            send(": heartbeat\n\n")
          } catch {
            cleanup()
          }
        }, 5_000)
        event.req.signal.addEventListener("abort", () => {
          cleanup()
          try {
            controller.close()
          } catch {
            // already closed by the disconnect
          }
        })
      },
      cancel() {
        cleanup()
      },
    })
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    })
  }),
)
