import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

// Loading placeholders for data-dependent regions only. The app shell,
// sidebar nav, page titles, and static controls render immediately;
// these stand in for ticket rows, dashboard card contents, and the
// ticket detail body, sized to match so content does not jump.
// All neutral grey via Skeleton.

export function TicketRowSkeleton({ title = "w-2/3", summary = "w-5/6" }: { title?: string; summary?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border bg-card px-4 py-3.5" aria-hidden>
      <span className="flex h-[22px] shrink-0 items-center"><Skeleton className="size-4 rounded" /></span>
      <div className="min-w-0 flex-1 space-y-1">
        <Skeleton className={cn("h-[22px] max-w-full", title)} />
        <Skeleton className={cn("h-5 max-w-full", summary)} />
        <div className="flex items-center gap-2.5 pt-0.5">
          <span className="inline-flex items-center gap-1.5">
            <Skeleton className="size-5 rounded-full" />
            <Skeleton className="h-4 w-14" />
          </span>
          <Skeleton className="h-4 w-12" />
        </div>
      </div>
      <Skeleton className="mt-1.5 size-4 shrink-0 rounded" />
    </div>
  )
}

export function TicketRowsSkeleton({ count = 4 }: { count?: number }) {
  const widths = [
    { title: "w-3/4", summary: "w-5/6" },
    { title: "w-1/2", summary: "w-2/3" },
    { title: "w-2/3", summary: "w-3/4" },
    { title: "w-3/5", summary: "w-1/2" },
  ]
  return (
    <div className="space-y-2" aria-hidden>
      {Array.from({ length: count }).map((_, i) => (
        <TicketRowSkeleton key={i} {...widths[i % widths.length]} />
      ))}
    </div>
  )
}

/** Rows inside a bordered divide-y list (history, calendar). */
export function ListRowsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="divide-y overflow-hidden rounded-xl border bg-card" aria-hidden>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="space-y-2 px-4 py-3.5">
          <Skeleton className={cn("h-5 max-w-full", i % 2 ? "w-1/2" : "w-2/3")} />
          <Skeleton className="h-4 w-1/3 max-w-full" />
        </div>
      ))}
    </div>
  )
}

export function BoardCardSkeleton() {
  return (
    <div className="rounded-lg border bg-card px-4 py-3 shadow-xs" aria-hidden>
      <div className="flex items-start gap-2">
        <span className="flex h-5 shrink-0 items-center"><Skeleton className="size-2 rounded-full" /></span>
        <Skeleton className="h-5 w-4/5" />
      </div>
      <div className="mt-2.5 flex items-center gap-1.5 pl-4">
        <Skeleton className="size-4 rounded-full" />
        <Skeleton className="h-4 w-14" />
        <Skeleton className="h-4 w-12" />
      </div>
    </div>
  )
}

export function DashboardCardSkeleton({ lines = 3 }: { lines?: number }) {
  // Mirrors DashboardCard: py-5, gap-4, px-4 header/content.
  return (
    <div className="flex h-full flex-col gap-4 rounded-xl border bg-card py-5 shadow-none" aria-hidden>
      <div className="space-y-2 px-4">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-[23px] w-40 max-w-full" />
          <Skeleton className="h-[22px] w-24 rounded-full" />
        </div>
        <Skeleton className="h-[19px] w-3/4" />
      </div>
      <div className="space-y-2 px-4">
        {Array.from({ length: lines }).map((_, i) => (
          <Skeleton key={i} className={cn("h-5", i === lines - 1 ? "w-1/2" : "w-full")} />
        ))}
      </div>
    </div>
  )
}

export function TicketDetailSkeleton() {
  // Everything here is ticket data. Header order matches
  // TicketDetailContent: chips, title, buttons, summary. Rail labels
  // are static, so they render as real text.
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]" aria-hidden>
      <div className="min-w-0 space-y-6">
        <header className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-[22px] w-24 rounded-full" />
            <Skeleton className="h-[22px] w-20 rounded-full" />
            <Skeleton className="h-4 w-24" />
          </div>
          <Skeleton className="h-8 w-4/5 sm:h-[34px]" />
          <div className="flex flex-wrap items-center gap-1.5">
            <Skeleton className="h-9 w-28 rounded-md" />
            <Skeleton className="h-9 w-28 rounded-md" />
            <Skeleton className="h-9 w-36 rounded-md" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-[26px] w-full" />
            <Skeleton className="h-[26px] w-2/3" />
          </div>
        </header>

        {/* Blocks card */}
        <div className="rounded-xl border bg-card py-5 shadow-none">
          <div className="space-y-2 px-4">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-5/6" />
            <Skeleton className="h-5 w-2/3" />
          </div>
        </div>

        {/* Question card */}
        <div className="rounded-xl border bg-card py-4 shadow-none">
          <div className="space-y-3 px-4">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-5 w-3/4" />
            <div className="flex flex-wrap gap-2 pt-1">
              <Skeleton className="h-9 w-32 rounded-md" />
              <Skeleton className="h-9 w-32 rounded-md" />
              <Skeleton className="h-9 w-24 rounded-md" />
            </div>
          </div>
        </div>
      </div>

      {/* Right rail */}
      <aside className="space-y-4">
        <div className="rounded-xl border bg-card py-4 shadow-none">
          <div className="space-y-4 px-4">
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Owning agent</p>
              <div className="flex items-center gap-2 pt-0.5">
                <Skeleton className="size-8 rounded-full" />
                <div className="space-y-1">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-3.5 w-28" />
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">Tags</p>
              <div className="flex gap-1.5">
                <Skeleton className="h-5 w-16 rounded-full" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
            </div>
          </div>
        </div>
        <div className="rounded-xl border bg-card py-4 shadow-none">
          <div className="space-y-2 px-4">
            <p className="text-xs font-semibold text-muted-foreground">Provenance</p>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </div>
        </div>
        <div className="rounded-xl border bg-card py-4 shadow-none">
          <div className="space-y-2 px-4">
            <p className="text-xs font-semibold text-muted-foreground">History</p>
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        </div>
      </aside>
    </div>
  )
}
