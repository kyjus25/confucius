import { describe, expect, test } from "bun:test"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { parseInlineMarkdown, parseMarkdown, sanitizeHref } from "./markdown"
import { Markdown, MarkdownLite } from "../components/blocks/markdown-lite"

describe("sanitizeHref", () => {
  test("allows http, https, mailto, and safe relative links", () => {
    expect(sanitizeHref("https://example.com/a?b=1#c")).toBe("https://example.com/a?b=1#c")
    expect(sanitizeHref("http://localhost:3000/api")).toBe("http://localhost:3000/api")
    expect(sanitizeHref("mailto:ops@example.com")).toBe("mailto:ops@example.com")
    expect(sanitizeHref("/cards/123")).toBe("/cards/123")
    expect(sanitizeHref("./details")).toBe("./details")
    expect(sanitizeHref("../inbox")).toBe("../inbox")
    expect(sanitizeHref("#section")).toBe("#section")
    expect(sanitizeHref("?view=today")).toBe("?view=today")
  })

  test("rejects javascript:, data:, vbscript:, protocol-relative, and obfuscated URLs", () => {
    expect(sanitizeHref("javascript:alert(1)")).toBeNull()
    expect(sanitizeHref("JAVASCRIPT:alert(1)")).toBeNull()
    expect(sanitizeHref("java\tscript:alert(1)")).toBeNull()
    expect(sanitizeHref("java\nscript:alert(1)")).toBeNull()
    expect(sanitizeHref("data:text/html,<script>alert(1)</script>")).toBeNull()
    expect(sanitizeHref("vbscript:msgbox(1)")).toBeNull()
    expect(sanitizeHref("//evil.example/phish")).toBeNull()
    expect(sanitizeHref("/\\evil.example")).toBeNull()
    expect(sanitizeHref("")).toBeNull()
    expect(sanitizeHref("   ")).toBeNull()
  })
})

describe("parseInlineMarkdown & sanitization", () => {
  test("parses bold, emphasis, code, and safe links", () => {
    const nodes = parseInlineMarkdown("See **47/48** *green* in `checkout.spec.ts` ([run #1842](https://ci.example/1842)).")
    expect(nodes).toEqual([
      { type: "text", text: "See " },
      { type: "strong", children: [{ type: "text", text: "47/48" }] },
      { type: "text", text: " " },
      { type: "em", children: [{ type: "text", text: "green" }] },
      { type: "text", text: " in " },
      { type: "code", text: "checkout.spec.ts" },
      { type: "text", text: " (" },
      { type: "link", label: "run #1842", href: "https://ci.example/1842" },
      { type: "text", text: ")." },
    ])
  })

  test("neutralizes javascript: and data: links to plain text", () => {
    const nodes = parseInlineMarkdown("Click [here](javascript:alert(1)) or [there](data:text/html,hi)")
    expect(nodes).toEqual([{ type: "text", text: "Click here or there" }])
  })

  test("keeps raw HTML as literal text nodes", () => {
    const nodes = parseInlineMarkdown('<script>alert("xss")</script><img src=x onerror=alert(1)>')
    expect(nodes).toEqual([{ type: "text", text: '<script>alert("xss")</script><img src=x onerror=alert(1)>' }])
  })

  test("does not parse markdown inside inline code", () => {
    const nodes = parseInlineMarkdown("Use `**not bold** and [x](https://a.com)` safely")
    expect(nodes).toEqual([
      { type: "text", text: "Use " },
      { type: "code", text: "**not bold** and [x](https://a.com)" },
      { type: "text", text: " safely" },
    ])
  })
})

describe("parseMarkdown block structures", () => {
  test("parses headings, paragraphs, lists, blockquotes, and fenced code", () => {
    const src = [
      "## Root cause",
      "",
      "Workers shared one account.",
      "",
      "### Observed failures",
      "- Worker 2 rotated token",
      "- Worker 4 got `401`",
      "",
      "1. Isolate fixture",
      "2. Re-run suite",
      "",
      "> Verified on main",
      "",
      "```log",
      "18:24:11 PASS checkout <ok>",
      "```",
    ].join("\n")

    const blocks = parseMarkdown(src)
    expect(blocks.map((b) => b.type)).toEqual([
      "heading",
      "paragraph",
      "heading",
      "list",
      "list",
      "blockquote",
      "code",
    ])
    expect(blocks[0]).toEqual({ type: "heading", level: 2, inlines: [{ type: "text", text: "Root cause" }] })
    expect(blocks[2]).toEqual({ type: "heading", level: 3, inlines: [{ type: "text", text: "Observed failures" }] })
    expect(blocks[3]).toMatchObject({ type: "list", ordered: false })
    expect(blocks[4]).toMatchObject({ type: "list", ordered: true })
    expect(blocks[6]).toEqual({ type: "code", language: "log", code: "18:24:11 PASS checkout <ok>" })
  })
})

describe("Markdown & MarkdownLite rendered HTML safety", () => {
  test("escapes raw HTML tags and strips javascript: hrefs in rendered output", () => {
    const html = renderToStaticMarkup(
      React.createElement(Markdown, {
        body: [
          "## Summary <script>alert(1)</script>",
          "",
          '<img src=x onerror=alert(1)> [click me](javascript:alert(1)) and [safe](https://example.com)',
          "",
          "- item with <b>raw</b>",
        ].join("\n"),
      }),
    )

    expect(html).not.toContain("<script>")
    expect(html).not.toContain("<img")
    expect(html).not.toContain("javascript:")
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;")
    expect(html).toContain("click me")
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain("<ul ")
    expect(html).toContain("<h3 ")
  })

  test("MarkdownLite renders inline-only and neutralizes unsafe links", () => {
    const html = renderToStaticMarkup(
      React.createElement(MarkdownLite, {
        body: "**Ok** [bad](javascript:void(0)) <svg onload=alert(1)>",
      }),
    )

    expect(html).toContain("<strong")
    expect(html).not.toContain("<a ")
    expect(html).not.toContain("<svg")
    expect(html).toContain("&lt;svg onload=alert(1)&gt;")
  })
})
