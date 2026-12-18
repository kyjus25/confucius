import { cn } from "@/lib/utils"

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden>
      <rect width="32" height="32" rx="9" className="fill-foreground dark:fill-sidebar-accent" />
      <path d="M8.5 20a7.5 7.5 0 0 1 15 0" className="fill-primary" />
      <path d="M5.5 22.5h21" strokeWidth="2" strokeLinecap="round" className="stroke-background dark:stroke-foreground" />
    </svg>
  )
}
