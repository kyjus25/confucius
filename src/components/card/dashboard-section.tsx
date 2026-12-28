import * as React from "react"
import type { Card } from "@/lib/types"
import {
  dashboardSpanClass,
  groupDashboardSections,
  resolveActiveDashboardTab,
  resolveDashboardLayout,
  type DashboardTab,
  type DashboardTabsModel,
} from "@/lib/dashboard"
import { SectionHeading } from "@/components/page"
import { DashboardCard } from "@/components/card/dashboard-card"
import { DashboardCardSkeleton } from "@/components/skeletons"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

function DashboardGrid({
  cards,
  onOpenCard,
}: {
  cards: readonly Card[]
  onOpenCard: (cardId: string) => void
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-6">
      {cards.map((c) => {
        const layout = resolveDashboardLayout(c)
        return (
          <div key={c.id} className={dashboardSpanClass(layout.span)}>
            <DashboardCard card={c} layout={layout} onOpen={() => onOpenCard(c.id)} />
          </div>
        )
      })}
    </div>
  )
}

export function DashboardSection({
  cards,
  model: providedModel,
  isPending = false,
  selectedTab,
  onSelectTab,
  onOpenCard,
}: {
  cards: readonly Card[]
  model?: DashboardTabsModel
  isPending?: boolean
  selectedTab?: string
  onSelectTab?: (tab: DashboardTab) => void
  onOpenCard: (cardId: string) => void
}) {
  const model = React.useMemo(
    () => providedModel ?? groupDashboardSections(cards),
    [providedModel, cards],
  )
  const activeTab = resolveActiveDashboardTab(model, selectedTab)

  return (
    <section className="mt-8 min-w-0">
      <SectionHeading title="Dashboard" count={isPending ? undefined : cards.length} />

      {isPending ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-6">
          <DashboardCardSkeleton className="md:col-span-6" lines={4} />
          <DashboardCardSkeleton className="md:col-span-6 lg:col-span-4" lines={4} />
          <DashboardCardSkeleton className="md:col-span-3 lg:col-span-2" lines={3} />
          <DashboardCardSkeleton className="md:col-span-3" lines={3} />
          <DashboardCardSkeleton className="md:col-span-3" lines={3} />
        </div>
      ) : cards.length === 0 ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-6">
          <p className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground md:col-span-6">
            No dashboard cards yet. Agents keep standing summaries here by pushing intent &quot;track&quot; cards.
          </p>
        </div>
      ) : model.hasSections && activeTab ? (
        <>
          {model.unsectioned.length > 0 ? (
            <div className="mb-4">
              <DashboardGrid cards={model.unsectioned} onOpenCard={onOpenCard} />
            </div>
          ) : null}
        <Tabs
          value={activeTab.id}
          onValueChange={(nextId) => {
            const target = model.tabs.find((t) => t.id === nextId)
            if (target) onSelectTab?.(target)
          }}
          className="gap-4"
        >
          <div className="min-w-0 border-b border-border/70">
            <TabsList
              variant="line"
              aria-label="Dashboard sections"
              className="flex h-9 w-full max-w-full justify-start gap-4 overflow-x-auto p-0 sm:gap-5"
            >
              {model.tabs.map((tab) => (
                <TabsTrigger
                  key={tab.id}
                  value={tab.id}
                  data-dashboard-tab={tab.id}
                  className="group/tab flex-none shrink-0 rounded-none px-0 text-[13px] outline-none focus-visible:border-transparent focus-visible:text-foreground focus-visible:ring-0 focus-visible:ring-transparent focus-visible:outline-0 focus-visible:outline-none focus-visible:outline-transparent focus-visible:after:opacity-50 group-data-[orientation=horizontal]/tabs:after:bottom-0"
                >
                  <span className="group-focus-visible/tab:underline group-focus-visible/tab:decoration-foreground/50 group-focus-visible/tab:underline-offset-4">
                    {tab.label}
                  </span>
                  <span className="rounded-full bg-muted px-1.5 py-px text-[11px] font-medium text-muted-foreground tabular">
                    {tab.cards.length}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <TabsContent key={activeTab.id} value={activeTab.id}>
            <DashboardGrid cards={activeTab.cards} onOpenCard={onOpenCard} />
          </TabsContent>
        </Tabs>
        </>
      ) : (
        <DashboardGrid cards={model.unsectioned} onOpenCard={onOpenCard} />
      )}
    </section>
  )
}
