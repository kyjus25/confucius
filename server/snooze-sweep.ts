// Background sweep that returns snoozed cards when their time is up, so the
// notification goes out even when no client is reading cards.

import type { PushSender } from "./push"
import { returnOverdueSnoozed } from "./service"

/** Worst-case delay between a snooze ending and its notification. A fixed
 * interval, not a timer armed per deadline, so restores, resets, and host
 * sleep need no re-arming. */
export const SNOOZE_SWEEP_INTERVAL_MS = 10_000

const g = globalThis as typeof globalThis & {
  __confuciusSnoozeSweep?: ReturnType<typeof setInterval>
}

export function stopSnoozeSweep(): void {
  clearInterval(g.__confuciusSnoozeSweep)
  g.__confuciusSnoozeSweep = undefined
}

/** Sweep now, then on every interval. Calling again replaces the previous sweep. */
export function startSnoozeSweep(opts?: { intervalMs?: number; sender?: PushSender }): void {
  stopSnoozeSweep()
  const sweep = () => {
    try {
      returnOverdueSnoozed(Date.now(), { sender: opts?.sender })
    } catch (err) {
      console.error("[confucius] snooze sweep failed", err)
    }
  }
  sweep()
  const timer = setInterval(sweep, opts?.intervalMs ?? SNOOZE_SWEEP_INTERVAL_MS)
  timer.unref?.()
  g.__confuciusSnoozeSweep = timer
}
