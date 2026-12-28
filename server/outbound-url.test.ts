import { describe, expect, test } from "bun:test"
import {
  ALLOW_LAN_HTTP_WAKE_ENV,
  isExactLoopbackHost,
  isLanHttpWakeAllowed,
  isPrivateOrLanHost,
  validateOutboundUrl,
} from "./outbound-url"

describe("isLanHttpWakeAllowed", () => {
  test("is off by default and only enabled by exact value 1", () => {
    expect(isLanHttpWakeAllowed({})).toBe(false)
    expect(isLanHttpWakeAllowed({ [ALLOW_LAN_HTTP_WAKE_ENV]: undefined })).toBe(false)
    expect(isLanHttpWakeAllowed({ [ALLOW_LAN_HTTP_WAKE_ENV]: "" })).toBe(false)
    expect(isLanHttpWakeAllowed({ [ALLOW_LAN_HTTP_WAKE_ENV]: "0" })).toBe(false)
    expect(isLanHttpWakeAllowed({ [ALLOW_LAN_HTTP_WAKE_ENV]: "false" })).toBe(false)
    expect(isLanHttpWakeAllowed({ [ALLOW_LAN_HTTP_WAKE_ENV]: "true" })).toBe(false)
    expect(isLanHttpWakeAllowed({ [ALLOW_LAN_HTTP_WAKE_ENV]: "yes" })).toBe(false)
    expect(isLanHttpWakeAllowed({ [ALLOW_LAN_HTTP_WAKE_ENV]: "1" })).toBe(true)
    expect(isLanHttpWakeAllowed({ [ALLOW_LAN_HTTP_WAKE_ENV]: " 1 " })).toBe(true)
  })
})

describe("isExactLoopbackHost", () => {
  test("matches only exact localhost, 127.0.0.1, and ::1", () => {
    for (const host of ["localhost", "LOCALHOST", "127.0.0.1", "::1", "[::1]"]) {
      expect(isExactLoopbackHost(host)).toBe(true)
    }
    for (const host of [
      "127.0.0.2",
      "foo.localhost",
      ".localhost",
      "localhost.evil.example",
      "192.168.1.10",
      "mac-mini.local",
      "openclaw",
      "",
    ]) {
      expect(isExactLoopbackHost(host)).toBe(false)
    }
  })
})

describe("isPrivateOrLanHost", () => {
  test("accepts loopback, RFC1918, link-local, tailnet CGNAT, private IPv6, .local, internal, and single-label hosts", () => {
    const allowedHosts = [
      // Loopback
      "localhost",
      "127.0.0.1",
      "127.0.0.2",
      "127.255.255.254",
      "::1",
      "[::1]",
      // RFC1918
      "10.0.0.1",
      "10.255.255.254",
      "172.16.0.1",
      "172.24.10.5",
      "172.31.255.254",
      "192.168.0.1",
      "192.168.1.10",
      "192.168.255.254",
      // Link-local
      "169.254.0.1",
      "169.254.169.254",
      "169.254.255.254",
      "fe80::1",
      "[fe80::1]",
      "febf::ffff",
      // Tailnet CGNAT (100.64.0.0/10)
      "100.64.0.1",
      "100.100.100.100",
      "100.127.255.254",
      // IPv6 ULA (fc00::/7, includes Tailscale IPv6 fd7a:115c:a1e0::/48)
      "fc00::1",
      "fd12:3456:789a::1",
      "[fd7a:115c:a1e0::42]",
      // IPv4-mapped IPv6 for private/loopback ranges
      "::ffff:c0a8:10a",
      "[::ffff:192.168.1.10]",
      "::ffff:10.0.0.5",
      "::ffff:100.64.0.1",
      "::ffff:169.254.1.1",
      "::ffff:127.0.0.1",
      // .local and internal suffixes
      "mac-mini.local",
      "MAC-MINI.LOCAL",
      "sub.mac-mini.local",
      "mac-mini.local.",
      "host.docker.internal",
      "receiver.internal",
      "openclaw.lan",
      "box.home.arpa",
      "host.localdomain",
      "agent.localhost",
      // Single-label internal hostnames
      "openclaw",
      "mac-mini",
      "dexter",
      "agent_1",
      "openclaw.",
    ]

    for (const host of allowedHosts) {
      expect(isPrivateOrLanHost(host), `expected private/LAN host: ${host}`).toBe(true)
    }
  })

  test("rejects public IPs, boundary IPs, public domains, and malformed hosts", () => {
    const rejectedHosts = [
      // Unspecified and public IPv4 + range boundaries
      "0.0.0.0",
      "1.1.1.1",
      "8.8.8.8",
      "9.255.255.255",
      "11.0.0.1",
      "126.255.255.255",
      "128.0.0.1",
      "172.15.255.255",
      "172.32.0.1",
      "192.167.255.255",
      "192.169.0.1",
      "169.253.255.255",
      "169.255.0.1",
      "100.63.255.255",
      "100.128.0.1",
      "203.0.113.10",
      "999.0.0.1",
      "010.0.0.1",
      // Public IPv6 + range boundaries + unspecified/multicast
      "::",
      "2001:db8::1",
      "2606:4700:4700::1111",
      "fbff::1",
      "fe00::1",
      "fe7f::1",
      "fec0::1",
      "ff02::1",
      "::ffff:8.8.8.8",
      "::ffff:808:808",
      "::ffff:100.128.0.1",
      ":::1",
      "fe80::1::2",
      // Public domains and spoofed suffixes
      "example.com",
      "receiver.example",
      "foo.local.example.com",
      "localhost.evil.example",
      "192.168.1.10.nip.io",
      "10.0.0.1.example.com",
      "mac-mini.tail1234.ts.net",
      // Malformed / pure-numeric hostnames
      "",
      "   ",
      ".",
      "..",
      ".local",
      ".localhost",
      ".internal",
      "a..b.local",
      "-bad.local",
      "bad-.local",
      "-bad",
      "bad-",
      "12345",
      "3232235786",
    ]

    for (const host of rejectedHosts) {
      expect(isPrivateOrLanHost(host), `expected rejected host: ${host}`).toBe(false)
    }
  })
})

describe("validateOutboundUrl matrix", () => {
  const httpsUrls = [
    "https://receiver.example/wake",
    "https://192.168.1.10:8443/hook",
    "https://100.64.0.5/wake",
    "https://mac-mini.local/hook",
    "https://openclaw/wake",
  ]

  const exactLoopbackHttpUrls = [
    "http://localhost:18765/wake",
    "http://127.0.0.1:8080/hook",
    "http://[::1]:9000/wake",
  ]

  const lanHttpUrls = [
    "http://10.0.0.5:18765/wake",
    "http://172.16.0.10:8080/hook",
    "http://172.31.255.1:8080/hook",
    "http://192.168.1.10:18765/wake",
    "http://169.254.1.20:8080/hook",
    "http://100.64.0.1:18765/wake",
    "http://100.127.255.254:18765/wake",
    "http://127.0.0.2:8080/hook",
    "http://[fe80::1]:18765/wake",
    "http://[fc00::1]:18765/wake",
    "http://[fd7a:115c:a1e0::42]:18765/wake",
    "http://[::ffff:192.168.1.10]:18765/wake",
    "http://mac-mini.local:18765/wake",
    "http://sub.mac-mini.local:18765/wake",
    "http://mac-mini.local.:18765/wake",
    "http://host.docker.internal:18765/wake",
    "http://openclaw.lan:18765/wake",
    "http://receiver.home.arpa:8080/hook",
    "http://agent.localhost:18765/wake",
    "http://openclaw:18765/wake",
    "http://mac-mini:8080/hook",
    "http://my_agent:8080/hook",
  ]

  const alwaysRejectedPublicOrMalformedUrls = [
    "http://receiver.example/wake",
    "http://example.com:8080/hook",
    "http://8.8.8.8/wake",
    "http://1.1.1.1:8080/hook",
    "http://0.0.0.0:8080/hook",
    "http://172.15.255.255/wake",
    "http://172.32.0.1/wake",
    "http://100.63.255.255/wake",
    "http://100.128.0.1/wake",
    "http://169.253.0.1/wake",
    "http://169.255.0.1/wake",
    "http://12345/wake",
    "http://[2001:db8::1]/wake",
    "http://[::]/wake",
    "http://[::ffff:8.8.8.8]/wake",
    "http://foo.local.example.com/wake",
    "http://localhost.evil.example/wake",
    "http://192.168.1.10.nip.io/wake",
    "http://mac-mini.tail1234.ts.net/wake",
    "http://.local:18765/wake",
    "http://.localhost:18765/wake",
    "http://a..b.local/wake",
    "http://-bad.local/wake",
    "http://bad-.local/wake",
    "ftp://192.168.1.10/wake",
    "ws://openclaw/wake",
    "file:///etc/passwd",
    "javascript:alert(1)",
  ]

  const credentialUrls = [
    "https://user:pass@receiver.example/wake",
    "https://user@receiver.example/wake",
    "https://:pass@receiver.example/wake",
    "http://user:pass@localhost:18765/wake",
    "http://user@127.0.0.1:8080/hook",
    "http://user:pass@192.168.1.10:18765/wake",
    "http://user@mac-mini.local:18765/wake",
    "http://:pass@openclaw:18765/wake",
  ]

  test("with flag OFF: accepts https and exact loopback http, rejects private/LAN http, public http, and credentials", () => {
    for (const url of [...httpsUrls, ...exactLoopbackHttpUrls]) {
      expect(validateOutboundUrl(url, { label: "Wake URL", allowLanHttp: false })).toBe(url)
    }

    for (const url of [...lanHttpUrls, ...alwaysRejectedPublicOrMalformedUrls]) {
      expect(
        () => validateOutboundUrl(url, { label: "Wake URL", allowLanHttp: false }),
        `expected flag-off rejection for ${url}`,
      ).toThrow(/must use https/i)
    }

    for (const url of credentialUrls) {
      expect(
        () => validateOutboundUrl(url, { label: "Wake URL", allowLanHttp: false }),
        `expected credential rejection for ${url}`,
      ).toThrow(/embedded credentials/i)
    }
  })

  test("with flag ON: accepts https, loopback, and private/LAN http, still rejects public http and credentials", () => {
    for (const url of [...httpsUrls, ...exactLoopbackHttpUrls, ...lanHttpUrls]) {
      expect(
        validateOutboundUrl(url, { label: "Webhook URL", allowLanHttp: true }),
        `expected flag-on acceptance for ${url}`,
      ).toBe(url)
    }

    for (const url of alwaysRejectedPublicOrMalformedUrls) {
      expect(
        () => validateOutboundUrl(url, { label: "Webhook URL", allowLanHttp: true }),
        `expected flag-on rejection for ${url}`,
      ).toThrow(/must use https/i)
    }

    for (const url of credentialUrls) {
      expect(
        () => validateOutboundUrl(url, { label: "Webhook URL", allowLanHttp: true }),
        `expected flag-on credential rejection for ${url}`,
      ).toThrow(/embedded credentials/i)
    }
  })

  test("enforces maxLength, invalid URL errors, and optional schemeHint", () => {
    expect(() =>
      validateOutboundUrl("not a url", { label: "Wake URL", allowLanHttp: true }),
    ).toThrow("Wake URL must be a valid URL")

    expect(() =>
      validateOutboundUrl("https://receiver.example/abcdefgh", {
        label: "Webhook URL",
        maxLength: 20,
        allowLanHttp: true,
      }),
    ).toThrow("Webhook URL must be at most 20 characters")

    expect(() =>
      validateOutboundUrl("http://receiver.example/wake", {
        label: "Wake URL",
        allowLanHttp: true,
        schemeHint: "; omit wakeUrl to poll instead",
      }),
    ).toThrow("omit wakeUrl to poll instead")
  })
})
