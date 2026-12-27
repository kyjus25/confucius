import * as React from "react"
import { useTheme } from "next-themes"

export const THEME_MODES = ["light", "dark", "system"] as const
export type ThemeMode = (typeof THEME_MODES)[number]
export type ResolvedThemeMode = "light" | "dark"

export const DEFAULT_THEME_MODE: ThemeMode = "system"
export const THEME_STORAGE_KEY = "theme"

export const ACCENT_IDS = [
  "sunrise",
  "red",
  "yellow",
  "green",
  "teal",
  "blue",
  "indigo",
  "violet",
  "pink",
  "rose",
  "brown",
  "slate",
  "black",
] as const
export type PresetAccentId = (typeof ACCENT_IDS)[number]
export type CustomAccentId = `custom:#${string}`
export type AccentId = PresetAccentId | CustomAccentId

export const DEFAULT_ACCENT: PresetAccentId = "sunrise"
export const DEFAULT_CUSTOM_ACCENT_HEX = "#3b82f6"
export const ACCENT_STORAGE_KEY = "confucius:accent"

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i
const CUSTOM_ACCENT_RE = /^custom:(#[0-9a-f]{6})$/i

export interface AccentTokens {
  primary: string
  primaryForeground: string
  accent: string
  accentForeground: string
  ring: string
  metaThemeColor: string
}

export interface AccentDefinition {
  id: PresetAccentId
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
 * - red:    light 6.76:1, 10.47:1 accent | dark 6.30:1, 10.49:1 accent (user-requested crimson hue 18, deeper than destructive red hue 22-25)
 * - yellow: light 4.57:1 (dark fg, 4.55:1 on white), 10.67:1 accent | dark 10.93:1, 10.81:1 accent
 * - green:  light 5.03:1, 9.56:1 accent | dark 8.28:1, 10.53:1 accent
 * - teal:   light 4.97:1, 9.37:1 accent | dark 8.22:1, 10.52:1 accent
 * - blue:   light 4.85:1, 9.20:1 accent | dark 7.70:1, 10.75:1 accent
 * - indigo: light 5.09:1, 8.99:1 accent | dark 7.23:1, 10.36:1 accent
 * - violet: light 5.36:1, 9.66:1 accent | dark 7.24:1, 10.39:1 accent
 * - pink:   light 5.05:1, 9.80:1 accent | dark 7.59:1, 10.30:1 accent
 * - rose:   light 5.00:1, 9.39:1 accent | dark 6.94:1, 10.19:1 accent (hue 352 magenta-rose, distinct from red hue 22-25)
 * - brown:  light 7.11:1, 11.39:1 accent | dark 7.46:1, 10.81:1 accent
 * - slate:  light 7.23:1, 11.96:1 accent | dark 8.76:1, 11.52:1 accent
 * - black:  light 17.59:1, 14.74:1 accent | dark 14.19:1 (warm bone primary), 11.87:1 accent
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
    id: "red",
    label: "Red",
    light: {
      primary: "oklch(0.49 0.195 18)",
      primaryForeground: "oklch(0.99 0.005 18)",
      accent: "oklch(0.955 0.025 18)",
      accentForeground: "oklch(0.35 0.135 18)",
      ring: "oklch(0.56 0.17 18)",
      metaThemeColor: "#b50333",
    },
    dark: {
      primary: "oklch(0.69 0.175 18)",
      primaryForeground: "oklch(0.18 0.04 18)",
      accent: "oklch(0.29 0.055 18)",
      accentForeground: "oklch(0.91 0.065 18)",
      ring: "oklch(0.69 0.175 18)",
      metaThemeColor: "#221013",
    },
  },
  {
    id: "yellow",
    label: "Yellow",
    light: {
      primary: "oklch(0.565 0.12 94)",
      primaryForeground: "oklch(0.08 0.01 94)",
      accent: "oklch(0.965 0.032 95)",
      accentForeground: "oklch(0.34 0.075 88)",
      ring: "oklch(0.62 0.125 94)",
      metaThemeColor: "#8d7400",
    },
    dark: {
      primary: "oklch(0.83 0.155 92)",
      primaryForeground: "oklch(0.19 0.04 90)",
      accent: "oklch(0.3 0.055 90)",
      accentForeground: "oklch(0.92 0.085 95)",
      ring: "oklch(0.83 0.155 92)",
      metaThemeColor: "#1b1605",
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
    id: "blue",
    label: "Blue",
    light: {
      primary: "oklch(0.53 0.175 242)",
      primaryForeground: "oklch(0.99 0.005 242)",
      accent: "oklch(0.955 0.024 242)",
      accentForeground: "oklch(0.36 0.12 242)",
      ring: "oklch(0.6 0.15 242)",
      metaThemeColor: "#0072c6",
    },
    dark: {
      primary: "oklch(0.72 0.145 240)",
      primaryForeground: "oklch(0.18 0.035 240)",
      accent: "oklch(0.29 0.05 240)",
      accentForeground: "oklch(0.91 0.065 240)",
      ring: "oklch(0.72 0.145 240)",
      metaThemeColor: "#081822",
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
    id: "pink",
    label: "Pink",
    light: {
      primary: "oklch(0.56 0.2 342)",
      primaryForeground: "oklch(0.99 0.005 342)",
      accent: "oklch(0.958 0.025 342)",
      accentForeground: "oklch(0.37 0.13 342)",
      ring: "oklch(0.62 0.165 342)",
      metaThemeColor: "#bc3294",
    },
    dark: {
      primary: "oklch(0.74 0.17 342)",
      primaryForeground: "oklch(0.18 0.04 342)",
      accent: "oklch(0.3 0.055 342)",
      accentForeground: "oklch(0.91 0.07 342)",
      ring: "oklch(0.74 0.17 342)",
      metaThemeColor: "#21101b",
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
    id: "brown",
    label: "Brown",
    light: {
      primary: "oklch(0.46 0.085 56)",
      primaryForeground: "oklch(0.99 0.006 60)",
      accent: "oklch(0.958 0.018 62)",
      accentForeground: "oklch(0.32 0.06 56)",
      ring: "oklch(0.54 0.08 56)",
      metaThemeColor: "#7c4a24",
    },
    dark: {
      primary: "oklch(0.72 0.085 60)",
      primaryForeground: "oklch(0.18 0.03 56)",
      accent: "oklch(0.29 0.035 58)",
      accentForeground: "oklch(0.91 0.045 64)",
      ring: "oklch(0.72 0.085 60)",
      metaThemeColor: "#201308",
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
  {
    id: "black",
    label: "Black",
    light: {
      primary: "oklch(0.2 0.005 260)",
      primaryForeground: "oklch(0.99 0.002 260)",
      accent: "oklch(0.945 0.004 260)",
      accentForeground: "oklch(0.22 0.005 260)",
      ring: "oklch(0.38 0.008 260)",
      metaThemeColor: "#151618",
    },
    dark: {
      primary: "oklch(0.9 0.008 90)",
      primaryForeground: "oklch(0.17 0.006 260)",
      accent: "oklch(0.28 0.006 260)",
      accentForeground: "oklch(0.93 0.006 90)",
      ring: "oklch(0.82 0.008 90)",
      metaThemeColor: "#141518",
    },
  },
] as const

export const ACCENT_BY_ID: Record<PresetAccentId, AccentDefinition> = Object.fromEntries(
  ACCENTS.map((a) => [a.id, a]),
) as Record<PresetAccentId, AccentDefinition>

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

export function isPresetAccentId(value: unknown): value is PresetAccentId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ACCENT_BY_ID, value)
}

export function isValidHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR_RE.test(value)
}

export function isCustomAccentId(value: unknown): value is CustomAccentId {
  return typeof value === "string" && CUSTOM_ACCENT_RE.test(value)
}

export function parseCustomAccentHex(value: unknown): string | null {
  if (typeof value !== "string") return null
  const match = value.match(CUSTOM_ACCENT_RE)
  return match ? match[1]!.toLowerCase() : null
}

export function toCustomAccentId(hex: string): CustomAccentId | null {
  if (!isValidHexColor(hex)) return null
  return `custom:${hex.toLowerCase()}` as CustomAccentId
}

export function isAccentId(value: unknown): value is AccentId {
  return isPresetAccentId(value) || isCustomAccentId(value)
}

export function normalizeAccent(value: unknown): AccentId {
  if (isPresetAccentId(value)) return value
  const hex = parseCustomAccentHex(value)
  if (hex) return `custom:${hex}` as CustomAccentId
  return DEFAULT_ACCENT
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function linearToSrgb(c: number): number {
  const x = Math.max(0, Math.min(1, c))
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055
}

function hexToOklch(hex: string): [number, number, number] {
  const r = srgbToLinear(parseInt(hex.slice(1, 3), 16) / 255)
  const g = srgbToLinear(parseInt(hex.slice(3, 5), 16) / 255)
  const b = srgbToLinear(parseInt(hex.slice(5, 7), 16) / 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bk = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const C = Math.hypot(a, bk)
  let H = (Math.atan2(bk, a) * 180) / Math.PI
  if (H < 0) H += 360
  return [L, C, H]
}

function oklchToLinearRgb(L: number, C: number, H: number): [number, number, number] {
  const hRad = (H * Math.PI) / 180
  const a = C * Math.cos(hRad)
  const b = C * Math.sin(hRad)
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.291485548 * b
  const l = l_ * l_ * l_
  const m = m_ * m_ * m_
  const s = s_ * s_ * s_
  const clamp = (x: number) => Math.max(0, Math.min(1, x))
  return [
    clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}

function oklchLuminanceValue(L: number, C: number, H: number): number {
  const [r, g, b] = oklchToLinearRgb(L, C, H)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function oklchToHex(L: number, C: number, H: number): string {
  const [r, g, b] = oklchToLinearRgb(L, C, H)
  const toHex = (c: number) => Math.round(linearToSrgb(c) * 255).toString(16).padStart(2, "0")
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

function formatOklch(L: number, C: number, H: number): string {
  const round = (n: number, d: number) => Number(n.toFixed(d))
  return `oklch(${round(L, 3)} ${round(C, 3)} ${round(H, 1)})`
}

/**
 * Derives light and dark OKLCH token pairs from any 6-digit hex color while
 * clamping lightness so primary/foreground and primary/surface stay >= 4.5:1
 * and accent/accent-foreground stays >= 7:1 in both modes.
 */
export function deriveCustomAccentTokens(hex: string): { light: AccentTokens; dark: AccentTokens } {
  if (!isValidHexColor(hex)) {
    const fallback = ACCENT_BY_ID[DEFAULT_ACCENT]
    return { light: fallback.light, dark: fallback.dark }
  }
  const [rawL, rawC, rawH] = hexToOklch(hex)
  const neutral = rawC < 0.012
  const H = neutral ? 260 : rawH
  const C = neutral ? 0.006 : rawC

  const cLight = Math.min(C, 0.2)
  let lLight = Math.max(0.2, Math.min(rawL, 0.65))
  if (oklchLuminanceValue(lLight, cLight, H) > 0.168) {
    let lo = 0.18
    let hi = lLight
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2
      if (oklchLuminanceValue(mid, cLight, H) > 0.168) hi = mid
      else lo = mid
    }
    lLight = lo
  }
  const lightPrimary = formatOklch(lLight, cLight, H)
  const lightFg = formatOklch(0.99, Math.min(C * 0.04, 0.006), H)
  const lightAccent = formatOklch(0.955, Math.min(C * 0.18, 0.025), H)
  const lightAccentFg = formatOklch(0.32, Math.min(C * 0.65, 0.125), H)
  const lightRing = formatOklch(Math.min(lLight + 0.06, 0.66), Math.min(cLight, 0.17), H)

  const cDark = neutral ? 0.008 : Math.min(C, 0.17)
  let lDark = neutral ? 0.88 : Math.max(0.72, Math.min(rawL, 0.84))
  if (oklchLuminanceValue(lDark, cDark, H) < 0.34) {
    let lo = lDark
    let hi = 0.94
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2
      if (oklchLuminanceValue(mid, cDark, H) < 0.34) lo = mid
      else hi = mid
    }
    lDark = hi
  }
  const darkPrimary = formatOklch(lDark, cDark, H)
  const darkFg = formatOklch(0.18, Math.min(cDark * 0.25, 0.04), H)
  const darkAccent = formatOklch(0.29, Math.min(cDark * 0.32, 0.055), H)
  const darkAccentFg = formatOklch(0.91, Math.min(cDark * 0.42, 0.075), H)

  return {
    light: {
      primary: lightPrimary,
      primaryForeground: lightFg,
      accent: lightAccent,
      accentForeground: lightAccentFg,
      ring: lightRing,
      metaThemeColor: oklchToHex(lLight, cLight, H),
    },
    dark: {
      primary: darkPrimary,
      primaryForeground: darkFg,
      accent: darkAccent,
      accentForeground: darkAccentFg,
      ring: darkPrimary,
      metaThemeColor: oklchToHex(0.2, Math.min(cDark * 0.22, 0.04), H),
    },
  }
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
  const normalized = normalizeAccent(accent)
  const customHex = parseCustomAccentHex(normalized)
  if (customHex) {
    const derived = deriveCustomAccentTokens(customHex)
    return resolvedMode === "dark" ? derived.dark : derived.light
  }
  const def = ACCENT_BY_ID[normalized as PresetAccentId]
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

  return `(function(){try{var d=document.documentElement;var tk=${JSON.stringify(THEME_STORAGE_KEY)};var ak=${JSON.stringify(ACCENT_STORAGE_KEY)};var da=${JSON.stringify(DEFAULT_ACCENT)};var rawMode=null;try{rawMode=localStorage.getItem(tk)}catch(e){}var mode=(rawMode==="light"||rawMode==="dark"||rawMode==="system")?rawMode:${JSON.stringify(DEFAULT_THEME_MODE)};if(rawMode!==null&&rawMode!==mode){try{localStorage.setItem(tk,mode)}catch(e){}}var isDark=mode==="dark"||(mode==="system"&&window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);var resolved=isDark?"dark":"light";d.classList.remove("light","dark");d.classList.add(resolved);d.style.colorScheme=resolved;var accents=${JSON.stringify(payload)};function s2l(c){return c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4)}function l2s(c){var x=Math.max(0,Math.min(1,c));return x<=0.0031308?12.92*x:1.055*Math.pow(x,1/2.4)-0.055}function o2rgb(L,C,H){var hr=H*Math.PI/180,a=C*Math.cos(hr),b=C*Math.sin(hr),l_=L+0.3963377774*a+0.2158037573*b,m_=L-0.1055613458*a-0.0638541728*b,s_=L-0.0894841775*a-1.291485548*b,l=l_*l_*l_,m=m_*m_*m_,s=s_*s_*s_;function cl(x){return Math.max(0,Math.min(1,x))}return[cl(4.0767416621*l-3.3077115913*m+0.2309699292*s),cl(-1.2684380046*l+2.6097574011*m-0.3413193965*s),cl(-0.0041960863*l-0.7034186147*m+1.707614701*s)]}function oLum(L,C,H){var rgb=o2rgb(L,C,H);return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2]}function oHex(L,C,H){var rgb=o2rgb(L,C,H);function h(c){var s=Math.round(l2s(c)*255).toString(16);return s.length<2?"0"+s:s}return"#"+h(rgb[0])+h(rgb[1])+h(rgb[2])}function fmt(L,C,H){return"oklch("+Number(L.toFixed(3))+" "+Number(C.toFixed(3))+" "+Number(H.toFixed(1))+")"}function deriveCustom(hex,mode){var r=s2l(parseInt(hex.slice(1,3),16)/255),g=s2l(parseInt(hex.slice(3,5),16)/255),b=s2l(parseInt(hex.slice(5,7),16)/255);var l=Math.cbrt(0.4122214708*r+0.5363325363*g+0.0514459929*b),m=Math.cbrt(0.2119034982*r+0.6806995451*g+0.1073969566*b),s=Math.cbrt(0.0883024619*r+0.2817188376*g+0.6299787005*b);var rawL=0.2104542553*l+0.793617785*m-0.0040720468*s,a=1.9779984951*l-2.428592205*m+0.4505937099*s,bk=0.0259040371*l+0.7827717662*m-0.808675766*s;var rawC=Math.hypot(a,bk),rawH=Math.atan2(bk,a)*180/Math.PI;if(rawH<0)rawH+=360;var neutral=rawC<0.012,H=neutral?260:rawH,C=neutral?0.006:rawC;var p,pf,ac,af,rg,mt;if(mode==="dark"){var cD=neutral?0.008:Math.min(C,0.17),lD=neutral?0.88:Math.max(0.72,Math.min(rawL,0.84));if(oLum(lD,cD,H)<0.34){var lo=lD,hi=0.94;for(var i=0;i<20;i++){var md=(lo+hi)/2;if(oLum(md,cD,H)<0.34)lo=md;else hi=md}lD=hi}p=fmt(lD,cD,H);pf=fmt(0.18,Math.min(cD*0.25,0.04),H);ac=fmt(0.29,Math.min(cD*0.32,0.055),H);af=fmt(0.91,Math.min(cD*0.42,0.075),H);rg=p;mt=oHex(0.2,Math.min(cD*0.22,0.04),H)}else{var cL=Math.min(C,0.2),lL=Math.max(0.2,Math.min(rawL,0.65));if(oLum(lL,cL,H)>0.168){var lo2=0.18,hi2=lL;for(var j=0;j<20;j++){var md2=(lo2+hi2)/2;if(oLum(md2,cL,H)>0.168)hi2=md2;else lo2=md2}lL=lo2}p=fmt(lL,cL,H);pf=fmt(0.99,Math.min(C*0.04,0.006),H);ac=fmt(0.955,Math.min(C*0.18,0.025),H);af=fmt(0.32,Math.min(C*0.65,0.125),H);rg=fmt(Math.min(lL+0.06,0.66),Math.min(cL,0.17),H);mt=oHex(lL,cL,H)}return{vars:{"--primary":p,"--primary-foreground":pf,"--accent":ac,"--accent-foreground":af,"--ring":rg,"--chart-1":p,"--sidebar-primary":p,"--sidebar-primary-foreground":pf,"--sidebar-ring":rg},meta:mt}}var rawAccent=null;try{rawAccent=localStorage.getItem(ak)}catch(e){}var accent=da,entry=null;if(rawAccent&&Object.prototype.hasOwnProperty.call(accents,rawAccent)){accent=rawAccent;entry=accents[accent][resolved]}else if(rawAccent&&/^custom:#[0-9a-f]{6}$/i.test(rawAccent)){accent=rawAccent.toLowerCase();entry=deriveCustom(accent.slice(7),resolved)}else{entry=accents[da][resolved]}d.dataset.accent=accent;var vars=entry.vars;for(var k in vars){if(Object.prototype.hasOwnProperty.call(vars,k)){d.style.setProperty(k,vars[k])}}var meta=document.querySelector('meta[name="theme-color"]');if(meta){meta.setAttribute("content",entry.meta)}}catch(e){}})();`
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
