// Lightweight zero-Radix shells for React.Suspense fallbacks of lazy
// dialogs, drawers, and sheets. Keeps heavy Radix/cmdk/calendar chunks
// split out of the initial bundle while giving instant visual feedback
// (overlay + panel frame + known title/chrome + neutral grey skeletons
// for data-unique content).

import * as React from "react"
import { XIcon } from "lucide-react"
import { cn } from "@/lib/utils"

function useEscapeKey(onClose?: () => void) {
  React.useEffect(() => {
    if (!onClose) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose])
}

export function LazyDialogShell({
  title,
  description,
  ariaLabel,
  role = "dialog",
  maxWidthClass = "sm:max-w-lg",
  showCloseButton = true,
  onClose,
  className,
  children,
}: {
  title?: string
  description?: string
  ariaLabel?: string
  role?: "dialog" | "alertdialog"
  maxWidthClass?: string
  showCloseButton?: boolean
  onClose?: () => void
  className?: string
  children?: React.ReactNode
}) {
  const titleId = React.useId()
  useEscapeKey(onClose)

  return (
    <div data-slot="lazy-dialog-shell" className="fixed inset-0 z-50">
      <div
        aria-hidden
        data-slot="lazy-dialog-overlay"
        className="fixed inset-0 z-50 bg-black/50"
        onClick={onClose}
      />
      <div
        role={role}
        aria-modal="true"
        aria-busy="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={!title ? ariaLabel : undefined}
        data-slot="lazy-dialog-content"
        className={cn(
          "fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border bg-background p-6 shadow-lg outline-none",
          maxWidthClass,
          className,
        )}
      >
        {title && (
          <div className="flex flex-col gap-2 text-center sm:text-left">
            <h2 id={titleId} className="text-lg leading-none font-semibold">
              {title}
            </h2>
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
          </div>
        )}
        {children}
        {showCloseButton && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute top-4 right-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
          </button>
        )}
      </div>
    </div>
  )
}

export function LazySheetShell({
  side = "right",
  ariaLabel,
  onClose,
  className,
  style,
  children,
}: {
  side?: "left" | "right"
  ariaLabel: string
  onClose?: () => void
  className?: string
  style?: React.CSSProperties
  children?: React.ReactNode
}) {
  useEscapeKey(onClose)

  return (
    <div data-slot="lazy-sheet-shell" className="fixed inset-0 z-50">
      <div
        aria-hidden
        data-slot="lazy-sheet-overlay"
        className="fixed inset-0 z-50 bg-black/50"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-busy="true"
        aria-label={ariaLabel}
        data-slot="lazy-sheet-content"
        style={style}
        className={cn(
          "fixed z-50 flex flex-col bg-background shadow-lg outline-none",
          side === "right" ? "inset-y-0 right-0 h-full border-l" : "inset-y-0 left-0 h-full border-r",
          className,
        )}
      >
        {children}
      </div>
    </div>
  )
}
