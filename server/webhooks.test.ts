import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import { createHmac } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const tempDir = mkdtempSync(join(tmpdir(), "confucius-webhooks-"))
const prevDbPath = process.env.CONFUCIUS_DB_PATH
const prevDataDir = process.env.DATA_DIR
const prevAllowLanHttp = process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE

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
const webhooks = await import("./webhooks")
const { runServerStartup } = await import("./plugins/startup")
const service = await import("./service")
const validate = await import("./validate")

const listRoute = (await import("./routes/api/webhooks/index.get")).default
const createRoute = (await import("./routes/api/webhooks/index.post")).default
const patchRoute = (await import("./routes/api/webhooks/[id]/index.patch")).default
const deleteRoute = (await import("./routes/api/webhooks/[id]/index.delete")).default
const rotateRoute = (await import("./routes/api/webhooks/[id]/rotate-secret.post")).default
const deliveriesRoute = (await import("./routes/api/webhooks/[id]/deliveries.get")).default
const testRoute = (await import("./routes/api/webhooks/[id]/test.post")).default

let ownerToken = ""
let agentToken = ""
let agentId = ""

function makeEvent(
  method: string,
  path: string,
  opts?: { token?: string; body?: unknown; params?: Record<string, string> },
) {
  const headers: Record<string, string> = {}
  if (opts?.token) headers.authorization = `Bearer ${opts.token}`
  if (opts?.body !== undefined) headers["content-type"] = "application/json"
  return {
    req: new Request(`http://localhost${path}`, {
      method,
      headers,
      body: opts?.body === undefined ? undefined : JSON.stringify(opts.body),
    }),
    context: { params: opts?.params ?? {} },
  } as any
}

beforeEach(() => {
  webhooks.clearWebhookRetryTimer()
  db.wipeEverything()
  const setup = db.completeSetup({
    firstName: "Alex",
    lastName: "Rivers",
    agents: [{ name: "Sage" }],
  })
  ownerToken = setup.ownerToken
  agentToken = setup.agents[0]!.token
  agentId = setup.agents[0]!.id
})

afterAll(() => {
  webhooks.clearWebhookRetryTimer()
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

describe("webhook signing & payload pure helpers", () => {
  test("HMAC-SHA256 sign/verify matches deterministic test vector", () => {
    const secret = "cfs_test_vector_secret_0123456789"
    const timestamp = "1735238400"
    const rawBody = '{"id":"whd_1","type":"confucius.decide","card_id":"card-1"}'

    const expectedHex = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex")
    const sig = webhooks.signWebhookPayload(secret, timestamp, rawBody)

    expect(sig).toBe(`sha256=${expectedHex}`)
    expect(webhooks.verifyWebhookSignature(secret, timestamp, rawBody, sig)).toBe(true)

    // Tampered body, secret, timestamp, or prefix all fail verification.
    expect(webhooks.verifyWebhookSignature(secret, timestamp, `${rawBody} `, sig)).toBe(false)
    expect(webhooks.verifyWebhookSignature("cfs_wrong_secret", timestamp, rawBody, sig)).toBe(false)
    expect(webhooks.verifyWebhookSignature(secret, "1735238401", rawBody, sig)).toBe(false)
    expect(webhooks.verifyWebhookSignature(secret, timestamp, rawBody, expectedHex)).toBe(false)

    // Replay tolerance window check.
    expect(
      webhooks.verifyWebhookSignature(secret, timestamp, rawBody, sig, {
        nowMs: 1735238400 * 1000 + 120_000,
        toleranceSeconds: 300,
      }),
    ).toBe(true)
    expect(
      webhooks.verifyWebhookSignature(secret, timestamp, rawBody, sig, {
        nowMs: 1735238400 * 1000 + 301_000,
        toleranceSeconds: 300,
      }),
    ).toBe(false)
  })

  test("buildWebhookPayload carries metadata only and excludes summary, chat, and answers", () => {
    const payload = webhooks.buildWebhookPayload(
      "whd_abc",
      "confucius.decide",
      {
        id: "card-42",
        source_agent: "sage",
        intent: "decide",
        urgency: "urgent",
        status: "responded",
        title: "Approve Northwind deploy",
      },
      "2026-12-26T18:00:00.000Z",
    )
    expect(Object.keys(payload).sort()).toEqual([
      "card_id",
      "created_at",
      "id",
      "intent",
      "source_agent",
      "status",
      "title",
      "type",
      "urgency",
    ])
    expect(payload).toEqual({
      id: "whd_abc",
      type: "confucius.decide",
      created_at: "2026-12-26T18:00:00.000Z",
      card_id: "card-42",
      source_agent: "sage",
      intent: "decide",
      urgency: "urgent",
      status: "responded",
      title: "Approve Northwind deploy",
    })
  })

  test("computeDeliveryTransition follows 0s, 30s, 2m, 10m, 1h schedule and settles at 5 attempts", () => {
    const t0 = Date.parse("2026-12-26T18:00:00.000Z")

    const a1 = webhooks.computeDeliveryTransition(0, { ok: false, statusCode: 503, error: "HTTP 503" }, t0)
    expect(a1.status).toBe("pending")
    expect(a1.attempts).toBe(1)
    expect(a1.next_retry_at).toBe(new Date(t0 + 30_000).toISOString())

    const a2 = webhooks.computeDeliveryTransition(1, { ok: false, statusCode: 502, error: "HTTP 502" }, t0 + 30_000)
    expect(a2.status).toBe("pending")
    expect(a2.attempts).toBe(2)
    expect(a2.next_retry_at).toBe(new Date(t0 + 30_000 + 2 * 60_000).toISOString())

    const a3 = webhooks.computeDeliveryTransition(2, { ok: false, statusCode: null, error: "Network error" }, t0)
    expect(a3.status).toBe("pending")
    expect(a3.attempts).toBe(3)
    expect(a3.next_retry_at).toBe(new Date(t0 + 10 * 60_000).toISOString())

    const a4 = webhooks.computeDeliveryTransition(3, { ok: false, statusCode: 500, error: "HTTP 500" }, t0)
    expect(a4.status).toBe("pending")
    expect(a4.attempts).toBe(4)
    expect(a4.next_retry_at).toBe(new Date(t0 + 60 * 60_000).toISOString())

    const a5Fail = webhooks.computeDeliveryTransition(4, { ok: false, statusCode: 500, error: "HTTP 500" }, t0)
    expect(a5Fail.status).toBe("failed")
    expect(a5Fail.attempts).toBe(5)
    expect(a5Fail.next_retry_at).toBeNull()

    const a5Ok = webhooks.computeDeliveryTransition(4, { ok: true, statusCode: 204, error: null }, t0)
    expect(a5Ok.status).toBe("delivered")
    expect(a5Ok.attempts).toBe(5)
    expect(a5Ok.last_status_code).toBe(204)
    expect(a5Ok.last_error).toBeNull()
    expect(a5Ok.next_retry_at).toBeNull()
  })
})

describe("webhook API routes, auth, secret lifecycle, and schema v8", () => {
  test("schema v8 tables exist, upgrade cleanly from v6 and v7, and wipeEverything clears webhooks and deliveries", async () => {
    expect(db.DB_SCHEMA_VERSION).toBeGreaterThanOrEqual(8)
    const conn = db.ensureMigrated()
    const g = globalThis as typeof globalThis & {
      __confuciusMigrated?: boolean
      __confuciusMigratedVersion?: number
    }

    // Upgrading from v6 (missing block_submissions, webhooks, webhook_deliveries) creates all v7+v8 tables.
    conn.exec("DROP TABLE webhook_deliveries")
    conn.exec("DROP TABLE webhooks")
    conn.exec("DROP TABLE block_submissions")
    conn.prepare("UPDATE meta SET value = '6' WHERE key = 'schema_version'").run()
    g.__confuciusMigrated = false
    g.__confuciusMigratedVersion = 6
    const fromV6 = db.ensureMigrated()
    const tablesV6 = new Set(
      (fromV6.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
        (r) => r.name,
      ),
    )
    expect(tablesV6.has("block_submissions")).toBe(true)
    expect(tablesV6.has("webhooks")).toBe(true)
    expect(tablesV6.has("webhook_deliveries")).toBe(true)
    expect(
      (fromV6.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string }).value,
    ).toBe(String(db.DB_SCHEMA_VERSION))

    // Upgrading from v7 (has block_submissions, missing webhooks/webhook_deliveries) preserves v7 and adds v8.
    conn.exec("DROP TABLE webhook_deliveries")
    conn.exec("DROP TABLE webhooks")
    conn.prepare("UPDATE meta SET value = '7' WHERE key = 'schema_version'").run()
    g.__confuciusMigrated = false
    g.__confuciusMigratedVersion = 7
    const fromV7 = db.ensureMigrated()
    const tablesV7 = new Set(
      (fromV7.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
        (r) => r.name,
      ),
    )
    expect(tablesV7.has("block_submissions")).toBe(true)
    expect(tablesV7.has("webhooks")).toBe(true)
    expect(tablesV7.has("webhook_deliveries")).toBe(true)
    expect(
      (fromV7.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string }).value,
    ).toBe(String(db.DB_SCHEMA_VERSION))

    const created = webhooks.createWebhook({
      label: "Northwind",
      url: "https://relay.northwind.example/hooks",
      events: ["confucius.decide"],
      enabled: true,
    })
    await webhooks.sendTestWebhook(created.id, {
      fetch: (async () => new Response("ok", { status: 200 })) as unknown as typeof fetch,
      scheduleTimer: false,
    })
    expect(webhooks.listWebhooks()).toHaveLength(1)
    expect(webhooks.listWebhookDeliveries(created.id)).toHaveLength(1)

    db.wipeEverything()
    expect(webhooks.listWebhooks()).toHaveLength(0)
    const count = db.ensureMigrated().prepare("SELECT COUNT(*) AS n FROM webhook_deliveries").get() as { n: number }
    expect(count.n).toBe(0)
  })

  test("secret is shown once at create, omitted from list and patch, and preserved on URL change", async () => {
    const createRes = (await createRoute(
      makeEvent("POST", "/api/webhooks", {
        token: ownerToken,
        body: {
          label: "Relay hook",
          url: "https://relay.northwind.example/v1",
          events: ["confucius.decide", "confucius.dismissed"],
        },
      }),
    )) as Response
    expect(createRes.status).toBe(201)
    expect(createRes.headers.get("cache-control")).toBe("no-store")
    const created = (await createRes.json()) as Record<string, any>
    expect(created.secret).toMatch(/^cfs_/)
    expect(created.enabled).toBe(true)

    const listRes = (await listRoute(makeEvent("GET", "/api/webhooks", { token: ownerToken }))) as Response
    expect(listRes.status).toBe(200)
    const listed = (await listRes.json()) as Record<string, any>[]
    expect(listed).toHaveLength(1)
    expect("secret" in listed[0]!).toBe(false)

    // PATCH changing URL omits secret and keeps the original secret active.
    const patchRes = (await patchRoute(
      makeEvent("PATCH", `/api/webhooks/${created.id}`, {
        token: ownerToken,
        params: { id: created.id },
        body: { url: "https://relay.northwind.example/v2" },
      }),
    )) as Response
    expect(patchRes.status).toBe(200)
    const patched = (await patchRes.json()) as Record<string, any>
    expect(patched.url).toBe("https://relay.northwind.example/v2")
    expect("secret" in patched).toBe(false)

    // Verify delivery to new URL is still signed with the original secret.
    let capturedHeaders: Headers | null = null
    let capturedBody = ""
    let capturedUrl = ""
    await webhooks.sendTestWebhook(created.id, {
      fetch: (async (url: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(url)
        capturedHeaders = new Headers(init?.headers)
        capturedBody = String(init?.body ?? "")
        return new Response("ok", { status: 200 })
      }) as unknown as typeof fetch,
      scheduleTimer: false,
    })
    expect(capturedUrl).toBe("https://relay.northwind.example/v2")
    expect(
      webhooks.verifyWebhookSignature(
        created.secret,
        capturedHeaders!.get("x-confucius-timestamp")!,
        capturedBody,
        capturedHeaders!.get("x-confucius-signature")!,
      ),
    ).toBe(true)
  })

  test("rotate-secret returns new secret once and invalidates old signature immediately", async () => {
    const createRes = (await createRoute(
      makeEvent("POST", "/api/webhooks", {
        token: ownerToken,
        body: {
          label: "Northwind",
          url: "https://relay.northwind.example/hooks",
          events: ["confucius.decide"],
        },
      }),
    )) as Response
    const created = (await createRes.json()) as { id: string; secret: string }
    const oldSecret = created.secret

    const rotateRes = (await rotateRoute(
      makeEvent("POST", `/api/webhooks/${created.id}/rotate-secret`, {
        token: ownerToken,
        params: { id: created.id },
      }),
    )) as Response
    expect(rotateRes.status).toBe(200)
    expect(rotateRes.headers.get("cache-control")).toBe("no-store")
    const rotated = (await rotateRes.json()) as { id: string; secret: string }
    expect(rotated.secret).toMatch(/^cfs_/)
    expect(rotated.secret).not.toBe(oldSecret)

    let sig = ""
    let ts = ""
    let body = ""
    await webhooks.sendTestWebhook(created.id, {
      fetch: (async (_url: string | URL | Request, init?: RequestInit) => {
        const h = new Headers(init?.headers)
        sig = h.get("x-confucius-signature") ?? ""
        ts = h.get("x-confucius-timestamp") ?? ""
        body = String(init?.body ?? "")
        return new Response("ok", { status: 200 })
      }) as unknown as typeof fetch,
      scheduleTimer: false,
    })

    // Old secret fails immediately; new secret succeeds.
    expect(webhooks.verifyWebhookSignature(oldSecret, ts, body, sig)).toBe(false)
    expect(webhooks.verifyWebhookSignature(rotated.secret, ts, body, sig)).toBe(true)
  })

  test("agents receive 403 and unauthenticated requests receive 401 on every webhook endpoint", async () => {
    const hook = webhooks.createWebhook({
      label: "Owner hook",
      url: "https://relay.northwind.example/hooks",
      events: ["confucius.decide"],
      enabled: true,
    })

    const calls: [string, (token?: string) => Promise<Response>][] = [
      ["GET /api/webhooks", (token) => listRoute(makeEvent("GET", "/api/webhooks", { token })) as Promise<Response>],
      [
        "POST /api/webhooks",
        (token) =>
          createRoute(
            makeEvent("POST", "/api/webhooks", {
              token,
              body: { url: "https://relay.northwind.example/a", events: ["confucius.decide"] },
            }),
          ) as Promise<Response>,
      ],
      [
        "PATCH /api/webhooks/:id",
        (token) =>
          patchRoute(
            makeEvent("PATCH", `/api/webhooks/${hook.id}`, {
              token,
              params: { id: hook.id },
              body: { enabled: false },
            }),
          ) as Promise<Response>,
      ],
      [
        "POST /api/webhooks/:id/rotate-secret",
        (token) =>
          rotateRoute(
            makeEvent("POST", `/api/webhooks/${hook.id}/rotate-secret`, {
              token,
              params: { id: hook.id },
            }),
          ) as Promise<Response>,
      ],
      [
        "GET /api/webhooks/:id/deliveries",
        (token) =>
          deliveriesRoute(
            makeEvent("GET", `/api/webhooks/${hook.id}/deliveries`, {
              token,
              params: { id: hook.id },
            }),
          ) as Promise<Response>,
      ],
      [
        "POST /api/webhooks/:id/test",
        (token) =>
          testRoute(
            makeEvent("POST", `/api/webhooks/${hook.id}/test`, {
              token,
              params: { id: hook.id },
            }),
          ) as Promise<Response>,
      ],
      [
        "DELETE /api/webhooks/:id",
        (token) =>
          deleteRoute(
            makeEvent("DELETE", `/api/webhooks/${hook.id}`, {
              token,
              params: { id: hook.id },
            }),
          ) as Promise<Response>,
      ],
    ]

    for (const [_name, invoke] of calls) {
      const unauth = await invoke(undefined)
      expect(unauth.status).toBe(401)
      const agentRes = await invoke(agentToken)
      expect(agentRes.status).toBe(403)
    }

    // Owner DELETE succeeds with 204 and removes the webhook.
    const delRes = (await deleteRoute(
      makeEvent("DELETE", `/api/webhooks/${hook.id}`, { token: ownerToken, params: { id: hook.id } }),
    )) as Response
    expect(delRes.status).toBe(204)
    expect(webhooks.listWebhooks()).toHaveLength(0)
  })

  test("POST and PATCH /api/webhooks honor CONFUCIUS_ALLOW_LAN_HTTP_WAKE=1 for private/LAN http while rejecting public http", async () => {
    delete process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE
    try {
      // Flag off: private LAN http is rejected.
      const deniedCreate = (await createRoute(
        makeEvent("POST", "/api/webhooks", {
          token: ownerToken,
          body: {
            label: "LAN receiver",
            url: "http://192.168.1.25:8080/hooks",
            events: ["confucius.decide"],
          },
        }),
      )) as Response
      expect(deniedCreate.status).toBe(400)

      // Flag on: LAN, tailnet, .local, and single-label http are accepted; public http and credentials stay rejected.
      process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE = "1"
      const createdRes = (await createRoute(
        makeEvent("POST", "/api/webhooks", {
          token: ownerToken,
          body: {
            label: "LAN receiver",
            url: "http://192.168.1.25:8080/hooks",
            events: ["confucius.decide"],
          },
        }),
      )) as Response
      expect(createdRes.status).toBe(201)
      const created = (await createdRes.json()) as { id: string; url: string }
      expect(created.url).toBe("http://192.168.1.25:8080/hooks")

      const patchedRes = (await patchRoute(
        makeEvent("PATCH", `/api/webhooks/${created.id}`, {
          token: ownerToken,
          params: { id: created.id },
          body: { url: "http://mac-mini.local:8080/hooks" },
        }),
      )) as Response
      expect(patchedRes.status).toBe(200)
      expect(((await patchedRes.json()) as { url: string }).url).toBe("http://mac-mini.local:8080/hooks")

      const publicRes = (await patchRoute(
        makeEvent("PATCH", `/api/webhooks/${created.id}`, {
          token: ownerToken,
          params: { id: created.id },
          body: { url: "http://receiver.northwind.example/hooks" },
        }),
      )) as Response
      expect(publicRes.status).toBe(400)

      const credRes = (await createRoute(
        makeEvent("POST", "/api/webhooks", {
          token: ownerToken,
          body: {
            label: "Bad creds",
            url: "http://user:pass@openclaw:8080/hooks",
            events: ["confucius.decide"],
          },
        }),
      )) as Response
      expect(credRes.status).toBe(400)
    } finally {
      if (prevAllowLanHttp === undefined) delete process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE
      else process.env.CONFUCIUS_ALLOW_LAN_HTTP_WAKE = prevAllowLanHttp
    }
  })
})

describe("retry state machine with injected fetch/clock seams & service hooks", () => {
  function pushSampleDecisionCard() {
    const agentPrincipal = db.meForKey(agentToken)!
    return service.pushCard(
      agentPrincipal,
      validate.validatePush({
        dedupe_key: "northwind-release-1",
        intent: "decide",
        urgency: "today",
        title: "Approve Northwind release",
        summary: "Sensitive internal summary that must not leak to webhooks.",
        questions: [
          {
            id: "q1",
            prompt: "Proceed with release?",
            options: [
              { id: "yes", label: "Approve", recommended: true },
              { id: "no", label: "Hold" },
            ],
          },
        ],
      }),
    )
  }

  test("retries follow 0s, 30s, 2m, 10m, 1h schedule, rotate applies on next retry, and exhausts at 5", async () => {
    const created = webhooks.createWebhook({
      label: "Relay",
      url: "https://relay.northwind.example/hooks",
      events: ["confucius.decide"],
      enabled: true,
    })
    const card = pushSampleDecisionCard()

    let clockMs = Date.parse("2026-12-26T18:00:00.000Z")
    const seenSigs: { ts: string; sig: string; body: string; event: string; delivery: string }[] = []
    let statusToReturn = 503

    const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const h = new Headers(init?.headers)
      seenSigs.push({
        ts: h.get("x-confucius-timestamp") ?? "",
        sig: h.get("x-confucius-signature") ?? "",
        body: String(init?.body ?? ""),
        event: h.get("x-confucius-event") ?? "",
        delivery: h.get("x-confucius-delivery") ?? "",
      })
      return new Response("upstream error", { status: statusToReturn, statusText: "Service Unavailable" })
    }) as unknown as typeof fetch

    const deps = { fetch: fakeFetch, now: () => clockMs, scheduleTimer: false }

    // Attempt 1 at t=0s fails -> next_retry_at = +30s
    const emitted = await webhooks.emitWebhookEvent(card, "confucius.decide", deps)
    expect(emitted).toHaveLength(1)
    expect(emitted[0]!.status).toBe("pending")
    expect(emitted[0]!.attempts).toBe(1)
    expect(emitted[0]!.last_status_code).toBe(503)
    expect(emitted[0]!.next_retry_at).toBe(new Date(clockMs + 30_000).toISOString())
    expect(seenSigs[0]!.event).toBe("confucius.decide")
    expect(seenSigs[0]!.delivery).toBe(emitted[0]!.id)
    expect(seenSigs[0]!.body).not.toContain("Sensitive internal summary")
    expect(webhooks.verifyWebhookSignature(created.secret, seenSigs[0]!.ts, seenSigs[0]!.body, seenSigs[0]!.sig)).toBe(true)

    // Sweeping before +30s does nothing.
    clockMs += 29_000
    expect(await webhooks.sweepDueWebhookDeliveries(deps)).toHaveLength(0)

    // Attempt 2 at +30s -> next_retry_at = +2m
    clockMs += 1_000
    const r2 = await webhooks.sweepDueWebhookDeliveries(deps)
    expect(r2).toHaveLength(1)
    expect(r2[0]!.attempts).toBe(2)
    expect(r2[0]!.status).toBe("pending")
    expect(r2[0]!.next_retry_at).toBe(new Date(clockMs + 2 * 60_000).toISOString())

    // Rotate secret before attempt 3: attempt 3 must sign with the NEW secret immediately!
    const rotated = webhooks.rotateWebhookSecret(created.id)
    clockMs += 2 * 60_000
    const r3 = await webhooks.sweepDueWebhookDeliveries(deps)
    expect(r3).toHaveLength(1)
    expect(r3[0]!.attempts).toBe(3)
    expect(r3[0]!.next_retry_at).toBe(new Date(clockMs + 10 * 60_000).toISOString())
    expect(webhooks.verifyWebhookSignature(created.secret, seenSigs[2]!.ts, seenSigs[2]!.body, seenSigs[2]!.sig)).toBe(false)
    expect(webhooks.verifyWebhookSignature(rotated.secret, seenSigs[2]!.ts, seenSigs[2]!.body, seenSigs[2]!.sig)).toBe(true)

    // Attempt 4 at +10m -> next_retry_at = +1h
    clockMs += 10 * 60_000
    const r4 = await webhooks.sweepDueWebhookDeliveries(deps)
    expect(r4).toHaveLength(1)
    expect(r4[0]!.attempts).toBe(4)
    expect(r4[0]!.next_retry_at).toBe(new Date(clockMs + 60 * 60_000).toISOString())

    // Attempt 5 at +1h fails -> terminal "failed", next_retry_at = null
    clockMs += 60 * 60_000
    const r5 = await webhooks.sweepDueWebhookDeliveries(deps)
    expect(r5).toHaveLength(1)
    expect(r5[0]!.attempts).toBe(5)
    expect(r5[0]!.status).toBe("failed")
    expect(r5[0]!.next_retry_at).toBeNull()

    // Further sweeps do not retry failed deliveries.
    clockMs += 24 * 60 * 60_000
    expect(await webhooks.sweepDueWebhookDeliveries(deps)).toHaveLength(0)
    expect(seenSigs).toHaveLength(5)
  })

  test("emitWebhookEvent never throws when endpoint is down and service actions succeed", async () => {
    const hook = webhooks.createWebhook({
      label: "Down endpoint",
      url: "https://down.northwind.example/hooks",
      events: ["confucius.decide", "confucius.dismissed", "confucius.chat"],
      enabled: true,
    })
    const card = pushSampleDecisionCard()

    const downFetch = (async () => {
      throw new Error("connect ECONNREFUSED 127.0.0.1:9")
    }) as unknown as typeof fetch

    const res = await webhooks.emitWebhookEvent(card, "confucius.decide", {
      fetch: downFetch,
      scheduleTimer: false,
    })
    expect(res).toHaveLength(1)
    expect(res[0]!.status).toBe("pending")
    expect(res[0]!.attempts).toBe(1)
    expect(res[0]!.last_status_code).toBeNull()
    expect(res[0]!.last_error).toContain("ECONNREFUSED")

    // Delivery log endpoint returns latest 50 newest first.
    const logRes = (await deliveriesRoute(
      makeEvent("GET", `/api/webhooks/${hook.id}/deliveries`, {
        token: ownerToken,
        params: { id: hook.id },
      }),
    )) as Response
    expect(logRes.status).toBe(200)
    const logs = (await logRes.json()) as { id: string; event_type: string }[]
    expect(logs.length).toBeGreaterThanOrEqual(1)
    expect(logs[0]!.event_type).toBe("confucius.decide")
  })

  test("service hooks emit for owner respond, dismiss, and owner chat, but not agent chat", async () => {
    // Use an unreachable loopback URL with a stubbed global fetch so service hooks never hit real network.
    const origFetch = globalThis.fetch
    const eventsSeen: string[] = []
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const h = new Headers(init?.headers)
      const ev = h.get("x-confucius-event")
      if (ev) eventsSeen.push(ev)
      return new Response("ok", { status: 200 })
    }) as unknown as typeof fetch

    try {
      const hook = webhooks.createWebhook({
        label: "Loopback receiver",
        url: "http://127.0.0.1:19999/hooks",
        events: ["confucius.decide", "confucius.dismissed", "confucius.chat"],
        enabled: true,
      })
      const ownerPrincipal = db.meForKey(ownerToken)!
      const agentPrincipal = db.meForKey(agentToken)!

      // 1. Owner chat emits confucius.chat; agent chat does NOT.
      const card1 = pushSampleDecisionCard()
      service.postChat(ownerPrincipal, card1.id, "Secret owner chat body")
      service.postChat(agentPrincipal, card1.id, "Agent reply")

      // 2. Owner respond emits confucius.decide.
      service.respond(ownerPrincipal, card1.id, [
        { questionId: "q1", prompt: "Proceed with release?", optionId: "yes", optionLabel: "Approve" },
      ])

      // 3. Owner dismiss emits confucius.dismissed.
      const card2 = service.pushCard(
        agentPrincipal,
        validate.validatePush({
          dedupe_key: "northwind-dismiss-1",
          intent: "act",
          urgency: "normal",
          title: "Archive old branch",
          summary: "Branch merged last week.",
        }),
      )
      service.dismiss(ownerPrincipal, card2.id, "Already handled")

      // Wait a microtask tick for fire-and-forget async deliveries using the instant mock fetch.
      await new Promise((r) => setTimeout(r, 15))

      const deliveries = webhooks.listWebhookDeliveries(hook.id)
      const types = deliveries.map((d) => d.event_type).sort()
      expect(types).toEqual(["confucius.chat", "confucius.decide", "confucius.dismissed"])
      expect(eventsSeen.sort()).toEqual(["confucius.chat", "confucius.decide", "confucius.dismissed"])
      for (const d of deliveries) {
        expect(d.status).toBe("delivered")
        expect(JSON.stringify(d.payload)).not.toContain("Secret owner chat body")
        expect(JSON.stringify(d.payload)).not.toContain("Sensitive internal summary")
      }
    } finally {
      globalThis.fetch = origFetch
    }
  })

  test("startup hook re-arms retry timer and attempts overdue pending deliveries after simulated restart", async () => {
    const hook = webhooks.createWebhook({
      label: "Restart recovery",
      url: "https://relay.northwind.example/restart",
      events: ["confucius.decide"],
      enabled: true,
    })

    const nowMs = Date.now()
    const overdueIso = new Date(nowMs - 60_000).toISOString()
    const deliveryId = "whd_overdue_restart_1"
    const payload = webhooks.buildWebhookPayload(deliveryId, "confucius.decide", null, overdueIso)
    db.ensureMigrated()
      .prepare(
        `INSERT INTO webhook_deliveries
           (id, webhook_id, event_type, card_id, payload, status, attempts, last_status_code, last_error, next_retry_at, created_at, updated_at)
         VALUES (?, ?, 'confucius.decide', NULL, ?, 'pending', 1, 503, 'HTTP 503', ?, ?, ?)`,
      )
      .run(deliveryId, hook.id, JSON.stringify(payload), overdueIso, overdueIso, overdueIso)

    // Simulate freshly restarted idle process with no in-memory timer armed.
    webhooks.clearWebhookRetryTimer()
    expect(webhooks.hasScheduledWebhookRetryTimer()).toBe(false)

    let attemptsSeen = 0
    const mockFetch = (async () => {
      attemptsSeen += 1
      return new Response("ok", { status: 200 })
    }) as unknown as typeof fetch

    runServerStartup({ fetch: mockFetch })
    expect(webhooks.hasScheduledWebhookRetryTimer()).toBe(true)

    // Overdue row schedules with delay 0 and delivers asynchronously on next turn.
    await new Promise((r) => setTimeout(r, 25))

    expect(attemptsSeen).toBe(1)
    const [updated] = webhooks.listWebhookDeliveries(hook.id)
    expect(updated?.id).toBe(deliveryId)
    expect(updated?.status).toBe("delivered")
    expect(updated?.attempts).toBe(2)
    expect(updated?.next_retry_at).toBeNull()
  })

  test("updateWebhook re-arms retry timer on re-enable and attempts overdue pending deliveries", async () => {
    const hook = webhooks.createWebhook({
      label: "Re-enable recovery",
      url: "https://relay.northwind.example/reenable",
      events: ["confucius.decide"],
      enabled: false,
    })

    const nowMs = Date.now()
    const overdueIso = new Date(nowMs - 120_000).toISOString()
    const deliveryId = "whd_overdue_reenable_1"
    const payload = webhooks.buildWebhookPayload(deliveryId, "confucius.decide", null, overdueIso)
    db.ensureMigrated()
      .prepare(
        `INSERT INTO webhook_deliveries
           (id, webhook_id, event_type, card_id, payload, status, attempts, last_status_code, last_error, next_retry_at, created_at, updated_at)
         VALUES (?, ?, 'confucius.decide', NULL, ?, 'pending', 1, 502, 'HTTP 502', ?, ?, ?)`,
      )
      .run(deliveryId, hook.id, JSON.stringify(payload), overdueIso, overdueIso, overdueIso)

    // While disabled, scheduling does not arm a timer.
    expect(webhooks.scheduleNextRetrySweep()).toBe(false)
    expect(webhooks.hasScheduledWebhookRetryTimer()).toBe(false)

    let attemptsSeen = 0
    const mockFetch = (async () => {
      attemptsSeen += 1
      return new Response("ok", { status: 200 })
    }) as unknown as typeof fetch

    // Re-enabling immediately arms the retry timer and dispatches the overdue delivery.
    const updatedHook = webhooks.updateWebhook(hook.id, { enabled: true }, { fetch: mockFetch })
    expect(updatedHook.enabled).toBe(true)
    expect(webhooks.hasScheduledWebhookRetryTimer()).toBe(true)

    await new Promise((r) => setTimeout(r, 25))

    expect(attemptsSeen).toBe(1)
    const [updated] = webhooks.listWebhookDeliveries(hook.id)
    expect(updated?.id).toBe(deliveryId)
    expect(updated?.status).toBe("delivered")
    expect(updated?.attempts).toBe(2)
    expect(updated?.next_retry_at).toBeNull()
  })
})
