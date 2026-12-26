import * as React from "react"
import { isExternalHref, parseInlineMarkdown, parseMarkdown, type InlineNode, type MarkdownBlock } from "@/lib/markdown"
import { cn } from "@/lib/utils"

function renderInlines(nodes: InlineNode[]): React.ReactNode {
  return nodes.map((node, i) => {
    switch (node.type) {
      case "text":
        return <React.Fragment key={i}>{node.text}</React.Fragment>
      case "strong":
        return (
          <strong key={i} className="font-semibold text-foreground">
            {renderInlines(node.children)}
          </strong>
        )
      case "em":
        return <em key={i}>{renderInlines(node.children)}</em>
      case "code":
        return (
          <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] text-foreground [overflow-wrap:anywhere]">
            {node.text}
          </code>
        )
      case "link": {
        const external = isExternalHref(node.href)
        return (
          <a
            key={i}
            href={node.href}
            target={external ? "_blank" : undefined}
            rel={external ? "noopener noreferrer" : undefined}
            className="font-medium text-primary underline-offset-4 hover:underline [overflow-wrap:anywhere]"
          >
            {node.label}
          </a>
        )
      }
    }
  })
}

function renderBlocks(blocks: MarkdownBlock[]): React.ReactNode {
  return blocks.map((block, i) => {
    switch (block.type) {
      case "paragraph":
        return (
          <p key={i} className="leading-relaxed [overflow-wrap:anywhere]">
            {renderInlines(block.inlines)}
          </p>
        )
      case "heading":
        return block.level === 2 ? (
          <h3 key={i} className="pt-1 text-sm font-semibold tracking-tight text-foreground first:pt-0 [overflow-wrap:anywhere]">
            {renderInlines(block.inlines)}
          </h3>
        ) : (
          <h4 key={i} className="pt-0.5 text-[13px] font-semibold text-foreground/90 first:pt-0 [overflow-wrap:anywhere]">
            {renderInlines(block.inlines)}
          </h4>
        )
      case "list": {
        const Tag = block.ordered ? "ol" : "ul"
        return (
          <Tag
            key={i}
            className={cn(
              "space-y-1 pl-5 leading-relaxed marker:text-muted-foreground/70",
              block.ordered ? "list-decimal" : "list-disc",
            )}
          >
            {block.items.map((item, j) => (
              <li key={j} className="[overflow-wrap:anywhere]">
                {renderInlines(item)}
              </li>
            ))}
          </Tag>
        )
      }
      case "blockquote":
        return (
          <blockquote
            key={i}
            className="space-y-2 border-l-2 border-border pl-3 text-muted-foreground"
          >
            {renderBlocks(block.blocks)}
          </blockquote>
        )
      case "code":
        return (
          <pre
            key={i}
            className="max-w-full overflow-x-auto rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs leading-relaxed text-foreground"
          >
            <code data-language={block.language}>{block.code}</code>
          </pre>
        )
    }
  })
}

/** Inline-only safe markdown renderer (**bold**, *em*, `code`, safe [link](href)).
 * Use in row/list/card-face contexts where block elements are inappropriate. */
export function MarkdownLite({ body }: { body: string }) {
  return <>{renderInlines(parseInlineMarkdown(body))}</>
}

/** Block-level safe markdown renderer (paragraphs, ##/### headings, lists,
 * blockquotes, fenced code, inline formatting). Never renders raw HTML. */
export function Markdown({ body, className }: { body: string; className?: string }) {
  const blocks = React.useMemo(() => parseMarkdown(body), [body])
  if (blocks.length === 0) return null
  return <div className={cn("min-w-0 space-y-2.5 text-sm text-muted-foreground", className)}>{renderBlocks(blocks)}</div>
}
