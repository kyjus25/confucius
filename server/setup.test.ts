import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const tempDir = mkdtempSync(join(tmpdir(), "confucius-setup-"))
const prevDbPath = process.env.CONFUCIUS_DB_PATH
const prevDataDir = process.env.DATA_DIR
const prevAllowLanHttp = process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE

// Ensure this suite gets its own SQLite database even when bun test runs
// multiple test files in the same process.
const g = globalThis as typeof globalThis & {
  __confuciusDb?: { close?: () => void }
  __confuciusMigrated?: boolean
  __confuciusMigratedVersion?: number
}
g.__confuciusDb?.close?.()
delete g.__confuciusDb
delete g.__confuciusMigrated
delete g.__confuciusMigratedVersion

process.env.CONFUCIUS_DB_PATH = join(tempDir, "test.db")
process.env.DATA_DIR = tempDir

const db = await import("./db")
const enrollHandler = (await import("./routes/api/agents/enroll.post")).default

beforeEach(() => {
  db.wipeEverything()
})

afterAll(() => {
  g.__confuciusDb?.close?.()
  delete g.__confuciusDb
  delete g.__confuciusMigrated
  delete g.__confuciusMigratedVersion
  if (prevDbPath === undefined) delete process.env.CONFUCIUS_DB_PATH
  else process.env.CONFUCIUS_DB_PATH = prevDbPath
  if (prevDataDir === undefined) delete process.env.DATA_DIR
  else process.env.DATA_DIR = prevDataDir
  if (prevAllowLanHttp === undefined) delete process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE
  else process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE = prevAllowLanHttp
  rmSync(tempDir, { recursive: true, force: true })
})

describe("completeSetup", () => {
  test("mints a single-use enrollment token and returns expected shape when no manual agents are added", () => {
    const before = Date.now()
    const result = db.completeSetup({ firstName: "Justin", lastName: "Test" })
    const after = Date.now()

    expect(result.ownerToken).toMatch(/^cfx_owner_/)
    expect(result.agentToken).toBeNull()
    expect(result.agentId).toBeNull()
    expect(result.agents).toEqual([])
    expect(result.enrollmentToken).toMatch(/^cfx_enroll_/)
    expect(typeof result.enrollmentTokenExpiresAt).toBe("string")

    const expiresMs = Date.parse(result.enrollmentTokenExpiresAt!)
    const dayMs = 24 * 60 * 60 * 1000
    expect(expiresMs).toBeGreaterThanOrEqual(before + dayMs - 1000)
    expect(expiresMs).toBeLessThanOrEqual(after + dayMs + 1000)

    // Owner token authenticates; enrollment token is not an API key.
    expect(db.meForKey(result.ownerToken)?.role).toBe("owner")
    expect(db.meForKey(result.enrollmentToken)).toBeNull()

    // Enrollment token redeems exactly once via the existing redeem path.
    expect(db.redeemEnrollmentToken(result.enrollmentToken)).toBe(true)
    expect(db.redeemEnrollmentToken(result.enrollmentToken)).toBe(false)

    // Redeemed self-enrollment creates a scoped agent key and optional wake secret.
    const enrolled = db.createAgent(
      { name: "Dexter", description: "Primary agent", wakeUrl: "https://example.test/wake" },
      { generateWakeSecret: true },
    )
    expect(enrolled.token).toMatch(/^cfx_/)
    expect(enrolled.wakeSecret).toMatch(/^cfw_/)
    expect(db.meForKey(enrolled.token)).toMatchObject({ role: "agent", id: enrolled.id })
    expect(db.meForKey(enrolled.wakeSecret)).toBeNull()
  })

  test("does not mint an enrollment token when manual agents are created during setup", () => {
    const result = db.completeSetup({
      firstName: "Justin",
      // Owner-added agents may still use a plain-http LAN/tailnet wake
      // URL; the https gate applies to self-enrollment only.
      agents: [{ name: "Sage", wakeUrl: "http://192.168.1.10:18765/wake" }],
    })

    expect(result.agents).toHaveLength(1)
    expect(result.agentId).toBe(result.agents[0]!.id)
    expect(result.agentToken).toBe(result.agents[0]!.token)
    expect(result.enrollmentToken).toBeNull()
    expect(result.enrollmentTokenExpiresAt).toBeNull()

    // Second setup attempt is rejected.
    expect(() => db.completeSetup({ firstName: "Again" })).toThrow("Setup already complete")
  })
})

describe("assertEnrollableWakeUrl", () => {
  test("accepts https and omitted wake URLs", () => {
    expect(() => db.assertEnrollableWakeUrl("https://receiver.example/wake")).not.toThrow()
    expect(() => db.assertEnrollableWakeUrl(undefined)).not.toThrow()
    expect(() => db.assertEnrollableWakeUrl("")).not.toThrow()
    expect(() => db.assertEnrollableWakeUrl("   ")).not.toThrow()
  })

  test("accepts http only for exact loopback hosts", () => {
    for (const url of [
      "http://localhost:18765/wake",
      "http://127.0.0.1:18765/wake",
      "http://[::1]:18765/wake",
    ]) {
      expect(() => db.assertEnrollableWakeUrl(url)).not.toThrow()
    }
  })

  test("rejects plain http, .localhost subdomains, and other schemes with a clear 400 error", () => {
    for (const url of [
      "http://receiver.example/wake",
      "http://192.168.1.10:18765/wake",
      "http://.localhost:18765/wake",
      "http://foo.localhost:18765/wake",
      "http://localhost.evil.example/wake",
      "ftp://receiver.example/wake",
      "ws://receiver.example/wake",
    ]) {
      let caught: any
      try {
        db.assertEnrollableWakeUrl(url)
      } catch (e) {
        caught = e
      }
      expect(caught).toBeInstanceOf(Error)
      expect(caught.message).toContain("Wake URL must use https")
      expect(caught.status).toBe(400)
    }
    expect(() => db.assertEnrollableWakeUrl("not a url")).toThrow("Wake URL must be a valid URL")
  })

  test("rejects embedded credentials for any scheme with a clear 400 error", () => {
    for (const url of [
      "https://user:pass@receiver.example/wake",
      "https://user@receiver.example/wake",
      "https://:pass@receiver.example/wake",
      "http://user:pass@localhost:18765/wake",
    ]) {
      let caught: any
      try {
        db.assertEnrollableWakeUrl(url)
      } catch (e) {
        caught = e
      }
      expect(caught).toBeInstanceOf(Error)
      expect(caught.message).toContain("Wake URL must not include embedded credentials")
      expect(caught.status).toBe(400)
    }
  })
})

describe("POST /api/agents/enroll", () => {
  test("validates wakeUrl before redeeming the single-use enrollment token", async () => {
    const setup = db.completeSetup({ firstName: "Justin", lastName: "Test" })
    const enrollmentToken = setup.enrollmentToken!
    const callEnroll = (body: Record<string, unknown>) =>
      enrollHandler({
        req: new Request("http://localhost/api/agents/enroll", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      } as any) as Promise<Response>

    // Rejected wake URLs return 400 and leave the single-use token intact.
    for (const badWakeUrl of [
      "http://receiver.example/wake",
      "http://foo.localhost:18765/wake",
      "https://user:pass@receiver.example/wake",
    ]) {
      const res = await callEnroll({ name: "Dexter", wakeUrl: badWakeUrl, enrollmentToken })
      expect(res.status).toBe(400)
    }

    // Same token still succeeds with a valid https wakeUrl.
    const okRes = await callEnroll({
      name: "Dexter",
      wakeUrl: "https://receiver.example/wake",
      enrollmentToken,
    })
    expect(okRes.status).toBe(200)
    const okJson = (await okRes.json()) as { id: string; token: string; wakeSecret?: string }
    expect(okJson.token).toMatch(/^cfx_/)
    expect(okJson.wakeSecret).toMatch(/^cfw_/)

    // Token is now consumed and cannot be reused.
    const reuseRes = await callEnroll({
      name: "Dexter 2",
      wakeUrl: "https://receiver.example/wake",
      enrollmentToken,
    })
    expect(reuseRes.status).toBe(401)
  })

  test("permits private/LAN http wakeUrl during enrollment only when CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1", async () => {
    const setup = db.completeSetup({ firstName: "Justin", lastName: "Test" })
    const enrollmentToken = setup.enrollmentToken!
    const callEnroll = (body: Record<string, unknown>) =>
      enrollHandler({
        req: new Request("http://localhost/api/agents/enroll", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      } as any) as Promise<Response>

    delete process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE
    try {
      // Flag off: LAN http wakeUrl is rejected without burning the single-use token.
      const deniedRes = await callEnroll({
        name: "Dexter",
        wakeUrl: "http://192.168.1.10:18765/wake",
        enrollmentToken,
      })
      expect(deniedRes.status).toBe(400)

      // Flag on: public http and embedded credentials remain rejected without burning the token.
      process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE = "1"
      for (const badWakeUrl of [
        "http://receiver.example/wake",
        "http://user:pass@192.168.1.10:18765/wake",
        "http://.local:18765/wake",
      ]) {
        const res = await callEnroll({ name: "Dexter", wakeUrl: badWakeUrl, enrollmentToken })
        expect(res.status).toBe(400)
      }

      // Flag on: private/LAN http wakeUrls pass assertEnrollableWakeUrl.
      for (const lanUrl of [
        "http://10.0.0.5:18765/wake",
        "http://172.16.0.10:18765/wake",
        "http://192.168.1.10:18765/wake",
        "http://169.254.1.20:18765/wake",
        "http://100.64.0.1:18765/wake",
        "http://mac-mini.local:18765/wake",
        "http://host.docker.internal:18765/wake",
        "http://openclaw:18765/wake",
      ]) {
        expect(() => db.assertEnrollableWakeUrl(lanUrl)).not.toThrow()
      }

      // Same token still enrolls with a tailnet CGNAT http wakeUrl.
      const okRes = await callEnroll({
        name: "Dexter",
        wakeUrl: "http://100.64.12.34:18765/wake",
        enrollmentToken,
      })
      expect(okRes.status).toBe(200)
      const okJson = (await okRes.json()) as { id: string; token: string; wakeSecret?: string }
      expect(okJson.token).toMatch(/^cfx_/)
      expect(okJson.wakeSecret).toMatch(/^cfw_/)
    } finally {
      if (prevAllowLanHttp === undefined) delete process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE
      else process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE = prevAllowLanHttp
    }
  })
})
