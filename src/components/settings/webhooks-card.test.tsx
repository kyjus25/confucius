import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "bun:test"
import { QueryClientProvider } from "@tanstack/react-query"
import { createQueryClient } from "@/lib/queries"
import {
  WebhooksCard,
  deliveryStatusPresentation,
  eventOptionChoices,
  formatAttempts,
  toggleEventSelection,
  webhookDisplayLabel,
} from "./webhooks-card"

describe("WebhooksCard helpers", () => {
  test("webhookDisplayLabel uses label, falls back to host, and handles invalid URLs safely", () => {
    expect(
      webhookDisplayLabel({ label: "Northwind Relay", url: "https://relay.northwind.example/hooks" }),
    ).toBe("Northwind Relay")
    expect(
      webhookDisplayLabel({ label: "   ", url: "https://relay.northwind.example/hooks" }),
    ).toBe("relay.northwind.example")
    expect(webhookDisplayLabel({ label: "", url: "not-a-url" })).toBe("not-a-url")
    expect(webhookDisplayLabel({ label: "", url: "" })).toBe("Webhook")
  })

  test("toggleEventSelection adds and removes event names without duplicates", () => {
    expect(toggleEventSelection(["confucius.decide"], "confucius.chat", true)).toEqual([
      "confucius.decide",
      "confucius.chat",
    ])
    expect(toggleEventSelection(["confucius.decide", "confucius.chat"], "confucius.decide", false)).toEqual([
      "confucius.chat",
    ])
    expect(toggleEventSelection(["confucius.decide"], "confucius.decide", true)).toEqual(["confucius.decide"])
  })

  test("formatAttempts handles singular, plural, and invalid counts safely", () => {
    expect(formatAttempts(1)).toBe("1 attempt")
    expect(formatAttempts(0)).toBe("0 attempts")
    expect(formatAttempts(4)).toBe("4 attempts")
    expect(formatAttempts(Number.NaN)).toBe("0 attempts")
    expect(formatAttempts(-2)).toBe("0 attempts")
  })

  test("deliveryStatusPresentation renders known statuses and safely falls back on unknown values", () => {
    expect(deliveryStatusPresentation("delivered").label).toBe("Delivered")
    expect(deliveryStatusPresentation("pending").label).toBe("Pending")
    expect(deliveryStatusPresentation("failed").label).toBe("Failed")
    expect(deliveryStatusPresentation("legacy_retrying").label).toBe("legacy_retrying")
    expect(deliveryStatusPresentation("").label).toBe("Unknown")
  })

  test("eventOptionChoices includes defaults plus any future custom events", () => {
    expect(eventOptionChoices(["confucius.decide", "confucius.poll"])).toEqual([
      "confucius.decide",
      "confucius.dismissed",
      "confucius.chat",
      "confucius.poll",
    ])
  })

  test("WebhooksCard renders cleanly without em dashes", () => {
    const qc = createQueryClient()
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <WebhooksCard />
      </QueryClientProvider>,
    )
    expect(html).toContain("Webhooks")
    expect(html).not.toContain("—")
  })
})
