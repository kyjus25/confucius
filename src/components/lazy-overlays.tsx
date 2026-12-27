// Everything overlay-shaped that used to sit in the initial bundle:
// command palette (cmdk + dialog), shortcuts dialog, toaster
// (sonner), and React Query devtools. None of it is fetched on first
// load. The palette/dialog mount on first intent (⌘K, ?, the Search
// button, sidebar menu) with hover preload; toaster and devtools
// mount on idle after first paint. The light keyboard handlers that
// must work before those chunks exist (⌘K, ?, g-then-key navigation)
// live here in the shell.

import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import { SearchIcon } from "lucide-react"
import { LazyDialogShell } from "@/components/lazy-shell"
import { Skeleton } from "@/components/ui/skeleton"

const loadCommand = () => import("./command-menu")
const CommandMenuLazy = React.lazy(() => loadCommand().then((m) => ({ default: m.CommandMenu })))
const ShortcutsDialogLazy = React.lazy(() => loadCommand().then((m) => ({ default: m.ShortcutsDialog })))
const ToasterLazy = React.lazy(() => import("@/components/ui/sonner").then((m) => ({ default: m.Toaster })))
const DevtoolsLazy = React.lazy(() =>
  import("@tanstack/react-query-devtools").then((m) => ({ default: m.ReactQueryDevtools })),
)

/** True once the browser is idle after first paint. */
function useIdle(timeout = 2000) {
  const [idle, setIdle] = React.useState(false)
  React.useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(() => setIdle(true), { timeout })
      return () => window.cancelIdleCallback(id)
    }
    const id = window.setTimeout(() => setIdle(true), 300)
    return () => window.clearTimeout(id)
  }, [timeout])
  return idle
}

export function LazyToaster() {
  const idle = useIdle()
  if (!idle) return null
  return (
    <React.Suspense fallback={null}>
      <ToasterLazy position="top-right" />
    </React.Suspense>
  )
}

export function LazyDevtools() {
  const idle = useIdle()
  if (!idle) return null
  return (
    <React.Suspense fallback={null}>
      <DevtoolsLazy initialIsOpen={false} buttonPosition="bottom-right" />
    </React.Suspense>
  )
}

export function CommandMenuLoadingShell({ onClose }: { onClose: () => void }) {
  return (
    <LazyDialogShell
      ariaLabel="Search"
      maxWidthClass="sm:max-w-2xl"
      className="max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-[calc(100%-1.5rem)] gap-0 overflow-hidden p-0"
      onClose={onClose}
    >
      <div className="flex h-12 items-center gap-2 border-b px-3 pr-10">
        <SearchIcon className="size-4 shrink-0 opacity-50" />
        <span className="truncate text-sm text-muted-foreground">Search cards or jump to a page...</span>
      </div>
      <div className="space-y-3 p-3" aria-hidden>
        <Skeleton className="h-3.5 w-16" />
        <div className="space-y-2">
          <Skeleton className="h-8 w-full rounded-md" />
          <Skeleton className="h-8 w-full rounded-md" />
          <Skeleton className="h-8 w-5/6 rounded-md" />
        </div>
      </div>
    </LazyDialogShell>
  )
}

export function ShortcutsDialogLoadingShell({ onClose }: { onClose: () => void }) {
  return (
    <LazyDialogShell title="Keyboard shortcuts" maxWidthClass="sm:max-w-sm" onClose={onClose}>
      <div className="space-y-2.5" aria-hidden>
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center justify-between gap-3 py-1">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-5 w-10 rounded" />
          </div>
        ))}
      </div>
    </LazyDialogShell>
  )
}

export function LazyOverlays() {
  const navigate = useNavigate()
  const [command, setCommand] = React.useState<{ mounted: boolean; open: boolean }>({ mounted: false, open: false })
  const [shortcuts, setShortcuts] = React.useState<{ mounted: boolean; open: boolean }>({ mounted: false, open: false })
  const commandMounted = React.useRef(false)
  const shortcutsMounted = React.useRef(false)

  React.useEffect(() => {
    let gAt = 0
    const openCommand = () => {
      if (commandMounted.current) return
      commandMounted.current = true
      setCommand({ mounted: true, open: true })
    }
    const preloadCommand = () => {
      void loadCommand()
    }
    const openShortcuts = () => {
      if (shortcutsMounted.current) return
      shortcutsMounted.current = true
      setShortcuts({ mounted: true, open: true })
    }
    const preloadShortcuts = () => {
      void loadCommand()
    }
    const h = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        if (!commandMounted.current) {
          e.preventDefault()
          openCommand()
        }
        return
      }
      const t = e.target as HTMLElement
      if (t.closest("input, textarea, select, [contenteditable], [role='dialog']")) return
      if (e.key === "?" && !shortcutsMounted.current) {
        openShortcuts()
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const now = Date.now()
      if (e.key === "g") {
        gAt = now
        return
      }
      if (now - gAt < 700) {
        if (e.key === "h") {
          e.preventDefault()
          navigate({ to: "/" })
        } else if (e.key === "i") {
          e.preventDefault()
          navigate({ to: "/inbox" })
        } else if (e.key === "y") {
          e.preventDefault()
          navigate({ to: "/history" })
        }
        gAt = 0
      }
    }
    window.addEventListener("keydown", h)
    window.addEventListener("confucius:command", openCommand)
    window.addEventListener("confucius:preload-command", preloadCommand)
    window.addEventListener("confucius:shortcuts", openShortcuts)
    window.addEventListener("confucius:preload-shortcuts", preloadShortcuts)
    return () => {
      window.removeEventListener("keydown", h)
      window.removeEventListener("confucius:command", openCommand)
      window.removeEventListener("confucius:preload-command", preloadCommand)
      window.removeEventListener("confucius:shortcuts", openShortcuts)
      window.removeEventListener("confucius:preload-shortcuts", preloadShortcuts)
    }
  }, [navigate])

  return (
    <>
      {command.mounted && (
        <React.Suspense
          fallback={
            command.open ? (
              <CommandMenuLoadingShell onClose={() => setCommand((prev) => ({ ...prev, open: false }))} />
            ) : null
          }
        >
          <CommandMenuLazy initialOpen={command.open} />
        </React.Suspense>
      )}
      {shortcuts.mounted && (
        <React.Suspense
          fallback={
            shortcuts.open ? (
              <ShortcutsDialogLoadingShell onClose={() => setShortcuts((prev) => ({ ...prev, open: false }))} />
            ) : null
          }
        >
          <ShortcutsDialogLazy initialOpen={shortcuts.open} />
        </React.Suspense>
      )}
    </>
  )
}
