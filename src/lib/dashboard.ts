import { cardDateMs, parseDeadline } from "./format"
import { groupInbox, isClosed, isOpen } from "./selectors"
import type {
  Block,
  CalendarEvent,
  Card,
  ContentBlock,
  DashboardSpan,
  DashboardWidgetKind,
  Urgency,
} from "./types"

export const DASHBOARD_OVERVIEW_TAB_ID = "__overview__"
export const DASHBOARD_OVERVIEW_LABEL = "Work"

export interface ResolvedDashboardLayout {
  section?: string
  span: DashboardSpan
  widget: DashboardWidgetKind
  order?: number
  inferred: {
    span: boolean
    widget: boolean
  }
}

export interface DashboardTab {
  /** Stable tab key: DASHBOARD_OVERVIEW_TAB_ID for unsectioned Work,
   * or the lowercase normalized section key for named sections. */
  id: string
  /** Display label rendered in the tab bar. */
  label: string
  /** True only for the default unsectioned Work tab. */
  isOverview: boolean
  /** Cards in this tab, sorted by sortDashboardCards. */
  cards: Card[]
}

export interface DashboardTabsModel {
  /** True when at least one dashboard card declares a non-empty section. */
  hasSections: boolean
  /** Ordered tabs to render; empty sections never appear. */
  tabs: DashboardTab[]
  /** Default / fallback tab id (Work whenever unsectioned cards exist). */
  defaultTabId: string
}

export interface YourDayEventItem {
  event: CalendarEvent
  card: Card
}

export type YourDayModel =
  | {
      mode: "card"
      card: Card
    }
  | {
      mode: "summary"
      events: YourDayEventItem[]
      dueToday: Card[]
      decisionsToday: Card[]
      staleTodayCard?: Card
    }

/** Local calendar date key YYYY-MM-DD (avoids UTC day-shift bugs). */
export function localDateKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

function visibleBlocksOf(components: readonly Block[]): ContentBlock[] {
  return components.filter((b): b is ContentBlock => b.type !== "accordion")
}

function countStats(blocks: readonly ContentBlock[]): number {
  let count = 0
  for (const b of blocks) {
    if (b.type === "metric") count += 1
    else if (b.type === "stat_row" && Array.isArray(b.stats)) count += b.stats.length
  }
  return count
}

function inferWidgetKind(blocks: readonly ContentBlock[]): DashboardWidgetKind {
  if (blocks.some((b) => b.type === "chart")) return "chart"

  const firstTimelineOrAgenda = blocks.find((b) => b.type === "timeline" || b.type === "agenda")
  if (firstTimelineOrAgenda) {
    return firstTimelineOrAgenda.type === "agenda" ? "agenda" : "timeline"
  }

  const hasStat = blocks.some((b) => b.type === "metric" || b.type === "stat_row")
  const hasHeavierList = blocks.some(
    (b) => b.type === "checklist" || b.type === "calendar" || b.type === "table" || b.type === "results",
  )
  if (hasStat && !hasHeavierList) return "stat"

  return "standard"
}

function inferSpan(widget: DashboardWidgetKind, blocks: readonly ContentBlock[]): DashboardSpan {
  if (widget === "chart") {
    const chartBlock = blocks.find((b): b is Extract<ContentBlock, { type: "chart" }> => b.type === "chart")
    const hasPairedStats = blocks.some((b) => b.type === "stat_row" || b.type === "metric")
    const dataLen = Array.isArray(chartBlock?.data) ? chartBlock.data.length : 0
    if (hasPairedStats || dataLen >= 10) return "full"
    return "two-thirds"
  }

  if (widget === "stat") {
    const statCount = countStats(blocks)
    return statCount >= 3 ? "half" : "third"
  }

  if (widget === "timeline" || widget === "agenda") {
    return "half"
  }

  // Standard cards: compact single progress/countdown fits a third; everything else gets half.
  const faceBlocks = blocks.filter(
    (b) =>
      b.type === "progress" ||
      b.type === "countdown" ||
      b.type === "checklist" ||
      b.type === "calendar" ||
      b.type === "map" ||
      b.type === "stat_row" ||
      b.type === "metric" ||
      b.type === "callout" ||
      b.type === "badge_row",
  )
  if (faceBlocks.length === 1 && (faceBlocks[0].type === "progress" || faceBlocks[0].type === "countdown")) {
    return "third"
  }
  return "half"
}

/** Normalize an optional dashboard.section string. Empty strings and the
 * reserved default labels "Work" / legacy "Overview" (case-insensitive) map to undefined so
 * they land in the default Work view without duplicating tabs. */
export function normalizeDashboardSection(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const lower = trimmed.toLowerCase()
  if (lower === DASHBOARD_OVERVIEW_LABEL.toLowerCase() || lower === "overview") return undefined
  return trimmed
}

/** Resolve a track card's Dashboard presentation. Explicit card.dashboard fields
 * always win; omitted span/widget values are inferred from card.components so
 * existing cards look great with zero live data migration. */
export function resolveDashboardLayout(card: Pick<Card, "components" | "dashboard">): ResolvedDashboardLayout {
  const blocks = visibleBlocksOf(card.components ?? [])
  const section = normalizeDashboardSection(card.dashboard?.section)
  const explicitWidget = card.dashboard?.widget
  const explicitSpan = card.dashboard?.span

  const widget = explicitWidget ?? inferWidgetKind(blocks)
  const span = explicitSpan ?? inferSpan(widget, blocks)

  return {
    ...(section !== undefined ? { section } : {}),
    span,
    widget,
    order: card.dashboard?.order,
    inferred: {
      span: explicitSpan === undefined,
      widget: explicitWidget === undefined,
    },
  }
}

/** Responsive grid column span classes for the 6-column desktop Dashboard grid.
 * Collapses to single column on mobile (< md) with zero horizontal overflow. */
export function dashboardSpanClass(span: DashboardSpan): string {
  switch (span) {
    case "full":
      return "md:col-span-6"
    case "two-thirds":
      return "md:col-span-6 lg:col-span-4"
    case "half":
      return "md:col-span-3"
    case "third":
      return "md:col-span-3 lg:col-span-2"
  }
}

/** Sort Dashboard track cards: explicit dashboard.order first (ascending),
 * then dated cards (nearest date first), then undated cards (most recently updated first). */
export function sortDashboardCards(cards: readonly Card[], now = Date.now()): Card[] {
  return [...cards].sort((a, b) => {
    const oa = a.dashboard?.order
    const ob = b.dashboard?.order
    if (oa !== undefined && ob !== undefined && oa !== ob) return oa - ob
    if (oa !== undefined && ob === undefined) return -1
    if (oa === undefined && ob !== undefined) return 1

    const da = cardDateMs(a, now)
    const db = cardDateMs(b, now)
    if (da === null && db === null) return +new Date(b.updated_at) - +new Date(a.updated_at)
    if (da === null) return 1
    if (db === null) return -1
    return da - db
  })
}

/** True when an explicit dedupe_key="today" track card actually represents today.
 * Uses explicit deadline date if set, and requires updated_at to be on today's local date. */
export function isTodayCardFresh(card: Pick<Card, "updated_at" | "deadline">, now = Date.now()): boolean {
  const todayKey = localDateKey(new Date(now))
  if (card.deadline) {
    const dl = parseDeadline(card.deadline)
    if (Number.isNaN(dl.getTime()) || localDateKey(dl) !== todayKey) return false
  }
  const updated = new Date(card.updated_at)
  if (Number.isNaN(updated.getTime())) return false
  return localDateKey(updated) === todayKey
}

const URGENCY_RANK: Record<Urgency, number> = { urgent: 0, today: 1, normal: 2 }

/** Select or synthesize "Your day" strictly for today:
 * - Only an open track card with dedupe_key === "today" qualifies (never tags "life").
 * - If that card is fresh (dated/updated today), render it as the Your day card.
 * - Otherwise (no today card, or it is stale), synthesize Your day from real today data:
 *   calendar events overlapping today, open cards due today, and urgent/today decisions.
 * - Future items (e.g. next year's concerts) never appear in Your day. */
export function buildYourDay(cards: readonly Card[], now = Date.now()): YourDayModel {
  const todayKey = localDateKey(new Date(now))
  const todayCandidates = cards
    .filter((c) => c.intent === "track" && c.status === "open" && c.dedupe_key === "today")
    .sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at))

  const explicitToday = todayCandidates[0]
  if (explicitToday && isTodayCardFresh(explicitToday, now)) {
    return { mode: "card", card: explicitToday }
  }

  // Gather calendar events strictly overlapping today on non-terminal cards.
  const events: YourDayEventItem[] = []
  for (const card of cards) {
    if (isClosed(card)) continue
    for (const event of card.events ?? []) {
      const start = parseDeadline(event.start_at)
      if (Number.isNaN(start.getTime())) continue
      const startKey = localDateKey(start)
      const end = event.end_at ? parseDeadline(event.end_at) : start
      const endKey = Number.isNaN(end.getTime()) ? startKey : localDateKey(end)
      if (startKey <= todayKey && todayKey <= endKey) {
        events.push({ event, card })
      }
    }
  }
  events.sort((a, b) => parseDeadline(a.event.start_at).getTime() - parseDeadline(b.event.start_at).getTime())

  // Open cards whose deadline is today (never future deadlines).
  const dueToday = cards
    .filter((c) => {
      if (c === explicitToday) return false
      if (!isOpen(c, now) || !c.deadline) return false
      const dl = parseDeadline(c.deadline)
      return !Number.isNaN(dl.getTime()) && localDateKey(dl) === todayKey
    })
    .sort((a, b) => {
      const u = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency]
      if (u !== 0) return u
      return parseDeadline(a.deadline!).getTime() - parseDeadline(b.deadline!).getTime()
    })

  const dueIds = new Set(dueToday.map((c) => c.id))
  const decisionsToday = groupInbox(cards as Card[], now).today.filter((c) => !dueIds.has(c.id))

  return {
    mode: "summary",
    events,
    dueToday,
    decisionsToday,
    staleTodayCard: explicitToday,
  }
}

/** Return the open track cards for the Dashboard section (excluding the dedupe_key="today" slot). */
export function selectDashboardCards(cards: readonly Card[], now = Date.now()): Card[] {
  const trackCards = cards.filter((c) => c.intent === "track" && c.status === "open" && c.dedupe_key !== "today")
  return sortDashboardCards(trackCards, now)
}

/** Group dashboard track cards into Work (unsectioned) plus named section tabs.
 * - When no card declares dashboard.section, hasSections is false and all cards stay in Work.
 * - Empty sections never appear (tabs are derived directly from present cards).
 * - Named sections are ordered deterministically by minimum card dashboard.order
 *   (sections with explicit order before unordered sections), then alphabetically by name.
 * - Cards inside each tab keep sortDashboardCards ordering. */
export function groupDashboardSections(cards: readonly Card[], now = Date.now()): DashboardTabsModel {
  const sorted = sortDashboardCards(cards, now)
  const overviewCards: Card[] = []
  const bySection = new Map<
    string,
    { id: string; label: string; cards: Card[]; minOrder: number | null }
  >()

  for (const card of sorted) {
    const section = normalizeDashboardSection(card.dashboard?.section)
    if (!section) {
      overviewCards.push(card)
      continue
    }
    const key = section.toLowerCase()
    const order = card.dashboard?.order
    const existing = bySection.get(key)
    if (existing) {
      existing.cards.push(card)
      if (order !== undefined && (existing.minOrder === null || order < existing.minOrder)) {
        existing.minOrder = order
      }
    } else {
      bySection.set(key, {
        id: key,
        label: section,
        cards: [card],
        minOrder: order ?? null,
      })
    }
  }

  if (bySection.size === 0) {
    return {
      hasSections: false,
      tabs: [
        {
          id: DASHBOARD_OVERVIEW_TAB_ID,
          label: DASHBOARD_OVERVIEW_LABEL,
          isOverview: true,
          cards: sorted,
        },
      ],
      defaultTabId: DASHBOARD_OVERVIEW_TAB_ID,
    }
  }

  const orderedSections = [...bySection.values()].sort((a, b) => {
    if (a.minOrder !== null && b.minOrder !== null && a.minOrder !== b.minOrder) {
      return a.minOrder - b.minOrder
    }
    if (a.minOrder !== null && b.minOrder === null) return -1
    if (a.minOrder === null && b.minOrder !== null) return 1
    const byName = a.label.localeCompare(b.label, "en", { sensitivity: "base" })
    if (byName !== 0) return byName
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

  const tabs: DashboardTab[] = []
  if (overviewCards.length > 0) {
    tabs.push({
      id: DASHBOARD_OVERVIEW_TAB_ID,
      label: DASHBOARD_OVERVIEW_LABEL,
      isOverview: true,
      cards: overviewCards,
    })
  }
  for (const sec of orderedSections) {
    tabs.push({
      id: sec.id,
      label: sec.label,
      isOverview: false,
      cards: sec.cards,
    })
  }

  return {
    hasSections: true,
    tabs,
    defaultTabId: tabs[0].id,
  }
}

/** Resolve the active dashboard tab from a selected tab id or label (e.g. URL ?tab=Money).
 * Falls back to model.defaultTabId (Work when unsectioned cards exist) if the selected
 * section is absent or disappeared after a live update. */
export function resolveActiveDashboardTab(
  model: DashboardTabsModel,
  selected: string | undefined | null,
): DashboardTab {
  if (!model.hasSections || !selected) {
    return model.tabs[0]
  }
  const normalized = selected.trim().toLowerCase()
  if (!normalized || normalized === DASHBOARD_OVERVIEW_TAB_ID || normalized === DASHBOARD_OVERVIEW_LABEL.toLowerCase()) {
    return model.tabs.find((t) => t.isOverview) ?? model.tabs[0]
  }
  return model.tabs.find((t) => t.id === normalized || t.label.toLowerCase() === normalized) ?? model.tabs[0]
}
