import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import { BlocksIcon, BotIcon, CalendarIcon, HistoryIcon, HomeIcon, InboxIcon, MoonIcon, PaperclipIcon, SettingsIcon, SunIcon } from "lucide-react"
import { useTheme } from "next-themes"
import { useTickets } from "@/lib/queries"
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from "@/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { UrgencyDot } from "./ticket/meta"

// Navigation-only palette. Per PRD §5.12 the UI does not search ticket content -
// it jumps between pages and open tickets by title.
export function CommandMenu() {
  const [open, setOpen] = React.useState(false)
  const navigate = useNavigate()
  const { data: tickets = [] } = useTickets()
  const { setTheme, resolvedTheme } = useTheme()

  React.useEffect(() => {
    let gAt = 0
    const h = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
        return
      }
      const t = e.target as HTMLElement
      if (t.closest("input, textarea, select, [contenteditable], [role='dialog']")) return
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
    const o = () => setOpen(true)
    window.addEventListener("keydown", h)
    window.addEventListener("confucius:command", o)
    return () => {
      window.removeEventListener("keydown", h)
      window.removeEventListener("confucius:command", o)
    }
  }, [navigate])

  const go = (to: string, params?: Record<string, string>) => {
    setOpen(false)
    navigate({ to, params } as never)
  }
  const open_ = tickets.filter((c) => c.status === "open" && c.kind !== "dashboard")

  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Go to" description="Go to a page or ticket">
      <CommandInput placeholder="Go to a page or open ticket…" />
      <CommandList>
        <CommandEmpty>Nothing matches.</CommandEmpty>
        <CommandGroup heading="Pages">
          <CommandItem onSelect={() => go("/")}><HomeIcon />Home<CommandShortcut>G H</CommandShortcut></CommandItem>
          <CommandItem onSelect={() => go("/inbox")}><InboxIcon />Inbox<CommandShortcut>G I</CommandShortcut></CommandItem>
          <CommandItem onSelect={() => go("/calendar")}><CalendarIcon />Calendar</CommandItem>
          <CommandItem onSelect={() => go("/attachments")}><PaperclipIcon />Attachments</CommandItem>
          <CommandItem onSelect={() => go("/history")}><HistoryIcon />History<CommandShortcut>G Y</CommandShortcut></CommandItem>
          <CommandItem onSelect={() => go("/agents")}><BotIcon />Agents & delivery</CommandItem>
          <CommandItem onSelect={() => go("/components")}><BlocksIcon />Component library</CommandItem>
          <CommandItem onSelect={() => go("/settings")}><SettingsIcon />Settings</CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Open tickets">
          {open_.map((c) => (
            <CommandItem key={c.id} value={c.title} onSelect={() => go("/tickets/$ticketId", { ticketId: c.id })}>
              <UrgencyDot urgency={c.urgency} />
              <span className="truncate">{c.title}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Theme">
          <CommandItem onSelect={() => { setTheme(resolvedTheme === "dark" ? "light" : "dark"); setOpen(false) }}>
            {resolvedTheme === "dark" ? <SunIcon /> : <MoonIcon />}
            Switch to {resolvedTheme === "dark" ? "light" : "dark"}
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}

const shortcuts: [string, string[]][] = [
  ["Next / previous ticket", ["j", "k"]],
  ["Expand or collapse", ["e"]],
  ["Open full ticket", ["o"]],
  ["Pick option 1–9", ["1", "…", "9"]],
  ["Snooze until tomorrow", ["s"]],
  ["Dismiss (asks why)", ["x"]],
  ["Ask agent to check status", ["r"]],
  ["Go to…", ["⌘", "K"]],
  ["Show shortcuts", ["?"]],
]

export function ShortcutsDialog() {
  const [open, setOpen] = React.useState(false)
  React.useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest("input, textarea, [contenteditable]")) return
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
