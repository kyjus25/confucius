import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, test } from "bun:test"
import { getInstanceHost, useInstanceHost } from "./use-instance-host"

const origWindow = globalThis.window

function restoreWindow() {
  if (origWindow === undefined) {
    delete (globalThis as Record<string, unknown>).window
  } else {
    Object.defineProperty(globalThis, "window", { value: origWindow, configurable: true, writable: true })
  }
}

afterEach(() => {
  restoreWindow()
})

describe("useInstanceHost", () => {
  test("getInstanceHost returns empty string without window", () => {
    delete (globalThis as Record<string, unknown>).window
    expect(getInstanceHost()).toBe("")
  })

  test("getInstanceHost returns window.location.host when present", () => {
    Object.defineProperty(globalThis, "window", {
      value: { location: { host: "confucius.internal:3000" } },
      configurable: true,
      writable: true,
    })
    expect(getInstanceHost()).toBe("confucius.internal:3000")
  })

  test("getInstanceHost returns empty string when window has no location", () => {
    Object.defineProperty(globalThis, "window", {
      value: {},
      configurable: true,
      writable: true,
    })
    expect(getInstanceHost()).toBe("")
  })

  test("SSR render uses empty server snapshot even if window is defined", () => {
    Object.defineProperty(globalThis, "window", {
      value: { location: { host: "confucius.internal:3000" } },
      configurable: true,
      writable: true,
    })

    function Probe() {
      const host = useInstanceHost()
      return React.createElement("span", null, host || "\u00A0")
    }

    expect(renderToStaticMarkup(React.createElement(Probe))).toBe("<span>\u00A0</span>")
  })
})
