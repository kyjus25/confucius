// Copy text to the clipboard, including on insecure origins.
// navigator.clipboard only exists in secure contexts, so the dev build
// served over plain HTTP on the tailnet has no clipboard API at all.
// Fall back to a temporary textarea + execCommand there. Returns
// whether the copy actually happened; never throws.
export async function copyText(text: string): Promise<boolean> {
  try {
    if (window.isSecureContext && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Clipboard API present but refused; try the fallback below.
  }
  try {
    const ta = document.createElement("textarea")
    ta.value = text
    ta.style.position = "fixed"
    ta.style.top = "-9999px"
    ta.style.opacity = "0"
    ta.style.fontSize = "16px"
    document.body.appendChild(ta)
    ta.focus()
    ta.select()
    ta.setSelectionRange(0, text.length)
    const ok = document.execCommand("copy")
    ta.remove()
    return ok
  } catch {
    return false
  }
}
