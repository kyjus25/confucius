import { definePlugin } from "nitro"
import { reconcileAttachmentRestoreDirs } from "../backup"
import { startSnoozeSweep, stopSnoozeSweep } from "../snooze-sweep"
import { clearWebhookRetryTimer, initWebhookRetryScheduler, type WebhookRuntimeDeps } from "../webhooks"
import { clearWakeRetryTimer, scheduleNextWakeRetry } from "../wake"

/** Server startup housekeeping run once when the Nitro app boots:
 * 1. Reconcile any interrupted JSON backup attachment swap or leftover staging dirs.
 * 2. Arm the outbound webhook retry scheduler for pending/overdue deliveries.
 * 3. Arm the retry timer for failed decision wake pings. */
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
  scheduleNextWakeRetry()
}

export default definePlugin((nitro) => {
  runServerStartup()
  // Returns snoozed cards that came due while down, then keeps sweeping.
  startSnoozeSweep()
  nitro.hooks.hook("close", () => {
    clearWebhookRetryTimer()
    stopSnoozeSweep()
    clearWakeRetryTimer()
  })
})
