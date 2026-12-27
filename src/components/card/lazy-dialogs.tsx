// Mount-on-first-open wrappers for the dialog chunk (dialogs.tsx).
// The dialog code is not in the initial bundle and is not fetched
// until a dialog actually opens; preloadDialogs() on hover/focus of
// the triggering control makes the open feel instant anyway. Once
// opened, a wrapper stays mounted so close animations still run.

import * as React from "react"
import type { ComponentProps } from "react"
import type * as Dialogs from "./dialogs"
import { LazyDialogShell } from "@/components/lazy-shell"
import { Skeleton } from "@/components/ui/skeleton"

export type { PendingPick } from "./dialogs"

const load = () => import("./dialogs")

/** Fetch the dialog chunk ahead of need (hover/focus/pointer intent). */
export function preloadDialogs() {
  void load()
}

const ConfirmPickLazy = React.lazy(() => load().then((m) => ({ default: m.ConfirmPickDialog })))
const ConfirmAnswersLazy = React.lazy(() => load().then((m) => ({ default: m.ConfirmAnswersDialog })))
const DismissLazy = React.lazy(() => load().then((m) => ({ default: m.DismissDialog })))
const SnoozeCalendarLazy = React.lazy(() => load().then((m) => ({ default: m.SnoozeCalendarDialog })))

/** Render children only after `active` first turns true. */
function OnceOpened({
  active,
  fallback,
  children,
}: {
  active: boolean
  fallback?: React.ReactNode
  children: React.ReactNode
}) {
  const [ever, setEver] = React.useState(active)
  if (active && !ever) setEver(true)
  if (!ever) return null
  return <React.Suspense fallback={active ? (fallback ?? null) : null}>{children}</React.Suspense>
}

export function ConfirmPickDialogFallback({
  pending,
  onCancel,
}: {
  pending: Dialogs.PendingPick
  onCancel: () => void
}) {
  const title = pending.option.destructive ? `${pending.option.label}?` : `Confirm: ${pending.option.label}`
  return (
    <LazyDialogShell role="alertdialog" title={title} showCloseButton={false} onClose={onCancel}>
      <div className="space-y-2" aria-hidden>
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end" aria-hidden>
        <Skeleton className="h-9 w-20 rounded-md" />
        <Skeleton className="h-9 w-24 rounded-md" />
      </div>
    </LazyDialogShell>
  )
}

export function ConfirmAnswersDialogFallback({
  count,
  onCancel,
}: {
  count: number
  onCancel: () => void
}) {
  return (
    <LazyDialogShell
      role="alertdialog"
      title={`Send ${count} answers?`}
      showCloseButton={false}
      onClose={onCancel}
    >
      <div className="space-y-2" aria-hidden>
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-16 w-full rounded-md" />
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end" aria-hidden>
        <Skeleton className="h-9 w-20 rounded-md" />
        <Skeleton className="h-9 w-28 rounded-md" />
      </div>
    </LazyDialogShell>
  )
}

export function DismissDialogFallback({ onClose }: { onClose: () => void }) {
  return (
    <LazyDialogShell title="Why dismiss this?" maxWidthClass="sm:max-w-md" onClose={onClose}>
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2" aria-hidden>
        <Skeleton className="h-9 w-full rounded-md" />
        <Skeleton className="h-9 w-full rounded-md" />
        <Skeleton className="h-9 w-full rounded-md" />
        <Skeleton className="h-9 w-full rounded-md" />
      </div>
      <Skeleton aria-hidden className="h-16 w-full rounded-md" />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end" aria-hidden>
        <Skeleton className="h-9 w-20 rounded-md" />
        <Skeleton className="h-9 w-20 rounded-md" />
      </div>
    </LazyDialogShell>
  )
}

export function SnoozeCalendarDialogFallback({ onClose }: { onClose: () => void }) {
  return (
    <LazyDialogShell
      title="Snooze until"
      description="Returns at 8 AM."
      maxWidthClass="sm:max-w-xs"
      onClose={onClose}
    >
      <Skeleton aria-hidden className="mx-auto h-64 w-64 max-w-full rounded-lg" />
      <div className="flex justify-end" aria-hidden>
        <Skeleton className="h-9 w-24 rounded-md" />
      </div>
    </LazyDialogShell>
  )
}

export function ConfirmPickDialog(props: ComponentProps<typeof Dialogs.ConfirmPickDialog>) {
  return (
    <OnceOpened
      active={!!props.pending}
      fallback={props.pending ? <ConfirmPickDialogFallback pending={props.pending} onCancel={props.onCancel} /> : null}
    >
      <ConfirmPickLazy {...props} />
    </OnceOpened>
  )
}

export function ConfirmAnswersDialog(props: ComponentProps<typeof Dialogs.ConfirmAnswersDialog>) {
  return (
    <OnceOpened
      active={!!props.answers}
      fallback={
        props.answers ? (
          <ConfirmAnswersDialogFallback count={props.answers.length} onCancel={props.onCancel} />
        ) : null
      }
    >
      <ConfirmAnswersLazy {...props} />
    </OnceOpened>
  )
}

export function DismissDialog(props: ComponentProps<typeof Dialogs.DismissDialog>) {
  return (
    <OnceOpened
      active={props.open}
      fallback={<DismissDialogFallback onClose={() => props.onOpenChange(false)} />}
    >
      <DismissLazy {...props} />
    </OnceOpened>
  )
}

export function SnoozeCalendarDialog(props: ComponentProps<typeof Dialogs.SnoozeCalendarDialog>) {
  return (
    <OnceOpened
      active={props.open}
      fallback={<SnoozeCalendarDialogFallback onClose={() => props.onOpenChange(false)} />}
    >
      <SnoozeCalendarLazy {...props} />
    </OnceOpened>
  )
}
