// SQLite FTS5 indexing, block text extraction, tokenization, match hints,
// and plain-text snippet generation for GET /api/search.
// Standalone module (takes a Database handle) to avoid db.ts <-> store.ts cycles.

import type { Database } from "bun:sqlite"
import { SEARCH_SNIPPET_MAX_CHARS, type Card, type SearchMatchField } from "../src/lib/types"

export interface CardSearchDoc {
  title: string
  short_title: string
  summary: string
  tags: string
  components_text: string
  chat_text: string
  history_text: string
}

export const SEARCH_FTS_SCHEMA = `
CREATE VIRTUAL TABLE IF NOT EXISTS cards_fts USING fts5(
  card_id UNINDEXED,
  title,
  short_title,
  summary,
  tags,
  components_text,
  chat_text,
  history_text,
  tokenize = 'unicode61'
);
CREATE TRIGGER IF NOT EXISTS trg_cards_fts_delete AFTER DELETE ON cards BEGIN
  DELETE FROM cards_fts WHERE card_id = OLD.id;
END;
`

const SKIP_BLOCK_KEYS = new Set([
  "type",
  "tone",
  "align",
  "variant",
  "kind",
  "optionId",
  "attachment_id",
  "href",
  "src",
  "language",
  "x",
  "sparkline",
  "highlightLines",
  "lineNumbers",
  "maxLines",
  "done",
  "recommended",
  "added",
  "removed",
])

const MAX_WALK_DEPTH = 12

function collectStrings(value: unknown, out: string[], depth: number): void {
  if (depth > MAX_WALK_DEPTH || value === null || value === undefined) return
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (trimmed) out.push(trimmed)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, depth + 1)
    return
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>
    const hasLabel = typeof obj.label === "string"
    for (const [k, v] of Object.entries(obj)) {
      if (SKIP_BLOCK_KEYS.has(k)) continue
      // Skip internal column/series keys on table/chart schemas while keeping key_value.items[].key.
      if (k === "key" && hasLabel) continue
      collectStrings(v, out, depth + 1)
    }
  }
}

/** Extract searchable plain text from a card's components[] JSON blocks.
 * Safe on legacy, malformed, or unknown block shapes. */
export function extractBlockText(components: unknown): string {
  const parts: string[] = []
  collectStrings(components, parts, 0)
  return parts.join(" ").replace(/\s+/g, " ").trim()
}

/** Convert text (possibly containing markdown subset or raw angle brackets)
 * into clean single-line plain text with no HTML markup. */
export function normalizePlainText(raw: string): string {
  if (!raw) return ""
  return raw
    // Markdown links: [label](href) -> label
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    // Fenced code markers
    .replace(/```[a-z0-9_-]*/gi, " ")
    // Strip any HTML-like tags so snippets never emit HTML
    .replace(/<[^>]*>/g, " ")
    // Inline markdown formatting tokens
    .replace(/[`*_~]+/g, "")
    // Leading markdown heading / quote / list markers
    .replace(/(^|\n)\s*(?:#{1,6}\s+|>\s+|[-*+]\s+)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

const TOKEN_RE = /[\p{L}\p{N}]+/gu

/** Extract lowercase Unicode alphanumeric tokens matching FTS5 unicode61. */
export function extractSearchTokens(input: string): string[] {
  const matches = input.match(TOKEN_RE)
  if (!matches) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const m of matches) {
    const lower = m.toLowerCase()
    if (!seen.has(lower)) {
      seen.add(lower)
      out.push(lower)
    }
  }
  return out
}

/** Build a syntax-safe FTS5 AND prefix query from extracted tokens.
 * Tokens contain only Unicode letters/digits so quoting cannot fail. */
export function buildFtsQuery(tokens: string[]): string {
  return tokens.map((t) => `"${t}"*`).join(" ")
}

function fieldMatchesAnyToken(text: string, tokens: string[]): number {
  if (!text || tokens.length === 0) return 0
  const words = text.match(TOKEN_RE)
  if (!words || words.length === 0) return 0
  const lowerWords = words.map((w) => w.toLowerCase())
  let matchedCount = 0
  for (const token of tokens) {
    if (lowerWords.some((w) => w.startsWith(token))) matchedCount++
  }
  return matchedCount
}

export function buildCardSearchDoc(card: Pick<Card, "title" | "short_title" | "summary" | "tags" | "components" | "chat" | "history">): CardSearchDoc {
  return {
    title: card.title ?? "",
    short_title: card.short_title ?? "",
    summary: card.summary ?? "",
    tags: Array.isArray(card.tags) ? card.tags.join(" ") : "",
    components_text: extractBlockText(card.components),
    chat_text: Array.isArray(card.chat) ? card.chat.map((m) => m.body).filter(Boolean).join(" ") : "",
    history_text: Array.isArray(card.history) ? card.history.map((h) => h.note).filter(Boolean).join(" ") : "",
  }
}

export function detectMatchedFields(
  doc: CardSearchDoc,
  tokens: string[],
): { matchedIn: SearchMatchField[]; titleMatchTier: number } {
  if (tokens.length === 0) return { matchedIn: [], titleMatchTier: 0 }
  const matchedIn: SearchMatchField[] = []
  const titleHits = fieldMatchesAnyToken(`${doc.title} ${doc.short_title}`, tokens)
  const titleMatchTier = titleHits === 0 ? 0 : titleHits >= tokens.length ? 2 : 1
  if (titleHits > 0) matchedIn.push("title")
  if (fieldMatchesAnyToken(doc.summary, tokens) > 0) matchedIn.push("summary")
  if (fieldMatchesAnyToken(doc.tags, tokens) > 0) matchedIn.push("tags")
  if (fieldMatchesAnyToken(doc.components_text, tokens) > 0) matchedIn.push("components")
  if (fieldMatchesAnyToken(doc.chat_text, tokens) > 0) matchedIn.push("chat")
  if (fieldMatchesAnyToken(doc.history_text, tokens) > 0) matchedIn.push("history")
  return { matchedIn, titleMatchTier }
}

function findFirstTokenIndex(plain: string, tokens: string[]): number {
  if (!plain || tokens.length === 0) return -1
  let earliest = -1
  const re = new RegExp(TOKEN_RE.source, "gu")
  for (const match of plain.matchAll(re)) {
    const word = match[0].toLowerCase()
    if (tokens.some((t) => word.startsWith(t))) {
      earliest = match.index ?? -1
      break
    }
  }
  return earliest
}

function truncateWindow(plain: string, matchIdx: number, maxChars: number): string {
  if (plain.length <= maxChars) return plain
  const ellipsis = "..."
  if (matchIdx < 0 || matchIdx < maxChars - 30) {
    const budget = maxChars - ellipsis.length
    let end = plain.lastIndexOf(" ", budget)
    if (end < Math.floor(budget * 0.5)) end = budget
    return `${plain.slice(0, end).trimEnd()}${ellipsis}`
  }
  const lead = 40
  let start = Math.max(0, matchIdx - lead)
  if (start > 0) {
    const spaceAfter = plain.indexOf(" ", start)
    if (spaceAfter !== -1 && spaceAfter < matchIdx) start = spaceAfter + 1
  }
  const hasPrefix = start > 0
  const prefix = hasPrefix ? ellipsis : ""
  const maxBody = maxChars - prefix.length
  let slice = plain.slice(start)
  if (slice.length <= maxBody) return `${prefix}${slice}`.slice(0, maxChars)
  const budget = maxBody - ellipsis.length
  let end = slice.lastIndexOf(" ", budget)
  if (end < Math.floor(budget * 0.5)) end = budget
  slice = slice.slice(0, end).trimEnd()
  return `${prefix}${slice}${ellipsis}`.slice(0, maxChars)
}

/** Build a clean plain-text snippet (<= 160 chars, no HTML) for a search hit. */
export function buildSearchSnippet(
  doc: CardSearchDoc,
  matchedIn: SearchMatchField[],
  tokens: string[],
  maxChars = SEARCH_SNIPPET_MAX_CHARS,
): string {
  let source = ""
  if (tokens.length > 0) {
    if (matchedIn.includes("summary")) source = doc.summary
    else if (matchedIn.includes("components")) source = doc.components_text
    else if (matchedIn.includes("chat")) source = doc.chat_text
    else if (matchedIn.includes("history")) source = doc.history_text
  }
  if (!source) {
    source = doc.summary || doc.components_text || doc.chat_text || doc.history_text || doc.tags || doc.title
  }
  const plain = normalizePlainText(source)
  if (!plain) return ""
  const idx = tokens.length > 0 ? findFirstTokenIndex(plain, tokens) : -1
  return truncateWindow(plain, idx, maxChars)
}

export function syncCardSearchIndex(db: Database, card: Card): void {
  const doc = buildCardSearchDoc(card)
  db.prepare("DELETE FROM cards_fts WHERE card_id = ?").run(card.id)
  db.prepare(
    `INSERT INTO cards_fts (card_id, title, short_title, summary, tags, components_text, chat_text, history_text)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    card.id,
    doc.title,
    doc.short_title,
    doc.summary,
    doc.tags,
    doc.components_text,
    doc.chat_text,
    doc.history_text,
  )
}

const parseJsonSafe = <T,>(raw: unknown, fallback: T): T => {
  if (raw == null) return fallback
  try {
    return JSON.parse(String(raw)) as T
  } catch {
    return fallback
  }
}

/** Populate cards_fts from existing cards, chat_messages, and card_history.
 * Caller may invoke this inside an existing transaction. */
export function populateSearchIndex(db: Database): void {
  const cards = db
    .prepare("SELECT id, title, short_title, summary, tags, components FROM cards")
    .all() as {
      id: string
      title: string
      short_title: string | null
      summary: string
      tags: string
      components: string
    }[]

  const chatMap = new Map<string, string[]>()
  const chats = db.prepare("SELECT card_id, body FROM chat_messages ORDER BY card_id, at, rowid").all() as {
    card_id: string
    body: string
  }[]
  for (const c of chats) {
    if (!c.body) continue
    const arr = chatMap.get(c.card_id)
    if (arr) arr.push(c.body)
    else chatMap.set(c.card_id, [c.body])
  }

  const histMap = new Map<string, string[]>()
  const hists = db.prepare("SELECT card_id, note FROM card_history ORDER BY card_id, id").all() as {
    card_id: string
    note: string
  }[]
  for (const h of hists) {
    if (!h.note) continue
    const arr = histMap.get(h.card_id)
    if (arr) arr.push(h.note)
    else histMap.set(h.card_id, [h.note])
  }

  db.exec("DELETE FROM cards_fts")
  const ins = db.prepare(
    `INSERT INTO cards_fts (card_id, title, short_title, summary, tags, components_text, chat_text, history_text)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const c of cards) {
    const tags = parseJsonSafe<string[]>(c.tags, []).join(" ")
    const componentsText = extractBlockText(parseJsonSafe<unknown[]>(c.components, []))
    const chatText = (chatMap.get(c.id) ?? []).join(" ")
    const historyText = (histMap.get(c.id) ?? []).join(" ")
    ins.run(c.id, c.title ?? "", c.short_title ?? "", c.summary ?? "", tags, componentsText, chatText, historyText)
  }
}

/** Rebuild cards_fts from existing cards, chat_messages, and card_history. */
export function backfillSearchIndex(db: Database): void {
  const tx = db.transaction(() => {
    populateSearchIndex(db)
  })
  tx()
}
