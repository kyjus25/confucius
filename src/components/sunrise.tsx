import { cn } from "@/lib/utils"

// The one bold element: the sun rises from the bottom edge of the ticket as today's tickets clear.
// progress 0 → sun peeking at the bottom edge; 1 → fully risen (inbox zero).
export function Sunrise({ progress, className }: { progress: number; className?: string }) {
  const p = Math.max(0, Math.min(1, progress))
  const horizon = 120
  const r = 34
  const cy = horizon + r - 8 - p * (r + 42)
  return (
    <svg viewBox="0 0 400 120" preserveAspectRatio="xMidYMax slice" className={cn("h-full w-full", className)} aria-hidden>
      <defs>
        <radialGradient id="sun-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="mtn-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--chart-3)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--chart-3)" stopOpacity="0.08" />
        </linearGradient>
        <linearGradient id="mtn-near" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--chart-2)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--chart-2)" stopOpacity="0.08" />
        </linearGradient>
        <clipPath id="above-horizon">
          <rect x="0" y="0" width="400" height={horizon} />
        </clipPath>
      </defs>
      <g clipPath="url(#above-horizon)">
        <circle cx="272" cy={cy} r={r * 2.6} fill="url(#sun-glow)" style={{ transition: "cy 1.2s cubic-bezier(.2,.8,.2,1)" }} />
        <circle cx="272" cy={cy} r={r} fill="var(--primary)" style={{ transition: "cy 1.2s cubic-bezier(.2,.8,.2,1)" }} />
      </g>
      <path d="M0 120 L0 94 C40 82 70 66 108 72 C140 77 160 54 196 52 C232 50 250 78 290 76 C330 74 360 60 400 68 L400 120 Z" fill="url(#mtn-far)" />
      <path d="M0 120 L0 106 C50 98 80 86 130 94 C170 100 200 84 240 92 C290 102 330 88 400 98 L400 120 Z" fill="url(#mtn-near)" />
    </svg>
  )
}
