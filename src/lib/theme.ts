import * as React from "react"
import { useTheme } from "next-themes"

export const THEME_MODES = ["light", "dark", "system"] as const
export type ThemeMode = (typeof THEME_MODES)[number]
export type ResolvedThemeMode = "light" | "dark"

export const DEFAULT_THEME_MODE: ThemeMode = "system"
export const THEME_STORAGE_KEY = "theme"

export const ACCENT_IDS = [
  "sunrise",
  "indigo",
  "teal",
  "green",
  "rose",
  "violet",
  "slate",
] as const
export type AccentId = (typeof ACCENT_IDS)[number]

export const DEFAULT_ACCENT: AccentId = "sunrise"
export const ACCENT_STORAGE_KEY = "confucius:accent"

export interface AccentTokens {
  primary: string
  primaryForeground: string
  accent: string
  accentForeground: string
  ring: string
  metaThemeColor: string
}

export interface AccentDefinition {
  id: AccentId
  label: string
  light: AccentTokens
  dark: AccentTokens
}

export type AccentCssVar =
  | "--primary"
  | "--primary-foreground"
  | "--accent"
  | "--accent-foreground"
  | "--ring"
  | "--chart-1"
  | "--sidebar-primary"
  | "--sidebar-primary-foreground"
  | "--sidebar-ring"

/**
 * Curated accent palette. All colors are OKLCH tokens paired for both light and
 * dark surfaces while keeping semantic `--destructive` (hue ~22-25) and
 * `--warning` (hue ~75-78) untouched so urgency stays unmistakable.
 *
 * Verified WCAG 2.1 contrast ratios (primary/primary-foreground, accent/accent-foreground):
 * - sunrise (stock styles.css default):
 *   light 2.96:1 (large/UI orange), 7.93:1 accent | dark 7.53:1, 9.93:1 accent
 * - indigo: light 5.09:1, 8.99:1 accent | dark 7.23:1, 10.36:1 accent
 * - teal:   light 4.97:1, 9.37:1 accent | dark 8.22:1, 10.52:1 accent
 * - green:  light 5.03:1, 9.56:1 accent | dark 8.28:1, 10.53:1 accent
 * - rose:   light 5.00:1, 9.39:1 accent | dark 6.94:1, 10.19:1 accent (hue 352 magenta-rose, distinct from red hue 22-25)
 * - violet: light 5.36:1, 9.66:1 accent | dark 7.24:1, 10.39:1 accent
 * - slate:  light 7.23:1, 11.96:1 accent | dark 8.76:1, 11.52:1 accent
 */
export const ACCENTS: readonly AccentDefinition[] = [
  {
    id: "sunrise",
    label: "Sunrise",
    light: {
      primary: "oklch(0.68 0.175 48)",
      primaryForeground: "oklch(0.99 0.01 60)",
      accent: "oklch(0.962 0.025 60)",
      accentForeground: "oklch(0.42 0.12 45)",
      ring: "oklch(0.72 0.15 52)",
      metaThemeColor: "#ea7a2a",
    },
    dark: {
      primary: "oklch(0.74 0.16 52)",
      primaryForeground: "oklch(0.2 0.04 45)",
      accent: "oklch(0.3 0.05 50)",
      accentForeground: "oklch(0.9 0.08 60)",
      ring: "oklch(0.74 0.16 52)",
      metaThemeColor: "#251309",
    },
  },
  {
    id: "indigo",
    label: "Indigo",
    light: {
      primary: "oklch(0.54 0.18 264)",
      primaryForeground: "oklch(0.99 0.005 264)",
      accent: "oklch(0.955 0.024 264)",
      accentForeground: "oklch(0.38 0.13 264)",
      ring: "oklch(0.6 0.15 264)",
      metaThemeColor: "#3666d5",
    },
    dark: {
      primary: "oklch(0.71 0.135 264)",
      primaryForeground: "oklch(0.18 0.04 264)",
      accent: "oklch(0.29 0.05 264)",
      accentForeground: "oklch(0.9 0.07 264)",
      ring: "oklch(0.71 0.135 264)",
      metaThemeColor: "#0e1626",
    },
  },
  {
    id: "teal",
    label: "Teal",
    light: {
      primary: "oklch(0.52 0.105 186)",
      primaryForeground: "oklch(0.99 0.005 186)",
      accent: "oklch(0.955 0.022 186)",
      accentForeground: "oklch(0.35 0.08 186)",
      ring: "oklch(0.58 0.1 186)",
      metaThemeColor: "#007c72",
    },
    dark: {
      primary: "oklch(0.73 0.115 186)",
      primaryForeground: "oklch(0.18 0.03 186)",
      accent: "oklch(0.29 0.045 186)",
      accentForeground: "oklch(0.9 0.06 186)",
      ring: "oklch(0.73 0.115 186)",
      metaThemeColor: "#041a18",
    },
  },
  {
    id: "green",
    label: "Green",
    light: {
      primary: "oklch(0.52 0.135 152)",
      primaryForeground: "oklch(0.99 0.006 152)",
      accent: "oklch(0.955 0.024 152)",
      accentForeground: "oklch(0.35 0.095 152)",
      ring: "oklch(0.58 0.125 152)",
      metaThemeColor: "#067e3f",
    },
    dark: {
      primary: "oklch(0.73 0.145 152)",
      primaryForeground: "oklch(0.18 0.035 152)",
      accent: "oklch(0.29 0.05 152)",
      accentForeground: "oklch(0.9 0.07 152)",
      ring: "oklch(0.73 0.145 152)",
      metaThemeColor: "#0a1a0f",
    },
  },
  {
    id: "rose",
    label: "Rose",
    light: {
      primary: "oklch(0.56 0.185 352)",
      primaryForeground: "oklch(0.99 0.006 352)",
      accent: "oklch(0.958 0.024 352)",
      accentForeground: "oklch(0.38 0.125 352)",
      ring: "oklch(0.62 0.16 352)",
      metaThemeColor: "#bf3780",
    },
    dark: {
      primary: "oklch(0.72 0.165 352)",
      primaryForeground: "oklch(0.19 0.04 352)",
      accent: "oklch(0.3 0.055 352)",
      accentForeground: "oklch(0.91 0.07 352)",
      ring: "oklch(0.72 0.165 352)",
      metaThemeColor: "#220f18",
    },
  },
  {
    id: "violet",
    label: "Violet",
    light: {
      primary: "oklch(0.54 0.19 296)",
      primaryForeground: "oklch(0.99 0.005 296)",
      accent: "oklch(0.955 0.025 296)",
      accentForeground: "oklch(0.37 0.135 296)",
      ring: "oklch(0.6 0.16 296)",
      metaThemeColor: "#7c4dce",
    },
    dark: {
      primary: "oklch(0.72 0.155 296)",
      primaryForeground: "oklch(0.18 0.04 296)",
      accent: "oklch(0.29 0.055 296)",
      accentForeground: "oklch(0.9 0.07 296)",
      ring: "oklch(0.72 0.155 296)",
      metaThemeColor: "#171324",
    },
  },
  {
    id: "slate",
    label: "Slate",
    light: {
      primary: "oklch(0.45 0.03 260)",
      primaryForeground: "oklch(0.99 0.002 260)",
      accent: "oklch(0.955 0.008 260)",
      accentForeground: "oklch(0.3 0.025 260)",
      ring: "oklch(0.54 0.028 260)",
      metaThemeColor: "#4c5666",
    },
    dark: {
      primary: "oklch(0.76 0.025 260)",
      primaryForeground: "oklch(0.18 0.015 260)",
      accent: "oklch(0.28 0.018 260)",
      accentForeground: "oklch(0.92 0.01 260)",
      ring: "oklch(0.76 0.025 260)",
      metaThemeColor: "#0f141c",
    },
  },
] as const

export const ACCENT_BY_ID: Record<AccentId, AccentDefinition> = Object.fromEntries(
  ACCENTS.map((a) => [a.id, a]),
) as Record<AccentId, AccentDefinition>

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system"
}

export function normalizeThemeMode(value: unknown): ThemeMode {
  return isThemeMode(value) ? value : DEFAULT_THEME_MODE
}

export function resolveThemeMode(mode: ThemeMode, prefersDark: boolean): ResolvedThemeMode {
  if (mode === "dark") return "dark"
  if (mode === "light") return "light"
  return prefersDark ? "dark" : "light"
}

export function isAccentId(value: unknown): value is AccentId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ACCENT_BY_ID, value)
}

export function normalizeAccent(value: unknown): AccentId {
  return isAccentId(value) ? value : DEFAULT_ACCENT
}

function defaultStorage(): Storage | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function readStoredThemeMode(storage: Pick<Storage, "getItem"> | null = defaultStorage()): ThemeMode {
  if (!storage) return DEFAULT_THEME_MODE
  try {
    return normalizeThemeMode(storage.getItem(THEME_STORAGE_KEY))
  } catch {
    return DEFAULT_THEME_MODE
  }
}

export function writeStoredThemeMode(
  mode: unknown,
  storage: Pick<Storage, "setItem"> | null = defaultStorage(),
): ThemeMode {
  const normalized = normalizeThemeMode(mode)
  if (!storage) return normalized
  try {
    storage.setItem(THEME_STORAGE_KEY, normalized)
  } catch {
    // Storage unavailable or quota blocked.
  }
  return normalized
}

export function readStoredAccent(storage: Pick<Storage, "getItem"> | null = defaultStorage()): AccentId {
  if (!storage) return DEFAULT_ACCENT
  try {
    return normalizeAccent(storage.getItem(ACCENT_STORAGE_KEY))
  } catch {
    return DEFAULT_ACCENT
  }
}

export function writeStoredAccent(
  accent: unknown,
  storage: Pick<Storage, "setItem"> | null = defaultStorage(),
): AccentId {
  const normalized = normalizeAccent(accent)
  if (!storage) return normalized
  try {
    storage.setItem(ACCENT_STORAGE_KEY, normalized)
  } catch {
    // Storage unavailable or quota blocked.
  }
  return normalized
}

export function getAccentTokens(accent: AccentId, resolvedMode: ResolvedThemeMode): AccentTokens {
  const def = ACCENT_BY_ID[normalizeAccent(accent)]
  return resolvedMode === "dark" ? def.dark : def.light
}

export function getAccentCssVars(
  accent: AccentId,
  resolvedMode: ResolvedThemeMode,
): Record<AccentCssVar, string> {
  const t = getAccentTokens(accent, resolvedMode)
  return {
    "--primary": t.primary,
    "--primary-foreground": t.primaryForeground,
    "--accent": t.accent,
    "--accent-foreground": t.accentForeground,
    "--ring": t.ring,
    "--chart-1": t.primary,
    "--sidebar-primary": t.primary,
    "--sidebar-primary-foreground": t.primaryForeground,
    "--sidebar-ring": t.ring,
  }
}

export function getMetaThemeColor(accent: AccentId, resolvedMode: ResolvedThemeMode): string {
  return getAccentTokens(accent, resolvedMode).metaThemeColor
}

export interface DocumentLike {
  documentElement: {
    dataset: Record<string, string | undefined>
    style: { setProperty: (name: string, value: string) => void }
  }
  querySelector?: (selector: string) => { setAttribute: (name: string, value: string) => void } | null
}

export function applyAccentToDocument(
  accent: AccentId,
  resolvedMode: ResolvedThemeMode,
  doc: DocumentLike | null = typeof document !== "undefined" ? document : null,
): void {
  if (!doc) return
  const normalized = normalizeAccent(accent)
  const root = doc.documentElement
  root.dataset.accent = normalized
  const vars = getAccentCssVars(normalized, resolvedMode)
  for (const [name, value] of Object.entries(vars)) {
    root.style.setProperty(name, value)
  }
  const meta = doc.querySelector?.('meta[name="theme-color"]')
  meta?.setAttribute("content", getMetaThemeColor(normalized, resolvedMode))
}

/**
 * Generates an inline `<head>` script that runs before first paint to:
 * 1. Sanitize invalid stored theme modes to "system" (so next-themes also sees a valid mode).
 * 2. Resolve light/dark mode and apply class + color-scheme immediately.
 * 3. Read the stored accent (falling back to "sunrise") and apply all accent CSS vars + meta theme-color.
 */
export function buildThemeInitScript(): string {
  const payload = Object.fromEntries(
    ACCENTS.map((a) => [
      a.id,
      {
        light: {
          vars: getAccentCssVars(a.id, "light"),
          meta: a.light.metaThemeColor,
        },
        dark: {
          vars: getAccentCssVars(a.id, "dark"),
          meta: a.dark.metaThemeColor,
        },
      },
    ]),
  )

  return `(function(){try{var d=document.documentElement;var tk=${JSON.stringify(THEME_STORAGE_KEY)};var ak=${JSON.stringify(ACCENT_STORAGE_KEY)};var da=${JSON.stringify(DEFAULT_ACCENT)};var rawMode=null;try{rawMode=localStorage.getItem(tk)}catch(e){}var mode=(rawMode==="light"||rawMode==="dark"||rawMode==="system")?rawMode:${JSON.stringify(DEFAULT_THEME_MODE)};if(rawMode!==null&&rawMode!==mode){try{localStorage.setItem(tk,mode)}catch(e){}}var isDark=mode==="dark"||(mode==="system"&&window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);var resolved=isDark?"dark":"light";d.classList.remove("light","dark");d.classList.add(resolved);d.style.colorScheme=resolved;var accents=${JSON.stringify(payload)};var rawAccent=null;try{rawAccent=localStorage.getItem(ak)}catch(e){}var accent=(rawAccent&&Object.prototype.hasOwnProperty.call(accents,rawAccent))?rawAccent:da;d.dataset.accent=accent;var entry=accents[accent][resolved];var vars=entry.vars;for(var k in vars){if(Object.prototype.hasOwnProperty.call(vars,k)){d.style.setProperty(k,vars[k])}}var meta=document.querySelector('meta[name="theme-color"]');if(meta){meta.setAttribute("content",entry.meta)}}catch(e){}})();`
}

export const THEME_INIT_SCRIPT = buildThemeInitScript()

interface AccentContextValue {
  accent: AccentId
  setAccent: (accent: AccentId) => void
  mounted: boolean
}

const AccentContext = React.createContext<AccentContextValue>({
  accent: DEFAULT_ACCENT,
  setAccent: () => {},
  mounted: false,
})

export function useAccent(): AccentContextValue {
  return React.useContext(AccentContext)
}

export function AccentProvider({ children }: { children: React.ReactNode }) {
  const { theme, resolvedTheme, setTheme } = useTheme()
  // Start with DEFAULT_ACCENT so SSR and initial client hydration match cleanly;
  // the <head> script already painted the stored accent before hydration.
  const [accent, setAccentState] = React.useState<AccentId>(DEFAULT_ACCENT)
  const [mounted, setMounted] = React.useState(false)

  React.useEffect(() => {
    setAccentState(readStoredAccent())
    setMounted(true)

    const onStorage = (e: StorageEvent) => {
      if (e.key === null) {
        setAccentState(DEFAULT_ACCENT)
        setTheme(DEFAULT_THEME_MODE)
      } else if (e.key === ACCENT_STORAGE_KEY) {
        setAccentState(normalizeAccent(e.newValue))
      } else if (e.key === THEME_STORAGE_KEY && e.newValue !== null && !isThemeMode(e.newValue)) {
        setTheme(DEFAULT_THEME_MODE)
      }
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [setTheme])

  // Repair invalid theme values if something mutated localStorage or next-themes state.
  React.useEffect(() => {
    if (!mounted) return
    if (theme !== undefined && !isThemeMode(theme)) {
      setTheme(DEFAULT_THEME_MODE)
    }
  }, [mounted, theme, setTheme])

  const resolvedMode: ResolvedThemeMode = resolvedTheme === "dark" ? "dark" : "light"

  React.useEffect(() => {
    if (!mounted) return
    if (resolvedTheme !== "light" && resolvedTheme !== "dark") return
    applyAccentToDocument(accent, resolvedTheme)
  }, [mounted, accent, resolvedTheme])

  const setAccent = React.useCallback(
    (next: AccentId) => {
      const normalized = writeStoredAccent(next)
      setAccentState(normalized)
      const currentMode: ResolvedThemeMode =
        resolvedTheme === "dark" || resolvedTheme === "light"
          ? resolvedTheme
          : typeof document !== "undefined" && document.documentElement.classList.contains("dark")
            ? "dark"
            : resolvedMode
      applyAccentToDocument(normalized, currentMode)
    },
    [resolvedTheme, resolvedMode],
  )

  const value = React.useMemo(
    () => ({ accent, setAccent, mounted }),
    [accent, setAccent, mounted],
  )

  return React.createElement(AccentContext.Provider, { value }, children)
}
