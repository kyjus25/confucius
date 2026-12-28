// Shared outbound notification URL validation for self-enrollment wake URLs
// and owner-managed webhooks.
//
// Default policy: https:// everywhere, plus http:// for exact loopback hosts
// (localhost, 127.0.0.1, ::1) for local development.
//
// Owner-controlled LAN mode (CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1, off by default):
// also permits http:// when the host is private/LAN (RFC1918, link-local,
// tailnet CGNAT 100.64.0.0/10, IPv6 ULA/link-local, loopback, .local, or a
// single-label/internal hostname). Public http:// and embedded credentials
// remain rejected in all modes.

import { badRequest } from "./errors"

export const ALLOW_LAN_HTTP_WAKE_ENV = "CONFUCIUS_ALLOW_LAN_HTTP_WAKE"

const INTERNAL_HOSTNAME_SUFFIXES = [
  ".local",
  ".internal",
  ".lan",
  ".home.arpa",
  ".localdomain",
  ".localhost",
] as const

const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const SINGLE_LABEL_HOST_RE = /^[a-z0-9](?:[a-z0-9_-]{0,61}[a-z0-9])?$/

export interface OutboundUrlOptions {
  /** Label used in error messages (e.g. "Wake URL" or "Webhook URL"). */
  label: string
  /** Optional hard max length on the trimmed URL. */
  maxLength?: number
  /** Explicit override for CONFUCIUS_ALLOW_LAN_HTTP_WAKE (defaults to env). */
  allowLanHttp?: boolean
  /** Optional hint appended to scheme/host rejection errors. */
  schemeHint?: string
}

/** True when the owner explicitly enabled LAN/private HTTP wake and webhook URLs. */
export function isLanHttpWakeAllowed(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env[ALLOW_LAN_HTTP_WAKE_ENV]?.trim() === "1"
}

function stripHostBrackets(hostname: string): string {
  const trimmed = hostname.trim().toLowerCase()
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

function parseIpv4(host: string): [number, number, number, number] | null {
  const parts = host.split(".")
  if (parts.length !== 4) return null
  const out: number[] = []
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null
    const n = Number(part)
    if (n > 255) return null
    out.push(n)
  }
  return [out[0]!, out[1]!, out[2]!, out[3]!]
}

function isPrivateOrLanIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets
  // Loopback: 127.0.0.0/8
  if (a === 127) return true
  // RFC 1918: 10.0.0.0/8
  if (a === 10) return true
  // RFC 1918: 172.16.0.0/12
  if (a === 172 && b >= 16 && b <= 31) return true
  // RFC 1918: 192.168.0.0/16
  if (a === 192 && b === 168) return true
  // Link-local (RFC 3927): 169.254.0.0/16
  if (a === 169 && b === 254) return true
  // Tailnet / CGNAT (RFC 6598): 100.64.0.0/10
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

function parseIpv6(rawHost: string): number[] | null {
  let host = rawHost
  if (!host.includes(":")) return null

  // Support dotted-quad IPv4-mapped form (e.g. ::ffff:192.168.1.10) if passed directly.
  const lastColon = host.lastIndexOf(":")
  const tail = host.slice(lastColon + 1)
  if (tail.includes(".")) {
    const ipv4 = parseIpv4(tail)
    if (!ipv4) return null
    const hi = ((ipv4[0] << 8) | ipv4[1]).toString(16)
    const lo = ((ipv4[2] << 8) | ipv4[3]).toString(16)
    host = `${host.slice(0, lastColon + 1)}${hi}:${lo}`
  }

  const doubleColonParts = host.split("::")
  if (doubleColonParts.length > 2) return null

  const parseGroups = (segment: string): number[] | null => {
    if (!segment) return []
    const groups = segment.split(":")
    const nums: number[] = []
    for (const group of groups) {
      if (!/^[0-9a-f]{1,4}$/i.test(group)) return null
      nums.push(Number.parseInt(group, 16))
    }
    return nums
  }

  if (doubleColonParts.length === 1) {
    const groups = parseGroups(doubleColonParts[0]!)
    return groups && groups.length === 8 ? groups : null
  }

  const left = parseGroups(doubleColonParts[0]!)
  const right = parseGroups(doubleColonParts[1]!)
  if (!left || !right) return null
  const missing = 8 - (left.length + right.length)
  if (missing < 1) return null
  return [...left, ...new Array<number>(missing).fill(0), ...right]
}

function isPrivateOrLanIpv6(words: number[]): boolean {
  // Loopback: ::1
  if (
    words[0] === 0 &&
    words[1] === 0 &&
    words[2] === 0 &&
    words[3] === 0 &&
    words[4] === 0 &&
    words[5] === 0 &&
    words[6] === 0 &&
    words[7] === 1
  ) {
    return true
  }
  // IPv4-mapped IPv6: ::ffff:0:0/96
  if (
    words[0] === 0 &&
    words[1] === 0 &&
    words[2] === 0 &&
    words[3] === 0 &&
    words[4] === 0 &&
    words[5] === 0xffff
  ) {
    const octets: [number, number, number, number] = [
      (words[6]! >> 8) & 0xff,
      words[6]! & 0xff,
      (words[7]! >> 8) & 0xff,
      words[7]! & 0xff,
    ]
    return isPrivateOrLanIpv4(octets)
  }
  const first = words[0]!
  // Link-local (RFC 4291): fe80::/10
  if ((first & 0xffc0) === 0xfe80) return true
  // Unique Local Address (RFC 4193, includes Tailscale IPv6): fc00::/7
  if ((first & 0xfe00) === 0xfc00) return true
  return false
}

/** Exact loopback check used when LAN HTTP mode is off (default). */
export function isExactLoopbackHost(hostname: string): boolean {
  const host = stripHostBrackets(hostname)
  return host === "localhost" || host === "127.0.0.1" || host === "::1"
}

/** True when hostname is a private/LAN IP or internal/single-label DNS host. */
export function isPrivateOrLanHost(hostname: string): boolean {
  const host = stripHostBrackets(hostname)
  if (!host) return false

  if (host.includes(":")) {
    const ipv6 = parseIpv6(host)
    return ipv6 !== null && isPrivateOrLanIpv6(ipv6)
  }

  // Reject malformed leading or consecutive dots before stripping a single trailing root dot.
  if (host.startsWith(".") || host.includes("..")) return false
  const normalized = host.endsWith(".") ? host.slice(0, -1) : host
  if (!normalized || normalized.length > 253) return false

  const ipv4 = parseIpv4(normalized)
  if (ipv4) return isPrivateOrLanIpv4(ipv4)

  if (!normalized.includes(".")) {
    // Pure numeric single-label hosts parse as IPv4 integers in URL parsers; never treat as LAN names.
    if (/^\d+$/.test(normalized)) return false
    return SINGLE_LABEL_HOST_RE.test(normalized)
  }

  const labels = normalized.split(".")
  if (labels.some((label) => !DNS_LABEL_RE.test(label))) return false

  return INTERNAL_HOSTNAME_SUFFIXES.some((suffix) => normalized.endsWith(suffix))
}

/** Validate an outbound wake or webhook URL and return its trimmed string. */
export function validateOutboundUrl(raw: string, opts: OutboundUrlOptions): string {
  const trimmed = raw.trim()
  if (opts.maxLength !== undefined && trimmed.length > opts.maxLength) {
    throw badRequest(`${opts.label} must be at most ${opts.maxLength} characters`)
  }
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw badRequest(`${opts.label} must be a valid URL`)
  }
  if (url.username || url.password) {
    throw badRequest(`${opts.label} must not include embedded credentials`)
  }
  if (url.protocol === "https:") return trimmed

  const allowLanHttp = opts.allowLanHttp ?? isLanHttpWakeAllowed()
  if (url.protocol === "http:") {
    if (isExactLoopbackHost(url.hostname)) return trimmed
    if (allowLanHttp && isPrivateOrLanHost(url.hostname)) return trimmed
  }

  const hint = opts.schemeHint ?? ""
  if (allowLanHttp) {
    throw badRequest(
      `${opts.label} must use https (http is allowed only for loopback and private/LAN hosts)${hint}`,
    )
  }
  throw badRequest(
    `${opts.label} must use https (http is allowed only for localhost, 127.0.0.1, or ::1; set ${ALLOW_LAN_HTTP_WAKE_ENV}=1 for private/LAN hosts)${hint}`,
  )
}
