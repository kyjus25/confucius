import { definePlugin } from "nitro"
import { reconcileAttachmentRestoreDirs } from "../backup"
import { clearWebhookRetryTimer, initWebhookRetryScheduler, type WebhookRuntimeDeps } from "../webhooks"

/** Server startup housekeeping run once when the Nitro app boots:
 * 1. Reconcile any interrupted JSON backup attachment swap or leftover staging dirs.
 * 2. Arm the outbound webhook retry scheduler for pending/overdue deliveries. */
export function runServerStartup(webhookDeps?: WebhookRuntimeDeps): void {
  try {
    reconcileAttachmentRestoreDirs()
  } catch (err) {
    console.error("[confucius] backup staging reconciliation failed on startup", err)
  }
  try {
    initWebhookRetryScheduler(webhookDeps)
  } catch (err) {
    console.error("[confucius] webhook retry scheduler startup failed", err)
  }
}

export default definePlugin((nitro) => {
  runServerStartup()
  nitro.hooks.hook("close", () => {
    clearWebhookRetryTimer()
  })
})
