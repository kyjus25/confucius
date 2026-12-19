import * as React from "react"

// ---------- text: markdown-lite (**bold**, *em*, `code`, [link](href)) ----------
export function MarkdownLite({ body }: { body: string }) {
  const parts = body.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g)
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith("**")) return <strong key={i} className="font-semibold text-foreground">{p.slice(2, -2)}</strong>
        if (p.startsWith("`")) return <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{p.slice(1, -1)}</code>
        if (p.startsWith("[")) {
          const m = p.match(/\[([^\]]+)\]\(([^)]+)\)/)!
          return <a key={i} href={m[2]} className="font-medium text-primary underline-offset-4 hover:underline">{m[1]}</a>
        }
        if (p.startsWith("*") && p.endsWith("*") && p.length > 2) return <em key={i}>{p.slice(1, -1)}</em>
        return <React.Fragment key={i}>{p}</React.Fragment>
      })}
    </>
  )
}

