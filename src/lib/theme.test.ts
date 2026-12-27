import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, test } from "bun:test"
import {
  ACCENT_BY_ID,
  ACCENT_IDS,
  ACCENT_STORAGE_KEY,
  ACCENTS,
  applyAccentToDocument,
  buildThemeInitScript,
  DEFAULT_ACCENT,
  DEFAULT_THEME_MODE,
  deriveCustomAccentTokens,
  getAccentCssVars,
  getMetaThemeColor,
  normalizeAccent,
  normalizeThemeMode,
  parseCustomAccentHex,
  readStoredAccent,
  readStoredThemeMode,
  resolveThemeMode,
  THEME_MODES,
  THEME_STORAGE_KEY,
  toCustomAccentId,
  writeStoredAccent,
  writeStoredThemeMode,
  type AccentId,
  type DocumentLike,
} from "./theme"

function parseOklch(color: string): [number, number, number] {
  const match = color.match(/^oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)$/)
  if (!match) throw new Error(`Invalid OKLCH color: ${color}`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function oklchLuminance(color: string): number {
  const [L, C, H] = parseOklch(color)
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
  const r = clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
  const g = clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
  const bl = clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl
}

function contrastRatio(a: string, b: string): number {
  const la = oklchLuminance(a)
  const lb = oklchLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

function hueDistance(h1: number, h2: number): number {
  const diff = Math.abs(h1 - h2) % 360
  return diff > 180 ? 360 - diff : diff
}

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    },
    dump() {
      return Object.fromEntries(map.entries())
    },
  }
}

describe("accent registry and contrast sanity", () => {
  test("defines sunrise default plus curated swatches with unique ids and labels", () => {
    expect(DEFAULT_ACCENT).toBe("sunrise")
    expect(ACCENTS[0]?.id).toBe("sunrise")
    expect(ACCENTS.map((a) => a.id)).toEqual([...ACCENT_IDS])
    expect(new Set(ACCENTS.map((a) => a.label)).size).toBe(ACCENTS.length)
    for (const id of ACCENT_IDS) {
      expect(ACCENT_BY_ID[id]?.id).toBe(id)
    }
  })

  test("defines valid light and dark foreground/background pairs with verified WCAG contrast", () => {
    const destructiveLightHue = 25
    const destructiveDarkHue = 22

    for (const accent of ACCENTS) {
      for (const mode of ["light", "dark"] as const) {
        const tokens = accent[mode]
        // Valid OKLCH strings for every token
        parseOklch(tokens.primary)
        parseOklch(tokens.primaryForeground)
        parseOklch(tokens.accent)
        parseOklch(tokens.accentForeground)
        parseOklch(tokens.ring)
        expect(tokens.metaThemeColor).toMatch(/^#[0-9a-f]{6}$/i)

        // Contrast between primary and primary-foreground
        const primaryContrast = contrastRatio(tokens.primary, tokens.primaryForeground)
        if (accent.id === "sunrise" && mode === "light") {
          // Stock Sunrise orange from styles.css (~2.96:1 on near-white)
          expect(primaryContrast).toBeGreaterThanOrEqual(2.9)
        } else {
          // All other swatches and all dark-mode pairs meet WCAG AA (>= 4.5:1)
          expect(primaryContrast).toBeGreaterThanOrEqual(4.5)
        }

        // Contrast between primary and card surface (links, icons, badges)
        const cardSurface = mode === "light" ? "oklch(1 0 0)" : "oklch(0.205 0.025 268)"
        const surfaceContrast = contrastRatio(tokens.primary, cardSurface)
        if (accent.id === "sunrise" && mode === "light") {
          expect(surfaceContrast).toBeGreaterThanOrEqual(2.9)
        } else {
          expect(surfaceContrast).toBeGreaterThanOrEqual(4.5)
        }

        // Contrast between accent tint and accent-foreground meets WCAG AAA (>= 7:1)
        const accentContrast = contrastRatio(tokens.accent, tokens.accentForeground)
        expect(accentContrast).toBeGreaterThanOrEqual(7.0)

        // Saturated accents stay visually distinct in hue from urgent destructive red.
        // Exempt only the user-requested "red" preset (deeper crimson hue 18 vs destructive 25/22).
        const [, chroma, hue] = parseOklch(tokens.primary)
        if (chroma >= 0.08 && accent.id !== "red") {
          const redHue = mode === "light" ? destructiveLightHue : destructiveDarkHue
          expect(hueDistance(hue, redHue)).toBeGreaterThanOrEqual(20)
        }
      }
    }

    // Yellow uses a dark foreground on yellow in both modes (never white-on-yellow).
    expect(parseOklch(ACCENT_BY_ID.yellow.light.primaryForeground)[0]).toBeLessThan(0.25)
    expect(parseOklch(ACCENT_BY_ID.yellow.dark.primaryForeground)[0]).toBeLessThan(0.25)

    // Black flips to a light bone primary with dark foreground in dark mode so it stays visible.
    expect(parseOklch(ACCENT_BY_ID.black.light.primary)[0]).toBeLessThan(0.25)
    expect(parseOklch(ACCENT_BY_ID.black.dark.primary)[0]).toBeGreaterThan(0.8)
    expect(parseOklch(ACCENT_BY_ID.black.dark.primaryForeground)[0]).toBeLessThan(0.25)
  })

  test("keeps sunrise tokens in lockstep with src/styles.css defaults", () => {
    const css = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8")
    const sunrise = ACCENT_BY_ID.sunrise
    expect(css).toContain(`--primary: ${sunrise.light.primary};`)
    expect(css).toContain(`--primary-foreground: ${sunrise.light.primaryForeground};`)
    expect(css).toContain(`--accent: ${sunrise.light.accent};`)
    expect(css).toContain(`--accent-foreground: ${sunrise.light.accentForeground};`)
    expect(css).toContain(`--ring: ${sunrise.light.ring};`)

    expect(css).toContain(`--primary: ${sunrise.dark.primary};`)
    expect(css).toContain(`--primary-foreground: ${sunrise.dark.primaryForeground};`)
    expect(css).toContain(`--accent: ${sunrise.dark.accent};`)
    expect(css).toContain(`--accent-foreground: ${sunrise.dark.accentForeground};`)
    expect(css).toContain(`--ring: ${sunrise.dark.ring};`)
  })
})

describe("theme mode and accent persistence helpers", () => {
  test("normalizeThemeMode accepts light/dark/system and falls back to system", () => {
    for (const mode of THEME_MODES) {
      expect(normalizeThemeMode(mode)).toBe(mode)
    }
    for (const bad of [null, undefined, "", "auto", "DARK", "bogus", 123, {}]) {
      expect(normalizeThemeMode(bad)).toBe(DEFAULT_THEME_MODE)
    }
  })

  test("normalizeAccent accepts curated presets and valid custom hex accents and falls back to sunrise", () => {
    for (const id of ACCENT_IDS) {
      expect(normalizeAccent(id)).toBe(id)
    }
    expect(normalizeAccent("custom:#3B82F6")).toBe("custom:#3b82f6")
    expect(normalizeAccent("custom:#000000")).toBe("custom:#000000")
    expect(parseCustomAccentHex("custom:#AbCdEf")).toBe("#abcdef")
    expect(parseCustomAccentHex("sunrise")).toBeNull()
    expect(toCustomAccentId("#FFAA00")).toBe("custom:#ffaa00")
    expect(toCustomAccentId("#fff")).toBeNull()
    for (const bad of [
      null,
      undefined,
      "",
      "INDIGO",
      "neon",
      "custom",
      "custom:",
      "custom:#fff",
      "custom:#zzzzzz",
      "custom:red",
      "__proto__",
      "constructor",
      42,
    ]) {
      expect(normalizeAccent(bad)).toBe(DEFAULT_ACCENT)
    }
  })

  test("resolveThemeMode resolves system against prefersDark", () => {
    expect(resolveThemeMode("light", true)).toBe("light")
    expect(resolveThemeMode("dark", false)).toBe("dark")
    expect(resolveThemeMode("system", true)).toBe("dark")
    expect(resolveThemeMode("system", false)).toBe("light")
  })

  test("readStoredThemeMode and writeStoredThemeMode handle valid, invalid, null, and throwing storage", () => {
    const store = createMemoryStorage()
    expect(readStoredThemeMode(store)).toBe("system")
    expect(readStoredThemeMode(null)).toBe("system")

    expect(writeStoredThemeMode("dark", store)).toBe("dark")
    expect(store.dump()[THEME_STORAGE_KEY]).toBe("dark")
    expect(readStoredThemeMode(store)).toBe("dark")

    // Invalid stored value falls back to system
    store.setItem(THEME_STORAGE_KEY, "ultraviolet")
    expect(readStoredThemeMode(store)).toBe("system")

    // Writing an invalid value normalizes to system
    expect(writeStoredThemeMode("invalid", store)).toBe("system")
    expect(store.dump()[THEME_STORAGE_KEY]).toBe("system")

    // Throwing storage never crashes
    const broken = {
      getItem: () => {
        throw new Error("blocked")
      },
      setItem: () => {
        throw new Error("quota")
      },
    }
    expect(readStoredThemeMode(broken)).toBe("system")
    expect(writeStoredThemeMode("light", broken)).toBe("light")
  })

  test("readStoredAccent and writeStoredAccent handle valid, invalid, null, and throwing storage", () => {
    const store = createMemoryStorage()
    expect(readStoredAccent(store)).toBe("sunrise")
    expect(readStoredAccent(null)).toBe("sunrise")

    expect(writeStoredAccent("teal", store)).toBe("teal")
    expect(store.dump()[ACCENT_STORAGE_KEY]).toBe("teal")
    expect(readStoredAccent(store)).toBe("teal")

    // Invalid stored value falls back to sunrise
    store.setItem(ACCENT_STORAGE_KEY, "chartreuse")
    expect(readStoredAccent(store)).toBe("sunrise")

    // Writing invalid accent normalizes to sunrise
    expect(writeStoredAccent("bogus", store)).toBe("sunrise")
    expect(store.dump()[ACCENT_STORAGE_KEY]).toBe("sunrise")

    const broken = {
      getItem: () => {
        throw new Error("blocked")
      },
      setItem: () => {
        throw new Error("quota")
      },
    }
    expect(readStoredAccent(broken)).toBe("sunrise")
    expect(writeStoredAccent("rose", broken)).toBe("rose")
  })
})

describe("DOM accent application and no-flash bootstrap script", () => {
  test("applyAccentToDocument sets accent CSS variables, data-accent, and meta theme-color", () => {
    const cssProps: Record<string, string> = {}
    let metaContent = ""
    const doc: DocumentLike = {
      documentElement: {
        dataset: {},
        style: {
          setProperty(name, value) {
            cssProps[name] = value
          },
        },
      },
      querySelector(selector) {
        if (selector !== 'meta[name="theme-color"]') return null
        return {
          setAttribute(name, value) {
            if (name === "content") metaContent = value
          },
        }
      },
    }

    applyAccentToDocument("indigo", "dark", doc)
    expect(doc.documentElement.dataset.accent).toBe("indigo")
    expect(cssProps).toEqual(getAccentCssVars("indigo", "dark"))
    expect(metaContent).toBe(getMetaThemeColor("indigo", "dark"))

    // Unknown accent safely falls back to sunrise
    applyAccentToDocument("bogus" as AccentId, "light", doc)
    expect(doc.documentElement.dataset.accent).toBe("sunrise")
    expect(cssProps["--primary"]).toBe(ACCENT_BY_ID.sunrise.light.primary)
    expect(metaContent).toBe("#ea7a2a")

    // Null document safely no-ops (SSR)
    expect(() => applyAccentToDocument("teal", "light", null)).not.toThrow()
  })

  function runInitScript({
    storedTheme,
    storedAccent,
    prefersDark = false,
    throwStorage = false,
  }: {
    storedTheme?: string
    storedAccent?: string
    prefersDark?: boolean
    throwStorage?: boolean
  }) {
    const classes = new Set<string>()
    const cssProps: Record<string, string> = {}
    const dataset: Record<string, string | undefined> = {}
    let metaContent = "#ea7a2a"
    const store = createMemoryStorage({
      ...(storedTheme !== undefined ? { [THEME_STORAGE_KEY]: storedTheme } : {}),
      ...(storedAccent !== undefined ? { [ACCENT_STORAGE_KEY]: storedAccent } : {}),
    })

    const mockDoc = {
      documentElement: {
        dataset,
        classList: {
          remove: (...names: string[]) => names.forEach((n) => classes.delete(n)),
          add: (...names: string[]) => names.forEach((n) => classes.add(n)),
        },
        style: {
          colorScheme: "",
          setProperty(name: string, value: string) {
            cssProps[name] = value
          },
        },
      },
      querySelector(selector: string) {
        if (selector !== 'meta[name="theme-color"]') return null
        return {
          setAttribute(name: string, value: string) {
            if (name === "content") metaContent = value
          },
        }
      },
    }

    const mockLocalStorage = throwStorage
      ? {
          getItem: () => {
            throw new Error("SecurityError")
          },
          setItem: () => {
            throw new Error("SecurityError")
          },
        }
      : store

    const mockWindow = {
      matchMedia: () => ({ matches: prefersDark }),
    }

    const script = buildThemeInitScript()
    const runner = new Function("document", "window", "localStorage", script)
    runner(mockDoc, mockWindow, mockLocalStorage)

    return {
      classes: [...classes],
      colorScheme: mockDoc.documentElement.style.colorScheme,
      dataset,
      cssProps,
      metaContent,
      stored: store.dump(),
    }
  }

  test("init script applies stored mode and accent before first paint", () => {
    const res = runInitScript({ storedTheme: "dark", storedAccent: "violet" })
    expect(res.classes).toEqual(["dark"])
    expect(res.colorScheme).toBe("dark")
    expect(res.dataset.accent).toBe("violet")
    expect(res.cssProps).toEqual(getAccentCssVars("violet", "dark"))
    expect(res.metaContent).toBe(getMetaThemeColor("violet", "dark"))
  })

  test("init script falls back invalid stored mode/accent to system and sunrise", () => {
    const res = runInitScript({
      storedTheme: "invalid-mode",
      storedAccent: "invalid-accent",
      prefersDark: true,
    })
    expect(res.classes).toEqual(["dark"])
    expect(res.colorScheme).toBe("dark")
    expect(res.stored[THEME_STORAGE_KEY]).toBe("system")
    expect(res.dataset.accent).toBe("sunrise")
    expect(res.cssProps).toEqual(getAccentCssVars("sunrise", "dark"))
    expect(res.metaContent).toBe(getMetaThemeColor("sunrise", "dark"))
  })

  test("init script survives blocked localStorage without throwing", () => {
    const res = runInitScript({ throwStorage: true, prefersDark: false })
    expect(res.classes).toEqual(["light"])
    expect(res.dataset.accent).toBe("sunrise")
    expect(res.metaContent).toBe("#ea7a2a")
  })

  test("custom accent derivation maintains WCAG contrast across hostile colors and matches init script", () => {
    const hostileColors = [
      "#ffff00", // pure yellow
      "#ffffff", // pure white
      "#000000", // pure black
      "#ff0000", // pure red
      "#0000ff", // pure blue
      "#ffd1dc", // pastel pink
      "#c7f9cc", // pastel mint
      "#39ff14", // neon green
      "#00ffff", // neon cyan
      "#ff00ff", // neon magenta
      "#808080", // mid gray
    ]

    for (const hex of hostileColors) {
      const derived = deriveCustomAccentTokens(hex)
      const accentId = toCustomAccentId(hex)!
      for (const mode of ["light", "dark"] as const) {
        const tokens = derived[mode]
        parseOklch(tokens.primary)
        parseOklch(tokens.primaryForeground)
        parseOklch(tokens.accent)
        parseOklch(tokens.accentForeground)
        parseOklch(tokens.ring)
        expect(tokens.metaThemeColor).toMatch(/^#[0-9a-f]{6}$/i)

        const cardSurface = mode === "light" ? "oklch(1 0 0)" : "oklch(0.205 0.025 268)"
        expect(contrastRatio(tokens.primary, tokens.primaryForeground)).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(tokens.primary, cardSurface)).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(tokens.accent, tokens.accentForeground)).toBeGreaterThanOrEqual(7.0)

        const initRes = runInitScript({ storedTheme: mode, storedAccent: accentId.toUpperCase() })
        expect(initRes.dataset.accent).toBe(accentId)
        expect(initRes.cssProps).toEqual(getAccentCssVars(accentId, mode))
        expect(initRes.metaContent).toBe(getMetaThemeColor(accentId, mode))
      }
    }

    // Malformed custom accent falls back cleanly to sunrise in init script and derivation.
    const invalidInit = runInitScript({ storedTheme: "light", storedAccent: "custom:#nothex" })
    expect(invalidInit.dataset.accent).toBe("sunrise")
    expect(invalidInit.cssProps).toEqual(getAccentCssVars("sunrise", "light"))
    expect(deriveCustomAccentTokens("not-a-color").light).toEqual(ACCENT_BY_ID.sunrise.light)
  })
})
