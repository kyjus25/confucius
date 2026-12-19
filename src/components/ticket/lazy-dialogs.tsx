// Mount-on-first-open wrappers for the dialog chunk (dialogs.tsx).
// The dialog code is not in the initial bundle and is not fetched
// until a dialog actually opens; preloadDialogs() on hover/focus of
// the triggering control makes the open feel instant anyway. Once
// opened, a wrapper stays mounted so close animations still run.

import * as React from "react"
import type { ComponentProps } from "react"
import type * as Dialogs from "./dialogs"

export type { PendingPick } from "./dialogs"

const load = () => import("./dialogs")

/** Fetch the dialog chunk ahead of need (hover/focus intent). */
export function preloadDialogs() {
  void load()
}

const ConfirmPickLazy = React.lazy(() => load().then((m) => ({ default: m.ConfirmPickDialog })))
const ConfirmAnswersLazy = React.lazy(() => load().then((m) => ({ default: m.ConfirmAnswersDialog })))
const DismissLazy = React.lazy(() => load().then((m) => ({ default: m.DismissDialog })))
const SnoozeCalendarLazy = React.lazy(() => load().then((m) => ({ default: m.SnoozeCalendarDialog })))

/** Render children only after `active` first turns true. */
function OnceOpened({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [ever, setEver] = React.useState(active)
  if (active && !ever) setEver(true)
  if (!ever) return null
  return <React.Suspense fallback={null}>{children}</React.Suspense>
}

export function ConfirmPickDialog(props: ComponentProps<typeof Dialogs.ConfirmPickDialog>) {
  return (
    <OnceOpened active={!!props.pending}>
      <ConfirmPickLazy {...props} />
    </OnceOpened>
  )
}

export function ConfirmAnswersDialog(props: ComponentProps<typeof Dialogs.ConfirmAnswersDialog>) {
  return (
    <OnceOpened active={!!props.answers}>
      <ConfirmAnswersLazy {...props} />
    </OnceOpened>
  )
}

export function DismissDialog(props: ComponentProps<typeof Dialogs.DismissDialog>) {
  return (
    <OnceOpened active={props.open}>
      <DismissLazy {...props} />
    </OnceOpened>
  )
}

export function SnoozeCalendarDialog(props: ComponentProps<typeof Dialogs.SnoozeCalendarDialog>) {
  return (
    <OnceOpened active={props.open}>
      <SnoozeCalendarLazy {...props} />
    </OnceOpened>
  )
}
