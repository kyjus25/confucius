import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import { useQueryClient } from "@tanstack/react-query"
import {
  BlocksIcon,
  BotIcon,
  CalendarIcon,
  CheckIcon,
  HistoryIcon,
  HomeIcon,
  InboxIcon,
  Loader2Icon,
  MonitorIcon,
  MoonIcon,
  PaperclipIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  SunIcon,
  XIcon,
} from "lucide-react"
import { useTheme } from "next-themes"
import { agentName } from "@/lib/agents"
import { shortAge } from "@/lib/format"
import { queryKeys, useAgents, useCards, useSearchCards } from "@/lib/queries"
import {
  countActiveSearchFilters,
  EMPTY_SEARCH_FILTERS,
  hasActiveSearchFilters,
  type SearchFilterState,
} from "@/lib/search"
import { normalizeThemeMode, type ThemeMode } from "@/lib/theme"
import type { Agent, CardIntent, SearchAge, SearchHit } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { preloadCardDrawer, useCardDrawer } from "./card/card-drawer"
import { AgentAvatar, IntentBadge, UrgencyDot } from "./card/meta"

const SEARCH_DEBOUNCE_MS = 200

export const STATUS_FILTER_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "", label: "All statuses" },
  { value: "open", label: "Open" },
  { value: "responded", label: "Responded" },
  { value: "snoozed", label: "Snoozed" },
  { value: "done,resolved,dismissed,acknowledged,withdrawn", label: "Closed (all)" },
  { value: "done", label: "Done" },
  { value: "resolved", label: "Resolved" },
  { value: "dismissed", label: "Dismissed" },
  { value: "acknowledged", label: "Acknowledged" },
  { value: "withdrawn", label: "Withdrawn" },
]

export const INTENT_FILTER_OPTIONS: readonly { value: CardIntent | ""; label: string }[] = [
  { value: "", label: "All intents" },
  { value: "decide", label: "Decide" },
  { value: "act", label: "Act" },
  { value: "know", label: "Know" },
  { value: "track", label: "Track" },
  { value: "note", label: "Note" },
]

export const AGE_FILTER_OPTIONS: readonly { value: SearchAge; label: string }[] = [
  { value: "any", label: "Any age" },
  { value: "today", label: "Today (24h)" },
  { value: "week", label: "Past week" },
  { value: "month", label: "Past month" },
  { value: "stale", label: "Stale (>7d open)" },
]

const STATUS_CHIP_META: Record<string, { label: string; cls: string }> = {
  open: { label: "Open", cls: "border-primary/30 bg-primary/10 text-primary" },
  responded: { label: "Responded", cls: "border-success/30 bg-success/10 text-success" },
  snoozed: { label: "Snoozed", cls: "text-muted-foreground" },
  done: { label: "Done", cls: "border-success/20 bg-success/10 text-success" },
  resolved: { label: "Resolved", cls: "border-info/20 bg-info/10 text-info" },
  dismissed: { label: "Dismissed", cls: "bg-muted text-muted-foreground" },
  acknowledged: { label: "Acknowledged", cls: "bg-muted text-muted-foreground" },
  withdrawn: { label: "Withdrawn", cls: "bg-muted text-muted-foreground" },
}

export function getSearchStatusMeta(status: string): { label: string; cls: string } {
  const key = String(status || "").toLowerCase()
  return STATUS_CHIP_META[key] ?? { label: status ? String(status) : "Unknown", cls: "text-muted-foreground" }
}

const NAV_PAGES = [
  { to: "/", label: "Home", icon: HomeIcon, shortcut: "G H" },
  { to: "/inbox", label: "Inbox", icon: InboxIcon, shortcut: "G I" },
  { to: "/calendar", label: "Calendar", icon: CalendarIcon },
  { to: "/attachments", label: "Attachments", icon: PaperclipIcon },
  { to: "/history", label: "History", icon: HistoryIcon, shortcut: "G Y" },
  { to: "/agents", label: "Agents", icon: BotIcon },
  { to: "/components", label: "Component library", icon: BlocksIcon },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
] as const

export function filterNavPages(query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return NAV_PAGES
  return NAV_PAGES.filter((p) => p.label.toLowerCase().includes(q))
}

export const THEME_COMMAND_ITEMS: readonly {
  mode: ThemeMode
  label: string
  keywords: string[]
  icon: typeof SunIcon
}[] = [
  { mode: "light", label: "Light theme", keywords: ["light", "theme", "appearance"], icon: SunIcon },
  { mode: "dark", label: "Dark theme", keywords: ["dark", "theme", "appearance"], icon: MoonIcon },
  { mode: "system", label: "Auto theme", keywords: ["auto", "system", "theme", "appearance"], icon: MonitorIcon },
]

function filterThemeItems(query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return THEME_COMMAND_ITEMS
  return THEME_COMMAND_ITEMS.filter(
    (item) => item.label.toLowerCase().includes(q) || item.keywords.some((k) => k.includes(q)),
  )
}

function safeShortAge(iso: string | undefined): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return ""
  return shortAge(iso)
}

const CONTROL_CLS =
  "h-8 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-xs text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"

export function SearchFilterBar({
  filters,
  agents,
  open,
  onToggleOpen,
  onChange,
  onClear,
}: {
  filters: SearchFilterState
  agents: Pick<Agent, "id" | "name">[]
  open: boolean
  onToggleOpen: () => void
  onChange: (patch: Partial<SearchFilterState>) => void
  onClear: () => void
}) {
  const activeCount = countActiveSearchFilters(filters)
  const stopNavKeys = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape") e.stopPropagation()
  }

  return (
    <div
      data-slot="search-filter-bar"
      className="border-b bg-muted/20 px-3 py-2"
      onKeyDown={stopNavKeys}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggleOpen}
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors",
            open || activeCount > 0
              ? "border-foreground/20 bg-background text-foreground shadow-xs"
              : "border-transparent bg-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground",
          )}
        >
          <SlidersHorizontalIcon className="size-3.5" />
          <span>Filters</span>
          {activeCount > 0 && (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary/15 px-1 text-[10px] font-semibold text-primary tabular">
              {activeCount}
            </span>
          )}
        </button>

        {activeCount > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <XIcon className="size-3" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {open && (
        <div
          data-slot="search-filter-grid"
          className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3"
        >
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">Agent</span>
            <select
              aria-label="Filter by agent"
              value={filters.agent}
              onChange={(e) => onChange({ agent: e.target.value })}
              className={CONTROL_CLS}
            >
              <option value="">All agents</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">Intent</span>
            <select
              aria-label="Filter by intent"
              value={filters.intent}
              onChange={(e) => onChange({ intent: e.target.value as CardIntent | "" })}
              className={CONTROL_CLS}
            >
              {INTENT_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value || "all"} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">Status</span>
            <select
              aria-label="Filter by status"
              value={filters.status}
              onChange={(e) => onChange({ status: e.target.value })}
              className={CONTROL_CLS}
            >
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value || "all"} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">Age</span>
            <select
              aria-label="Filter by age"
              value={filters.age}
              onChange={(e) => onChange({ age: e.target.value as SearchAge })}
              className={CONTROL_CLS}
            >
              {AGE_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">From</span>
            <input
              type="date"
              aria-label="Created from date"
              value={filters.from}
              max={filters.to || undefined}
              onChange={(e) => onChange({ from: e.target.value })}
              className={CONTROL_CLS}
            />
          </label>

          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">To</span>
            <input
              type="date"
              aria-label="Created to date"
              value={filters.to}
              min={filters.from || undefined}
              onChange={(e) => onChange({ to: e.target.value })}
              className={CONTROL_CLS}
            />
          </label>
        </div>
      )}
    </div>
  )
}

export function SearchResultRow({ hit }: { hit: SearchHit }) {
  const { card, snippet } = hit
  const statusMeta = getSearchStatusMeta(card.status)
  const age = safeShortAge(card.created_at)

  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <UrgencyDot urgency={card.urgency} />
        <span className="min-w-0 flex-1 truncate font-medium text-foreground">{card.title}</span>
        {age && <span className="shrink-0 text-xs text-muted-foreground tabular">{age}</span>}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span className="inline-flex min-w-0 items-center gap-1">
          <AgentAvatar id={card.source_agent} className="size-4 text-[8px]" />
          <span className="truncate">{agentName(card.source_agent)}</span>
        </span>
        <IntentBadge intent={card.intent} />
        <Badge variant="outline" className={cn("font-normal", statusMeta.cls)}>
          {statusMeta.label}
        </Badge>
      </div>
      {snippet && <p className="line-clamp-2 text-xs text-muted-foreground">{snippet}</p>}
    </div>
  )
}

// Command palette: full-text card search with filters (GET /api/search) plus
// quick page, open-card, and theme navigation when the query and filters are empty.
export function CommandMenu({ initialOpen = false }: { initialOpen?: boolean }) {
  const [open, setOpen] = React.useState(initialOpen)
  const [filters, setFilters] = React.useState<SearchFilterState>(EMPTY_SEARCH_FILTERS)
  const [debouncedQuery, setDebouncedQuery] = React.useState("")
  const [filtersOpen, setFiltersOpen] = React.useState(false)

  const navigate = useNavigate()
  const qc = useQueryClient()
  const { data: cards = [] } = useCards()
  const { data: agents = [] } = useAgents()
  const { openCard } = useCardDrawer()
  const { theme, setTheme } = useTheme()
  const activeTheme = normalizeThemeMode(theme)

  React.useEffect(() => {
    if (open) preloadCardDrawer()
  }, [open])

  React.useEffect(() => {
    const trimmed = filters.q.trim()
    if (!trimmed) {
      setDebouncedQuery("")
      return
    }
    const id = window.setTimeout(() => setDebouncedQuery(trimmed), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(id)
  }, [filters.q])

  React.useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    const o = () => setOpen(true)
    window.addEventListener("keydown", h)
    window.addEventListener("confucius:command", o)
    return () => {
      window.removeEventListener("keydown", h)
      window.removeEventListener("confucius:command", o)
    }
  }, [])

  const hasFilters = hasActiveSearchFilters(filters)
  const hasQuery = filters.q.trim().length > 0
  const isSearchMode = hasQuery || hasFilters

  const searchParams = React.useMemo(
    () => ({ ...filters, q: debouncedQuery }),
    [filters, debouncedQuery],
  )
  const searchEnabled = open && isSearchMode && (debouncedQuery.length > 0 || hasFilters)
  const { data: searchData, isFetching: searchFetching, error: searchError } = useSearchCards(
    searchParams,
    searchEnabled,
  )

  const go = (to: string, params?: Record<string, string>) => {
    setOpen(false)
    navigate({ to, params } as never)
  }

  const openCardItem = (cardId: string, cardData?: SearchHit["card"]) => {
    if (cardData) qc.setQueryData(queryKeys.card(cardId), cardData)
    setOpen(false)
    requestAnimationFrame(() => openCard(cardId))
  }

  const updateFilters = (patch: Partial<SearchFilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }))
  }

  const clearFilters = () => {
    setFilters((prev) => ({ ...EMPTY_SEARCH_FILTERS, q: prev.q }))
  }

  const openCards = cards.filter((c) => c.status === "open" && c.intent !== "track" && c.intent !== "note")
  const results = searchData?.results ?? []
  const matchingPages = !hasFilters && hasQuery ? filterNavPages(filters.q) : []
  const matchingThemes = !hasFilters && hasQuery ? filterThemeItems(filters.q) : []
  const waitingForDebounce = hasQuery && filters.q.trim() !== debouncedQuery
  const isLoading = searchEnabled && (searchFetching || waitingForDebounce)
  const resultsHeading = searchData
    ? searchData.total > results.length
      ? `Results (${results.length} of ${searchData.total})`
      : `Results (${searchData.total})`
    : "Results"

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Search"
      description="Search cards or jump to a page"
      shouldFilter={!isSearchMode}
      className="max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-[calc(100%-1.5rem)] sm:max-w-2xl"
    >
      <CommandInput
        placeholder="Search cards or jump to a page..."
        value={filters.q}
        onValueChange={(v) => updateFilters({ q: v })}
        className="pr-8"
      />
      <SearchFilterBar
        filters={filters}
        agents={agents}
        open={filtersOpen}
        onToggleOpen={() => setFiltersOpen((v) => !v)}
        onChange={updateFilters}
        onClear={clearFilters}
      />
      <CommandList className="max-h-[min(420px,55dvh)]">
        {isSearchMode ? (
          <>
            {searchError ? (
              <div className="px-4 py-6 text-center text-sm text-destructive">
                {searchError instanceof Error ? searchError.message : "Search failed"}
              </div>
            ) : isLoading && results.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2Icon className="size-4 animate-spin" />
                <span>Searching...</span>
              </div>
            ) : results.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
                <span>No matching cards.</span>
                {hasFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="text-xs font-medium text-foreground underline underline-offset-4 hover:opacity-80"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <CommandGroup
                heading={
                  <span className="inline-flex items-center gap-1.5">
                    <span>{resultsHeading}</span>
                    {searchFetching && <Loader2Icon className="size-3 animate-spin" />}
                  </span>
                }
              >
                {results.map((hit) => (
                  <CommandItem
                    key={hit.card.id}
                    value={`card:${hit.card.id}`}
                    onSelect={() => openCardItem(hit.card.id, hit.card)}
                    className="flex-col items-stretch gap-1.5 py-2.5 [&_[data-slot=badge]_svg]:!size-3"
                  >
                    <SearchResultRow hit={hit} />
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {matchingPages.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup heading="Pages">
                  {matchingPages.map((p) => (
                    <CommandItem key={p.to} value={`page:${p.label}`} onSelect={() => go(p.to)}>
                      <p.icon />
                      {p.label}
                      {"shortcut" in p && p.shortcut && <CommandShortcut>{p.shortcut}</CommandShortcut>}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}

            {matchingThemes.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup heading="Theme">
                  {matchingThemes.map(({ mode, label, keywords, icon: Icon }) => (
                    <CommandItem
                      key={mode}
                      value={`theme:${mode}`}
                      keywords={keywords}
                      onSelect={() => {
                        setTheme(mode)
                        setOpen(false)
                      }}
                    >
                      <Icon />
                      <span>{label}</span>
                      {activeTheme === mode && <CheckIcon className="ml-auto size-4 text-primary" />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </>
        ) : (
          <>
            <CommandEmpty>Nothing matches.</CommandEmpty>
            <CommandGroup heading="Pages">
              {NAV_PAGES.map((p) => (
                <CommandItem key={p.to} onSelect={() => go(p.to)}>
                  <p.icon />
                  {p.label}
                  {"shortcut" in p && p.shortcut && <CommandShortcut>{p.shortcut}</CommandShortcut>}
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Open cards">
              {openCards.map((c) => (
                <CommandItem key={c.id} value={c.title} onSelect={() => openCardItem(c.id, c)}>
                  <UrgencyDot urgency={c.urgency} />
                  <span className="truncate">{c.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Theme">
              {THEME_COMMAND_ITEMS.map(({ mode, label, keywords, icon: Icon }) => (
                <CommandItem
                  key={mode}
                  value={label}
                  keywords={keywords}
                  onSelect={() => {
                    setTheme(mode)
                    setOpen(false)
                  }}
                >
                  <Icon />
                  <span>{label}</span>
                  {activeTheme === mode && <CheckIcon className="ml-auto size-4 text-primary" />}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  )
}

const shortcuts: [string, string[]][] = [
  ["Next / previous card", ["j", "k"]],
  ["Expand or collapse", ["e"]],
  ["Open full card", ["o"]],
  ["Pick option 1–9", ["1", "…", "9"]],
  ["Snooze until tomorrow", ["s"]],
  ["Dismiss (asks why)", ["x"]],
  ["Ask agent to check status", ["r"]],
  ["Search cards and pages", ["⌘", "K"]],
  ["Show shortcuts", ["?"]],
]

export function ShortcutsDialog({ initialOpen = false }: { initialOpen?: boolean }) {
  const [open, setOpen] = React.useState(initialOpen)
  React.useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest("input, textarea, select, [contenteditable]")) return
      if (e.key === "?") setOpen((o) => !o)
    }
    const o = () => setOpen(true)
    window.addEventListener("keydown", h)
    window.addEventListener("confucius:shortcuts", o)
    return () => {
      window.removeEventListener("keydown", h)
      window.removeEventListener("confucius:shortcuts", o)
    }
  }, [])
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Keyboard shortcuts</DialogDescription>
        </DialogHeader>
        <ul className="divide-y text-sm">
          {shortcuts.map(([label, keys]) => (
            <li key={label} className="flex items-center justify-between py-2">
              <span className="text-muted-foreground">{label}</span>
              <KbdGroup>
                {keys.map((k) => (k === "…" ? <span key={k} className="text-muted-foreground">–</span> : <Kbd key={k}>{k}</Kbd>))}
              </KbdGroup>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
