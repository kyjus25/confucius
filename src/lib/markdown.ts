// Safe markdown-subset parser (pure TypeScript, no DOM or HTML output).
// Supports paragraphs, headings (##, ###), unordered/ordered lists,
// blockquotes, fenced code, and inline bold/em/code/links.
// Raw HTML is never parsed as HTML (stays literal text, escaped by React).
// Links allow only http:, https:, mailto:, and safe relative URLs.

export type InlineNode =
  | { type: "text"; text: string }
  | { type: "strong"; children: InlineNode[] }
  | { type: "em"; children: InlineNode[] }
  | { type: "code"; text: string }
  | { type: "link"; label: string; href: string }

export type MarkdownBlock =
  | { type: "paragraph"; inlines: InlineNode[] }
  | { type: "heading"; level: 2 | 3; inlines: InlineNode[] }
  | { type: "list"; ordered: boolean; items: InlineNode[][] }
  | { type: "blockquote"; blocks: MarkdownBlock[] }
  | { type: "code"; language?: string; code: string }

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/

/** Allow only http:, https:, mailto:, and safe relative links.
 * Rejects javascript:, data:, vbscript:, protocol-relative //, and control chars. */
export function sanitizeHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed)) return null

  // Relative links: /path (not //host or /\host), ./path, ../path, #anchor, ?query
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null
    return trimmed
  }
  if (trimmed.startsWith("./") || trimmed.startsWith("../") || trimmed.startsWith("#") || trimmed.startsWith("?")) {
    return trimmed
  }

  // Explicit safe schemes
  if (/^https?:\/\/\S+$/i.test(trimmed)) return trimmed
  if (/^mailto:[^\s]+$/i.test(trimmed)) return trimmed

  return null
}

export function isExternalHref(href: unknown): boolean {
  return typeof href === "string" && /^https?:\/\//i.test(href)
}

function pushText(nodes: InlineNode[], text: string): void {
  if (!text) return
  const prev = nodes[nodes.length - 1]
  if (prev?.type === "text") prev.text += text
  else nodes.push({ type: "text", text })
}

/** Find closing `)` for a markdown link URL, allowing one level of balanced parens. */
function findClosingParen(input: string, openIdx: number): number {
  let depth = 0
  for (let i = openIdx + 1; i < input.length; i++) {
    const ch = input[i]
    if (ch === "\n") return -1
    if (ch === "(") depth += 1
    else if (ch === ")") {
      if (depth === 0) return i
      depth -= 1
    }
  }
  return -1
}

export function parseInlineMarkdown(input: string): InlineNode[] {
  if (typeof input !== "string" || input.length === 0) return []
  const nodes: InlineNode[] = []
  let i = 0
  let plainStart = 0

  const flushPlain = (end: number) => {
    if (end > plainStart) pushText(nodes, input.slice(plainStart, end))
  }

  while (i < input.length) {
    const ch = input[i]

    // Inline code: `code`
    if (ch === "`") {
      const end = input.indexOf("`", i + 1)
      if (end > i + 1 && !input.slice(i + 1, end).includes("\n")) {
        flushPlain(i)
        nodes.push({ type: "code", text: input.slice(i + 1, end) })
        i = end + 1
        plainStart = i
        continue
      }
    }

    // Bold: **text**
    if (ch === "*" && input[i + 1] === "*" && input[i + 2] && input[i + 2] !== "*" && input[i + 2] !== " ") {
      const end = input.indexOf("**", i + 2)
      if (end > i + 2 && input[end - 1] !== " ") {
        flushPlain(i)
        nodes.push({ type: "strong", children: parseInlineMarkdown(input.slice(i + 2, end)) })
        i = end + 2
        plainStart = i
        continue
      }
    }

    // Emphasis: *text*
    if (ch === "*" && input[i + 1] !== "*" && input[i + 1] && input[i + 1] !== " ") {
      let end = i + 1
      while (end < input.length) {
        if (input[end] === "*") {
          if (input[end + 1] === "*") {
            end += 2
            continue
          }
          break
        }
        if (input[end] === "\n") {
          end = -1
          break
        }
        end += 1
      }
      if (end > i + 1 && end < input.length && input[end - 1] !== " ") {
        flushPlain(i)
        nodes.push({ type: "em", children: parseInlineMarkdown(input.slice(i + 1, end)) })
        i = end + 1
        plainStart = i
        continue
      }
    }

    // Link: [label](href)
    if (ch === "[") {
      const closeBracket = input.indexOf("]", i + 1)
      if (closeBracket > i + 1 && input[closeBracket + 1] === "(" && !input.slice(i + 1, closeBracket).includes("\n")) {
        const closeParen = findClosingParen(input, closeBracket + 1)
        if (closeParen > closeBracket + 2) {
          const label = input.slice(i + 1, closeBracket)
          const rawHref = input.slice(closeBracket + 2, closeParen)
          const safeHref = sanitizeHref(rawHref)
          flushPlain(i)
          if (safeHref) {
            nodes.push({ type: "link", label, href: safeHref })
          } else {
            // Neutralize unsafe URL scheme (e.g. javascript:) to plain label text.
            pushText(nodes, label)
          }
          i = closeParen + 1
          plainStart = i
          continue
        }
      }
    }

    i += 1
  }

  flushPlain(input.length)
  return nodes
}

const FENCE_OPEN_RE = /^\s{0,3}```([^\s`]*)\s*$/
const FENCE_CLOSE_RE = /^\s{0,3}```\s*$/
const HEADING_RE = /^\s{0,3}(#{1,4})\s+(.+?)\s*#*$/
const BLOCKQUOTE_RE = /^\s{0,3}>\s?(.*)$/
const UL_ITEM_RE = /^\s{0,2}[-*]\s+(.+)$/
const OL_ITEM_RE = /^\s{0,2}\d+\.\s+(.+)$/

function isBlockStart(line: string): boolean {
  return (
    FENCE_OPEN_RE.test(line) ||
    HEADING_RE.test(line) ||
    BLOCKQUOTE_RE.test(line) ||
    UL_ITEM_RE.test(line) ||
    OL_ITEM_RE.test(line)
  )
}

export function parseMarkdown(input: string, depth = 0): MarkdownBlock[] {
  if (typeof input !== "string" || input.length === 0) return []
  const normalized = input.replace(/\r\n?/g, "\n")
  const lines = normalized.split("\n")
  const blocks: MarkdownBlock[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    if (!line.trim()) {
      i += 1
      continue
    }

    // Fenced code block
    const fenceMatch = line.match(FENCE_OPEN_RE)
    if (fenceMatch) {
      const language = fenceMatch[1] || undefined
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && !FENCE_CLOSE_RE.test(lines[i])) {
        codeLines.push(lines[i])
        i += 1
      }
      if (i < lines.length && FENCE_CLOSE_RE.test(lines[i])) i += 1
      blocks.push({ type: "code", language, code: codeLines.join("\n") })
      continue
    }

    // Heading (#, ##, ###, #### -> level 2 or 3)
    const headingMatch = line.match(HEADING_RE)
    if (headingMatch) {
      const level: 2 | 3 = headingMatch[1].length <= 2 ? 2 : 3
      blocks.push({ type: "heading", level, inlines: parseInlineMarkdown(headingMatch[2].trim()) })
      i += 1
      continue
    }

    // Blockquote
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length) {
        const qm = lines[i].match(BLOCKQUOTE_RE)
        if (!qm) break
        quoteLines.push(qm[1])
        i += 1
      }
      const inner =
        depth < 2
          ? parseMarkdown(quoteLines.join("\n"), depth + 1)
          : [{ type: "paragraph" as const, inlines: parseInlineMarkdown(quoteLines.join(" ").trim()) }]
      if (inner.length > 0) blocks.push({ type: "blockquote", blocks: inner })
      continue
    }

    // Unordered list
    if (UL_ITEM_RE.test(line)) {
      const items: string[] = []
      while (i < lines.length) {
        const um = lines[i].match(UL_ITEM_RE)
        if (um) {
          items.push(um[1].trim())
          i += 1
          continue
        }
        // Indented continuation line for current item
        if (items.length > 0 && /^\s{2,}\S/.test(lines[i]) && !isBlockStart(lines[i])) {
          items[items.length - 1] += ` ${lines[i].trim()}`
          i += 1
          continue
        }
        break
      }
      blocks.push({ type: "list", ordered: false, items: items.map(parseInlineMarkdown) })
      continue
    }

    // Ordered list
    if (OL_ITEM_RE.test(line)) {
      const items: string[] = []
      while (i < lines.length) {
        const om = lines[i].match(OL_ITEM_RE)
        if (om) {
          items.push(om[1].trim())
          i += 1
          continue
        }
        if (items.length > 0 && /^\s{2,}\S/.test(lines[i]) && !isBlockStart(lines[i])) {
          items[items.length - 1] += ` ${lines[i].trim()}`
          i += 1
          continue
        }
        break
      }
      blocks.push({ type: "list", ordered: true, items: items.map(parseInlineMarkdown) })
      continue
    }

    // Paragraph: collect contiguous non-blank non-block-start lines
    const paraLines: string[] = []
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      paraLines.push(lines[i].trim())
      i += 1
    }
    if (paraLines.length > 0) {
      blocks.push({ type: "paragraph", inlines: parseInlineMarkdown(paraLines.join(" ")) })
    }
  }

  return blocks
}
