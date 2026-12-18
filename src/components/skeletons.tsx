import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

// Layout-matched loading placeholders. Dimensions mirror the real
// components (hero, stat cards, ticket rows, detail header) so content
// does not jump when data lands. All neutral grey via Skeleton.

export function TicketRowSkeleton({ title = "w-2/3", summary = "w-5/6" }: { title?: string; summary?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border bg-card px-4 py-3.5 sm:px-5" aria-hidden>
      <Skeleton className="mt-0.5 size-4 shrink-0 rounded" />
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

function SectionHeadingSkeleton({ title = "w-36" }: { title?: string }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3" aria-hidden>
      <Skeleton className={cn("h-5", title)} />
      <Skeleton className="h-4 w-24" />
    </div>
  )
}

function StatCardSkeleton() {
  // Mirrors the dashboard stat Card: py-6, gap-6, px-4 header/footer.
  return (
    <div className="flex flex-col gap-6 rounded-xl border bg-card py-6 shadow-sm" aria-hidden>
      <div className="space-y-2 px-4">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-9 w-14" />
      </div>
      <div className="px-4">
        <Skeleton className="h-4 w-20" />
      </div>
    </div>
  )
}

function DashboardCardSkeleton({ lines = 3 }: { lines?: number }) {
  // Mirrors DashboardCard: py-5, gap-4, px-5 header/content.
  return (
    <div className="flex h-full flex-col gap-4 rounded-xl border bg-card py-5 shadow-none" aria-hidden>
      <div className="space-y-2 px-5">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-[23px] w-40 max-w-full" />
          <Skeleton className="h-[22px] w-24 rounded-full" />
        </div>
        <Skeleton className="h-[19px] w-3/4" />
      </div>
      <div className="space-y-2 px-5">
        {Array.from({ length: lines }).map((_, i) => (
          <Skeleton key={i} className={cn("h-5", i === lines - 1 ? "w-1/2" : "w-full")} />
        ))}
      </div>
    </div>
  )
}

export function DashboardSkeleton() {
  return (
    <div aria-hidden>
      {/* Hero */}
      <section className="mb-6 rounded-2xl border bg-card">
        <div className="space-y-4 p-6 sm:p-8">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-[35px] w-80 max-w-full sm:h-11" />
          <Skeleton className="h-6 w-64 max-w-full" />
          <div className="pt-1">
            <Skeleton className="h-9 w-32 rounded-md" />
          </div>
        </div>
      </section>

      {/* Stats */}
      <section className="mb-10 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCardSkeleton />
        <StatCardSkeleton />
        <StatCardSkeleton />
        <StatCardSkeleton />
      </section>

      {/* Needs decision + life */}
      <section className="mb-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          <SectionHeadingSkeleton title="w-40" />
          <div className="space-y-2">
            <TicketRowSkeleton title="w-3/4" />
            <TicketRowSkeleton title="w-1/2" summary="w-2/3" />
            <TicketRowSkeleton title="w-2/3" summary="w-3/4" />
            <TicketRowSkeleton title="w-3/5" summary="w-1/2" />
          </div>
        </div>
        <div>
          <SectionHeadingSkeleton title="w-20" />
          <DashboardCardSkeleton lines={5} />
        </div>
      </section>

      {/* Dashboard grid */}
      <section>
        <SectionHeadingSkeleton title="w-28" />
        <div className="grid gap-4 md:grid-cols-2">
          <DashboardCardSkeleton />
          <DashboardCardSkeleton lines={4} />
          <DashboardCardSkeleton lines={4} />
          <DashboardCardSkeleton />
        </div>
      </section>
    </div>
  )
}

export function InboxSkeleton() {
  return (
    <div aria-hidden>
      {/* PageTitle + toolbar */}
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-5 w-20" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-8 w-[72px] rounded-md" />
          <Skeleton className="hidden h-8 w-64 rounded-md sm:block" />
          <Skeleton className="h-8 w-36 rounded-md" />
          <Skeleton className="h-8 w-36 rounded-md" />
        </div>
      </div>

      <div className="space-y-10">
        <section>
          <SectionHeadingSkeleton title="w-16" />
          <div className="space-y-2">
            <TicketRowSkeleton title="w-3/4" />
            <TicketRowSkeleton title="w-1/2" summary="w-2/3" />
            <TicketRowSkeleton title="w-2/3" summary="w-3/4" />
          </div>
        </section>
        <section>
          <SectionHeadingSkeleton title="w-28" />
          <div className="space-y-2">
            <TicketRowSkeleton title="w-3/5" summary="w-1/2" />
            <TicketRowSkeleton title="w-2/3" />
          </div>
        </section>
      </div>
    </div>
  )
}

export function TicketDetailSkeleton() {
  // Header order matches TicketDetailContent: chips, title, buttons, summary.
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]" aria-hidden>
      <div className="min-w-0 space-y-6">
        <header className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-[22px] w-24 rounded-full" />
            <Skeleton className="h-[22px] w-16 rounded-full" />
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
          <div className="space-y-2 px-5">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-5/6" />
            <Skeleton className="h-5 w-2/3" />
          </div>
        </div>

        {/* Question card */}
        <div className="rounded-xl border bg-card py-4 shadow-none">
          <div className="space-y-3 px-5">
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
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-5 w-32" />
            </div>
            <div className="space-y-1">
              <Skeleton className="h-4 w-24" />
              <div className="flex items-center gap-2 pt-0.5">
                <Skeleton className="size-8 rounded-full" />
                <div className="space-y-1">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-3.5 w-28" />
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-12" />
              <div className="flex gap-1.5">
                <Skeleton className="h-5 w-16 rounded-full" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
            </div>
          </div>
        </div>
        <div className="rounded-xl border bg-card py-4 shadow-none">
          <div className="space-y-2 px-4">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </div>
        </div>
      </aside>
    </div>
  )
}

export function SidebarSkeleton() {
  return (
    <div className="hidden w-64 shrink-0 flex-col border-r bg-sidebar p-2 md:flex" aria-hidden>
      {/* Logo */}
      <div className="flex items-center gap-2.5 p-2">
        <Skeleton className="size-8 shrink-0 rounded-lg" />
        <Skeleton className="h-7 w-28" />
      </div>
      {/* Nav */}
      <div className="mt-2 space-y-1 p-2">
        {["w-16", "w-14", "w-20", "w-24", "w-16"].map((w, i) => (
          <div key={i} className="flex h-8 items-center gap-2 px-2">
            <Skeleton className="size-4 shrink-0 rounded" />
            <Skeleton className={cn("h-4", w)} />
          </div>
        ))}
        <div className="space-y-1 py-1 pl-6">
          {["w-16", "w-24", "w-12", "w-10", "w-20", "w-16"].map((w, i) => (
            <div key={i} className="flex h-7 items-center px-2">
              <Skeleton className={cn("h-4", w)} />
            </div>
          ))}
        </div>
      </div>
      {/* Footer user */}
      <div className="mt-auto flex items-center gap-2 p-2">
        <Skeleton className="size-8 shrink-0 rounded-lg" />
        <div className="space-y-1">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-3.5 w-36" />
        </div>
      </div>
    </div>
  )
}
