import * as React from "react"

const hasFiles = (dt: DataTransfer | null) => Boolean(dt && Array.from(dt.types).includes("Files"))

/** Files from a drop, leaving out folders (browsers expose those as unreadable files). */
export function filesFromDrop(dt: DataTransfer): File[] {
  const items = Array.from(dt.items ?? []).filter((i) => i.kind === "file")
  if (!items.length) return Array.from(dt.files)
  return items.flatMap((i) => {
    if (i.webkitGetAsEntry?.()?.isDirectory) return []
    const file = i.getAsFile()
    return file ? [file] : []
  })
}

/** Drop target props plus whether files are currently held over the target. */
export function useFileDrop(onFiles: (files: File[]) => void, disabled = false) {
  const [dragging, setDragging] = React.useState(false)

  // A drop that misses the target would make the browser open the file and
  // leave the app, so swallow file drops elsewhere while a target is mounted.
  React.useEffect(() => {
    if (disabled) return
    const guard = (e: DragEvent) => {
      if (e.defaultPrevented || !hasFiles(e.dataTransfer)) return
      e.preventDefault()
      if (e.type === "dragover" && e.dataTransfer) e.dataTransfer.dropEffect = "none"
    }
    window.addEventListener("dragover", guard)
    window.addEventListener("drop", guard)
    return () => {
      window.removeEventListener("dragover", guard)
      window.removeEventListener("drop", guard)
    }
  }, [disabled])

  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if (disabled || !hasFiles(e.dataTransfer)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = "copy"
      setDragging(true)
    },
    onDragLeave: (e: React.DragEvent) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
      setDragging(false)
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e.dataTransfer)) return
      e.preventDefault()
      setDragging(false)
      if (disabled) return
      const files = filesFromDrop(e.dataTransfer)
      if (files.length) onFiles(files)
    },
  }

  return { dragging: dragging && !disabled, dropProps }
}
