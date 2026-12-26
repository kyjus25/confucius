// Generate PWA PNG icons and favicon.ico from the public/favicon.svg sunrise
// design using only Bun/Node stdlib (node:zlib). Re-run with:
// bun scripts/generate-icons.ts

import { deflateSync } from "node:zlib"
import { writeFileSync } from "node:fs"
import { join } from "node:path"

type RGBA = [number, number, number, number]

const NAVY: RGBA = [0x23, 0x28, 0x42, 0xff]
const SUN: RGBA = [0xee, 0x7d, 0x2d, 0xff]
const HORIZON: RGBA = [0xf5, 0xef, 0xe6, 0xff]
const WHITE: RGBA = [0xff, 0xff, 0xff, 0xff]
const CLEAR: RGBA = [0, 0, 0, 0]

// CRC32 table for PNG chunks.
const CRC_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[n] = c >>> 0
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

function encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const stride = width * 4 + 1
  const raw = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0 // filter: None
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1)
  }
  const ihdr = new Uint8Array(13)
  const ihdrView = new DataView(ihdr.buffer)
  ihdrView.setUint32(0, width)
  ihdrView.setUint32(4, height)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type: RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  const c1 = chunk("IHDR", ihdr)
  const c2 = chunk("IDAT", deflateSync(raw, { level: 9 }))
  const c3 = chunk("IEND", new Uint8Array(0))
  const out = new Uint8Array(sig.length + c1.length + c2.length + c3.length)
  let off = 0
  for (const part of [sig, c1, c2, c3]) {
    out.set(part, off)
    off += part.length
  }
  return out
}

function inRoundedRect(x: number, y: number, r: number): boolean {
  if (x < 0 || x > 32 || y < 0 || y > 32) return false
  const cx = x < r ? r : x > 32 - r ? 32 - r : x
  const cy = y < r ? r : y > 32 - r ? 32 - r : y
  const dx = x - cx
  const dy = y - cy
  return dx * dx + dy * dy <= r * r
}

function inSunrise(x: number, y: number): boolean {
  // Matches <path d="M8 20a8 8 0 0 1 16 0"/>
  if (y > 20) return false
  const dx = x - 16
  const dy = y - 20
  return dx * dx + dy * dy <= 64
}

function inHorizon(x: number, y: number): boolean {
  // Matches <path d="M5 22.5h22" stroke-width="2" stroke-linecap="round"/>
  const cx = Math.max(5, Math.min(27, x))
  const dx = x - cx
  const dy = y - 22.5
  return dx * dx + dy * dy <= 1
}

type Variant = "standard" | "maskable" | "apple" | "badge"

function sample(u: number, v: number, variant: Variant): RGBA {
  // Map to 32x32 design space.
  const x = u * 32
  const y = v * 32

  if (variant === "badge") {
    // Monochrome alpha silhouette for Android notification status-bar badge.
    const bx = (x - 16) / 1.1 + 16
    const by = (y - 16) / 1.1 + 16
    return inSunrise(bx, by) || inHorizon(bx, by) ? WHITE : CLEAR
  }

  if (variant === "standard" && !inRoundedRect(x, y, 8)) return CLEAR

  // Maskable icons keep the artwork inside the W3C 80% safe-zone circle.
  const scale = variant === "maskable" ? 0.78 : 1
  const sx = (x - 16) / scale + 16
  const sy = (y - 16) / scale + 16

  if (inHorizon(sx, sy)) return HORIZON
  if (inSunrise(sx, sy)) return SUN
  return NAVY
}

function render(size: number, variant: Variant): Uint8Array {
  const rgba = new Uint8Array(size * size * 4)
  const ss = 4 // 4x4 supersampling for crisp edges
  const inv = 1 / (ss * ss)
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (px + (sx + 0.5) / ss) / size
          const v = (py + (sy + 0.5) / ss) / size
          const [sr, sg, sb, sa] = sample(u, v, variant)
          const alpha = sa / 255
          r += sr * alpha
          g += sg * alpha
          b += sb * alpha
          a += sa
        }
      }
      const idx = (py * size + px) * 4
      const outA = a * inv
      if (outA > 0) {
        const unpremul = 255 / outA
        rgba[idx] = Math.min(255, Math.round(r * inv * unpremul))
        rgba[idx + 1] = Math.min(255, Math.round(g * inv * unpremul))
        rgba[idx + 2] = Math.min(255, Math.round(b * inv * unpremul))
        rgba[idx + 3] = Math.min(255, Math.round(outA))
      }
    }
  }
  return encodePng(size, size, rgba)
}

function encodeIco(entries: { size: number; png: Uint8Array }[]): Uint8Array {
  const headerSize = 6
  const dirEntrySize = 16
  const dataStart = headerSize + entries.length * dirEntrySize
  let totalSize = dataStart
  for (const entry of entries) totalSize += entry.png.length

  const out = new Uint8Array(totalSize)
  const view = new DataView(out.buffer)
  view.setUint16(0, 0, true) // reserved
  view.setUint16(2, 1, true) // type: ICO
  view.setUint16(4, entries.length, true) // image count

  let offset = dataStart
  for (let i = 0; i < entries.length; i++) {
    const { size, png } = entries[i]
    const dirOff = headerSize + i * dirEntrySize
    out[dirOff] = size >= 256 ? 0 : size
    out[dirOff + 1] = size >= 256 ? 0 : size
    out[dirOff + 2] = 0 // color palette count
    out[dirOff + 3] = 0 // reserved
    view.setUint16(dirOff + 4, 1, true) // color planes
    view.setUint16(dirOff + 6, 32, true) // bits per pixel (RGBA)
    view.setUint32(dirOff + 8, png.length, true) // image data size
    view.setUint32(dirOff + 12, offset, true) // offset from start of file
    out.set(png, offset)
    offset += png.length
  }
  return out
}

const publicDir = join(import.meta.dir, "..", "public")
const targets: [string, number, Variant][] = [
  ["icon-192-v2.png", 192, "standard"],
  ["icon-512-v2.png", 512, "standard"],
  ["icon-maskable-512-v2.png", 512, "maskable"],
  ["apple-touch-icon-v2.png", 180, "apple"],
  ["badge-96-v2.png", 96, "badge"],
]

for (const [name, size, variant] of targets) {
  const png = render(size, variant)
  writeFileSync(join(publicDir, name), png)
  console.log(`wrote public/${name} (${size}x${size}, ${png.length} bytes)`)
}

const icoEntries = [32, 16].map((size) => ({ size, png: render(size, "standard") }))
const ico = encodeIco(icoEntries)
writeFileSync(join(publicDir, "favicon.ico"), ico)
console.log(`wrote public/favicon.ico (32x32 + 16x16, ${ico.length} bytes)`)
