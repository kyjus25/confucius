import { defineHandler, defineRouteMeta } from "nitro"
import { handle } from "../../../../errors"
import { requireAuth } from "../../../../auth"
import { jsonBody, param } from "../../../../http"
import { postChat } from "../../../../service"
import {
  cardChatIdempotencyScope,
  executeIdempotent,
  extractIdempotencyKey,
  idempotentJsonResponse,
  stripIdempotencyKey,
} from "../../../../idempotency"
defineRouteMeta({ openAPI: { summary: "Post card chat (owner, owning agent, or cross-agent suggestion)", tags: ["Cards"], security: [{ bearerAuth: [] }], parameters: [{ name: "Idempotency-Key", in: "header", required: false, description: "Optional retry-safe idempotency key scoped to this principal and card id (8-128 printable ASCII chars, no spaces; recommend a fresh UUID per logical message and reuse across retries). Same key and canonical payload within 24 hours returns the original stored card snapshot (including the same stable chat message id; may be stale vs later card updates) with header Idempotent-Replay: true and triggers no duplicate message, wake, or push. Reusing the key with a different payload within 24 hours returns 409 Conflict. Takes precedence over body idempotency_key.", schema: { type: "string", minLength: 8, maxLength: 128, pattern: "^[!-~]{8,128}$" } }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ChatRequest" } } } }, responses: { "200": { description: "OK", headers: { "Idempotent-Replay": { description: "Set to \"true\" when returning a stored response for a repeated Idempotency-Key within the 24-hour window.", schema: { type: "string", enum: ["true"] } } }, content: { "application/json": { schema: { $ref: "#/components/schemas/Card" } } } }, "400": { description: "Bad request or invalid Idempotency-Key" }, "401": { description: "Unauthorized" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Frozen card, or Idempotency-Key reused with a different request payload" } } } })
export default defineHandler(async (event) => handle(async () => {
  const p = requireAuth(event)
  const cardId = param(event, "id")
  const rawBody = await jsonBody(event)
  const key = extractIdempotencyKey(event.req, rawBody)
  const payload = stripIdempotencyKey(rawBody)
  return idempotentJsonResponse(
    executeIdempotent({
      principalId: p.id,
      scope: cardChatIdempotencyScope(cardId),
      key,
      payload,
      execute: () => postChat(p, cardId, String(payload.body ?? ""), payload.attachments),
    }),
  )
}))
