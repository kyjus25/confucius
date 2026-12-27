import * as React from "react"
import { Link } from "@tanstack/react-router"
import { CloudOffIcon, SearchIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { setOfflineQueueDialogOpen, useOfflineState } from "@/lib/offline"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Separator } from "@/components/ui/separator"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { PushPromptBanner } from "@/components/push-prompt-banner"

export function Page({
  crumbs,
  actions,
  children,
  className,
}: {
  crumbs: { label: string; to?: string }[]
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  const { isOffline, pendingCount, conflictCount } = useOfflineState()
  const queuedTotal = pendingCount + conflictCount

  return (
    <>
      <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 rounded-t-xl border-b bg-background/80 px-3 backdrop-blur-md sm:px-4">
        <SidebarTrigger className="-ml-1 shrink-0" />
        <Separator orientation="vertical" className="mr-1 shrink-0 data-[orientation=vertical]:h-4" />
        <Breadcrumb className="min-w-0 flex-1 overflow-hidden">
          <BreadcrumbList className="flex-nowrap">
            {crumbs.map((c, i) => (
              <React.Fragment key={i}>
                {i > 0 && <BreadcrumbSeparator className="hidden shrink-0 sm:block" />}
                <BreadcrumbItem className={cn(i < crumbs.length - 1 ? "hidden shrink-0 sm:inline-flex" : "min-w-0 flex-1")}>
                  {c.to ? (
                    <BreadcrumbLink asChild>
                      <Link to={c.to}>{c.label}</Link>
                    </BreadcrumbLink>
                  ) : (
                    <BreadcrumbPage className="truncate">{c.label}</BreadcrumbPage>
                  )}
                </BreadcrumbItem>
              </React.Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {actions}
          {isOffline || queuedTotal > 0 ? (
            <button
              type="button"
              onClick={() => setOfflineQueueDialogOpen(true)}
              className={cn(
                "hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                conflictCount > 0
                  ? "border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15"
                  : "border-warning/40 bg-warning/10 text-warning hover:bg-warning/15",
                actions ? "xl:inline-flex" : "md:inline-flex",
              )}
            >
              <CloudOffIcon className="size-3" />
              {isOffline ? "Offline" : "Queue"}
              {queuedTotal > 0 && <span className="tabular">· {queuedTotal}</span>}
            </button>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className={cn("hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs text-muted-foreground", actions ? "xl:inline-flex" : "md:inline-flex")}>
                  <span className="relative flex size-1.5">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-50" />
                    <span className="relative inline-flex size-1.5 rounded-full bg-success" />
                  </span>
                  Live
                </span>
              </TooltipTrigger>
              <TooltipContent>Connected</TooltipContent>
            </Tooltip>
          )}
          <Button
            variant="outline"
            size="sm"
            className={cn("hidden gap-2 text-muted-foreground", actions ? "xl:inline-flex" : "sm:inline-flex")}
            onMouseEnter={() => window.dispatchEvent(new Event("confucius:preload-command"))}
            onFocus={() => window.dispatchEvent(new Event("confucius:preload-command"))}
            onPointerDown={() => window.dispatchEvent(new Event("confucius:preload-command"))}
            onTouchStart={() => window.dispatchEvent(new Event("confucius:preload-command"))}
            onClick={() => window.dispatchEvent(new Event("confucius:command"))}
          >
            <SearchIcon />
            Search…
            <Kbd className="ml-2">⌘K</Kbd>
          </Button>
        </div>
      </header>
      <main className={cn("mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8", className)}>
        <PushPromptBanner />
        {children}
      </main>
    </>
  )
}

export function PageTitle({
  title,
  description,
  badge,
  children,
}: {
  title: string
  description?: React.ReactNode
  badge?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h1>
          {badge}
        </div>
        {description && <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  )
}

export function SectionHeading({
  id,
  title,
  count,
  description,
  action,
}: {
  id?: string
  title: string
  count?: number
  description?: string
  action?: React.ReactNode
}) {
  return (
    <div id={id} className="mb-2.5 flex scroll-mt-20 items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground/90">
          <span>{title}</span>
          {count !== undefined && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 text-[11px] font-medium text-muted-foreground tabular">
              {count}
            </span>
          )}
        </h2>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  )
}
