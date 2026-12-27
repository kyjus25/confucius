import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { generateVAPIDKeys } from "web-push"
import { ApiError } from "./errors"
import { DB_SCHEMA_VERSION, ensureMigrated, resetDbForTest, vapidKeysPath, wipeEverything } from "./db"
import {
  buildCardPushPayload,
  buildChatPushPayload,
  buildTestPushPayload,
  countPushSubscriptions,
  deletePushSubscription,
  deriveVapidSubjectFromRequest,
  getPushConfig,
  isValidVapidKey,
  isValidVapidSubject,
  listPushSubscriptions,
  MAX_PUSH_SUBSCRIPTIONS,
  normalizeVapidSubject,
  openInboxBadgeCount,
  pushUrgencyFor,
  recordVapidSubjectFromRequest,
  sendPushToAll,
  sendTestPush,
  shouldNotifyCardCreate,
  shouldNotifyCardUpdate,
  shouldNotifyChat,
  shouldNotifyFollowUp,
  truncateText,
  upsertPushSubscription,
  validateEndpointForDelete,
  validateOptionalReplacesEndpoint,
  validatePushSubscription,
  type PushSender,
} from "./push"
import { patchCard, pushCard, snooze, wakeIfSnoozedAndEscalated } from "./service"
import { validatePush } from "./validate"
import type { Card } from "../src/lib/types"

const origDbPath = process.env.CONFUCIUS_DB_PATH
const origDataDir = process.env.DATA_DIR
const origPub = process.env.CONFUCIUS_VAPID_PUBLIC_KEY
const origPriv = process.env.CONFUCIUS_VAPID_PRIVATE_KEY
const origSub = process.env.CONFUCIUS_VAPID_SUBJECT
const origKeysPath = process.env.CONFUCIUS_VAPID_KEYS_PATH
const origSeedDemo = process.env.CONFUCIUS_SEED_DEMO
const origOwnerKey = process.env.CONFUCIUS_OWNER_KEY
const origAgentKeys = process.env.CONFUCIUS_AGENT_KEYS

function sampleCard(overrides: Partial<Card> = {}): Card {
  return {
    id: "card-123",
    schema_version: 1,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    events: [],
    source_agent: "sage",
    intent: "decide",
    title: "Approve production deploy for release 2.4",
    summary: "All checks passed. Ready to promote to production.",
    urgency: "today",
    tags: [],
    status: "open",
    dedupe_key: "deploy-2-4",
    links: [],
    relates_to: [],
    relations: [],
    components: [],
    questions: [],
    responses: [],
    provenance: { basis: "CI", infoAge: "2026-01-01T00:00:00.000Z" },
    history: [],
    history_summary: [],
    chat: [],
    attachments: [],
    ...overrides,
  }
}

describe("push notify policy", () => {
  test("create notifies only for open decide/act/know cards", () => {
    expect(shouldNotifyCardCreate({ intent: "decide", status: "open" })).toBe(true)
    expect(shouldNotifyCardCreate({ intent: "act", status: "open" })).toBe(true)
    expect(shouldNotifyCardCreate({ intent: "know", status: "open" })).toBe(true)
    expect(shouldNotifyCardCreate({ intent: "track", status: "open" })).toBe(false)
    expect(shouldNotifyCardCreate({ intent: "note", status: "open" })).toBe(false)
    expect(shouldNotifyCardCreate({ intent: "decide", status: "snoozed" })).toBe(false)
    expect(shouldNotifyCardCreate({ intent: "decide", status: "done" })).toBe(false)
  })

  test("update notifies on snooze wake, urgent escalation, and promotion into inbox intent", () => {
    // Wakes from snoozed -> open
    expect(
      shouldNotifyCardUpdate(
        { intent: "decide", status: "snoozed", urgency: "normal" },
        { intent: "decide", status: "open", urgency: "today" },
      ),
    ).toBe(true)

    // Escalates to urgent from normal or today
    expect(
      shouldNotifyCardUpdate(
        { intent: "act", status: "open", urgency: "normal" },
        { intent: "act", status: "open", urgency: "urgent" },
      ),
    ).toBe(true)
    expect(
      shouldNotifyCardUpdate(
        { intent: "know", status: "open", urgency: "today" },
        { intent: "know", status: "open", urgency: "urgent" },
      ),
    ).toBe(true)

    // Moves from track/note into decide/act/know
    expect(
      shouldNotifyCardUpdate(
        { intent: "track", status: "open", urgency: "normal" },
        { intent: "decide", status: "open", urgency: "normal" },
      ),
    ).toBe(true)
    expect(
      shouldNotifyCardUpdate(
        { intent: "note", status: "open", urgency: "normal" },
        { intent: "act", status: "open", urgency: "normal" },
      ),
    ).toBe(true)
    expect(
      shouldNotifyCardUpdate(
        { intent: "track", status: "open", urgency: "normal" },
        { intent: "know", status: "open", urgency: "normal" },
      ),
    ).toBe(true)
  })

  test("update stays silent on routine updates, track/note cards, and terminal transitions", () => {
    // Routine in-place update
    expect(
      shouldNotifyCardUpdate(
        { intent: "decide", status: "open", urgency: "today" },
        { intent: "decide", status: "open", urgency: "today" },
      ),
    ).toBe(false)
    // Non-urgent urgency bump
    expect(
      shouldNotifyCardUpdate(
        { intent: "decide", status: "open", urgency: "normal" },
        { intent: "decide", status: "open", urgency: "today" },
      ),
    ).toBe(false)
    // Already urgent
    expect(
      shouldNotifyCardUpdate(
        { intent: "decide", status: "open", urgency: "urgent" },
        { intent: "decide", status: "open", urgency: "urgent" },
      ),
    ).toBe(false)
    // Switching between inbox intents does not re-notify
    expect(
      shouldNotifyCardUpdate(
        { intent: "know", status: "open", urgency: "normal" },
        { intent: "decide", status: "open", urgency: "normal" },
      ),
    ).toBe(false)
    // Track and note cards always stay silent, even if urgency escalates
    expect(
      shouldNotifyCardUpdate(
        { intent: "track", status: "open", urgency: "normal" },
        { intent: "track", status: "open", urgency: "urgent" },
      ),
    ).toBe(false)
    expect(
      shouldNotifyCardUpdate(
        { intent: "note", status: "open", urgency: "normal" },
        { intent: "note", status: "open", urgency: "urgent" },
      ),
    ).toBe(false)
    expect(
      shouldNotifyCardUpdate(
        { intent: "track", status: "snoozed", urgency: "normal" },
        { intent: "track", status: "open", urgency: "today" },
      ),
    ).toBe(false)
    // Terminal transitions always stay silent
    for (const status of ["done", "dismissed", "resolved", "withdrawn", "acknowledged"] as const) {
      expect(
        shouldNotifyCardUpdate(
          { intent: "decide", status: "open", urgency: "normal" },
          { intent: "decide", status, urgency: "urgent" },
        ),
      ).toBe(false)
    }
    // Non-open (snoozed / responded) escalations and promotions stay silent
    expect(
      shouldNotifyCardUpdate(
        { intent: "decide", status: "snoozed", urgency: "normal" },
        { intent: "decide", status: "snoozed", urgency: "urgent" },
      ),
    ).toBe(false)
    expect(
      shouldNotifyCardUpdate(
        { intent: "decide", status: "responded", urgency: "normal" },
        { intent: "decide", status: "responded", urgency: "urgent" },
      ),
    ).toBe(false)
    expect(
      shouldNotifyCardUpdate(
        { intent: "track", status: "responded", urgency: "normal" },
        { intent: "decide", status: "responded", urgency: "urgent" },
      ),
    ).toBe(false)
    expect(
      shouldNotifyCardUpdate(
        { intent: "track", status: "snoozed", urgency: "normal" },
        { intent: "act", status: "snoozed", urgency: "normal" },
      ),
    ).toBe(false)
  })

  test("snooze wake helper wakes escalated snoozed cards so update policy notifies", () => {
    const prev: Pick<Card, "status" | "urgency"> = { status: "snoozed", urgency: "normal" }
    const escalated = wakeIfSnoozedAndEscalated(prev, {
      status: "snoozed" as Card["status"],
      urgency: "today" as Card["urgency"],
      snoozed_until: "2026-12-31T00:00:00.000Z" as string | undefined,
    })
    expect(escalated.status).toBe("open")
    expect(escalated.snoozed_until).toBeUndefined()
    expect(
      shouldNotifyCardUpdate(
        { intent: "decide", status: prev.status, urgency: prev.urgency },
        { intent: "decide", status: escalated.status, urgency: escalated.urgency },
      ),
    ).toBe(true)

    const unchanged = wakeIfSnoozedAndEscalated(
      { status: "snoozed", urgency: "today" },
      {
        status: "snoozed" as Card["status"],
        urgency: "today" as Card["urgency"],
        snoozed_until: "2026-12-31T00:00:00.000Z" as string | undefined,
      },
    )
    expect(unchanged.status).toBe("snoozed")
    expect(unchanged.snoozed_until).toBe("2026-12-31T00:00:00.000Z")
  })

  test("follow-up and chat policies require inbox intent and non-terminal status", () => {
    expect(shouldNotifyFollowUp({ intent: "decide", status: "open" })).toBe(true)
    expect(shouldNotifyFollowUp({ intent: "act", status: "open" })).toBe(true)
    expect(shouldNotifyFollowUp({ intent: "know", status: "open" })).toBe(true)
    expect(shouldNotifyFollowUp({ intent: "track", status: "open" })).toBe(false)
    expect(shouldNotifyFollowUp({ intent: "note", status: "open" })).toBe(false)
    expect(shouldNotifyFollowUp({ intent: "decide", status: "done" })).toBe(false)

    expect(shouldNotifyChat({ intent: "decide", status: "open" }, "agent")).toBe(true)
    expect(shouldNotifyChat({ intent: "act", status: "responded" }, "agent")).toBe(true)
    expect(shouldNotifyChat({ intent: "know", status: "snoozed" }, "agent")).toBe(true)
    expect(shouldNotifyChat({ intent: "track", status: "open" }, "agent")).toBe(false)
    expect(shouldNotifyChat({ intent: "note", status: "open" }, "agent")).toBe(false)
    expect(shouldNotifyChat({ intent: "track", status: "responded" }, "agent")).toBe(false)
    expect(shouldNotifyChat({ intent: "decide", status: "open" }, "owner")).toBe(false)
    expect(shouldNotifyChat({ intent: "decide", status: "done" }, "agent")).toBe(false)
    expect(shouldNotifyChat({ intent: "decide", status: "dismissed" }, "agent")).toBe(false)
    expect(shouldNotifyChat({ intent: "decide", status: "resolved" }, "agent")).toBe(false)
  })
})

describe("push payload building and truncation", () => {
  test("truncateText collapses whitespace and appends ellipsis when over maxLen", () => {
    expect(truncateText("  hello\n\tworld  ", 20)).toBe("hello world")
    expect(truncateText("1234567890", 10)).toBe("1234567890")
    expect(truncateText("12345678901", 10)).toBe("1234567...")
    expect(truncateText("hello   world  foo", 12)).toBe("hello wor...")
  })

  test("pushUrgencyFor maps urgent to high and others to normal", () => {
    expect(pushUrgencyFor("urgent")).toBe("high")
    expect(pushUrgencyFor("today")).toBe("normal")
    expect(pushUrgencyFor("normal")).toBe("normal")
  })

  test("buildCardPushPayload is generic and carries no card content", () => {
    const c = sampleCard({
      short_title: "Deploy v2.4",
      change_note: "Build passed on retry",
      summary: "All checks passed. Ready to promote to production.",
    })
    const p1 = buildCardPushPayload(c, 4)
    expect(p1).toEqual({
      title: "Needs your attention",
      body: "A card is waiting in your inbox.",
      url: "/cards/card-123",
      tag: "card:card-123",
      icon: "/icon-192-v2.png",
      badge: "/badge-96-v2.png",
      badgeCount: 4,
      kind: "card",
      cardId: "card-123",
    })
    expect(p1.title).not.toBe("Confucius")
    const serialized = JSON.stringify(p1)
    expect(serialized).not.toContain("Deploy v2.4")
    expect(serialized).not.toContain("Build passed")
    expect(serialized).not.toContain("promote to production")
    expect(serialized).not.toContain(c.title)

    const followUp = buildCardPushPayload(c, 2, { kind: "follow-up" })
    expect(followUp.title).toBe("Follow-up questions")
    expect(followUp.title).not.toBe("Confucius")
    expect(followUp.body).toBe("An agent needs more from you.")
    expect(followUp.icon).toBe("/icon-192-v2.png")
    expect(followUp.badge).toBe("/badge-96-v2.png")
    expect(followUp.kind).toBe("follow-up")
    expect(JSON.stringify(followUp)).not.toContain("Deploy")
  })

  test("buildChatPushPayload is generic and carries no sender or message", () => {
    const c = sampleCard({ short_title: "Deploy v2.4" })
    const p1 = buildChatPushPayload(c, 3)
    expect(p1.title).toBe("New message")
    expect(p1.title).not.toBe("Confucius")
    expect(p1.body).toBe("An agent replied on a card.")
    expect(p1.url).toBe("/cards/card-123")
    expect(p1.tag).toBe("card:card-123")
    expect(p1.icon).toBe("/icon-192-v2.png")
    expect(p1.badge).toBe("/badge-96-v2.png")
    expect(p1.badgeCount).toBe(3)
    expect(p1.kind).toBe("chat")
    expect(JSON.stringify(p1)).not.toContain("Deploy")
  })

  test("buildTestPushPayload uses distinct non-app-name title and versioned icons", () => {
    const p = buildTestPushPayload(5)
    expect(p).toEqual({
      title: "Push test",
      body: "Push notifications are working on this device.",
      url: "/settings",
      tag: "confucius:test",
      icon: "/icon-192-v2.png",
      badge: "/badge-96-v2.png",
      badgeCount: 5,
      kind: "test",
    })
    expect(p.title).not.toBe("Confucius")
  })

  test("no push payload title duplicates the app name", () => {
    const c = sampleCard()
    const payloads = [
      buildCardPushPayload(c, 1),
      buildCardPushPayload(c, 1, { kind: "follow-up" }),
      buildChatPushPayload(c, 1),
      buildTestPushPayload(1),
    ]
    for (const payload of payloads) {
      expect(payload.title).not.toBe("Confucius")
    }
  })
})

describe("subscription validation and subject derivation", () => {
  test("validatePushSubscription accepts valid https subscription and enforces key lengths", () => {
    const valid = validatePushSubscription({
      endpoint: "  https://fcm.googleapis.com/fcm/send/abc123  ",
      keys: {
        p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
        auth: "tBHItJI5svbpez7KI4CCXg",
      },
    })
    expect(valid.endpoint).toBe("https://fcm.googleapis.com/fcm/send/abc123")
    expect(valid.keys.auth).toBe("tBHItJI5svbpez7KI4CCXg")

    // Also accepts standard base64 with padding and >16-byte auth
    const p256dhStd = Buffer.alloc(65, 4).toString("base64")
    const auth24 = Buffer.alloc(24, 9).toString("base64url")
    const validStd = validatePushSubscription({
      endpoint: "https://web.push.apple.com/sub/1",
      keys: { p256dh: p256dhStd, auth: auth24 },
    })
    expect(validStd.keys.p256dh).toBe(p256dhStd)
    expect(validStd.keys.auth).toBe(auth24)
  })

  test("validatePushSubscription rejects malformed inputs and wrong key byte lengths with 400", () => {
    const validP256dh = Buffer.alloc(65, 4).toString("base64url")
    const validAuth = Buffer.alloc(16, 7).toString("base64url")
    const shortP256dh = Buffer.alloc(64, 4).toString("base64url")
    const longP256dh = Buffer.alloc(66, 4).toString("base64url")
    const shortAuth = Buffer.alloc(15, 7).toString("base64url")

    const badInputs: unknown[] = [
      null,
      undefined,
      "string",
      [],
      {},
      { endpoint: "http://example.com/push", keys: { p256dh: validP256dh, auth: validAuth } },
      { endpoint: "not-a-url", keys: { p256dh: validP256dh, auth: validAuth } },
      { endpoint: "https://example.com/push" },
      { endpoint: "https://example.com/push", keys: { p256dh: "", auth: validAuth } },
      { endpoint: "https://example.com/push", keys: { p256dh: validP256dh, auth: "" } },
      { endpoint: "https://example.com/push", keys: { p256dh: "bad key with spaces!", auth: validAuth } },
      { endpoint: "https://example.com/push", keys: { p256dh: shortP256dh, auth: validAuth } },
      { endpoint: "https://example.com/push", keys: { p256dh: longP256dh, auth: validAuth } },
      { endpoint: "https://example.com/push", keys: { p256dh: validP256dh, auth: shortAuth } },
    ]
    for (const input of badInputs) {
      let caught: unknown
      try {
        validatePushSubscription(input)
      } catch (e) {
        caught = e
      }
      expect(caught).toBeInstanceOf(ApiError)
      expect((caught as ApiError).status).toBe(400)
    }
  })

  test("validateEndpointForDelete requires non-empty string", () => {
    expect(validateEndpointForDelete(" https://push.example/1 ")).toBe("https://push.example/1")
    expect(() => validateEndpointForDelete("")).toThrow(ApiError)
    expect(() => validateEndpointForDelete(null)).toThrow(ApiError)
  })

  test("validateOptionalReplacesEndpoint accepts omitted/empty or trimmed string and rejects invalid types", () => {
    expect(validateOptionalReplacesEndpoint(undefined)).toBeUndefined()
    expect(validateOptionalReplacesEndpoint(null)).toBeUndefined()
    expect(validateOptionalReplacesEndpoint("   ")).toBeUndefined()
    expect(validateOptionalReplacesEndpoint(" https://push.example/old ")).toBe("https://push.example/old")
    for (const bad of [123, {}, [], `https://push.example/${"a".repeat(2049)}`]) {
      let caught: unknown
      try {
        validateOptionalReplacesEndpoint(bad)
      } catch (e) {
        caught = e
      }
      expect(caught).toBeInstanceOf(ApiError)
      expect((caught as ApiError).status).toBe(400)
    }
  })

  test("VAPID subject validation normalizes https origins and enforces real emails", () => {
    expect(normalizeVapidSubject("https://Confucius.Example.com:443/settings?x=1")).toBe("https://confucius.example.com")
    expect(normalizeVapidSubject("https://app.example.com:8443/path")).toBe("https://app.example.com:8443")
    expect(normalizeVapidSubject("mailto:Alerts@Example.COM")).toBe("mailto:Alerts@example.com")

    const invalidSubjects = [
      "",
      "http://confucius.example.com",
      "https://localhost",
      "https://localhost:3000",
      "https://app.localhost",
      "https://deep.sub.localhost:8443",
      "https://127.0.0.1",
      "https://0.0.0.0",
      "https://0.0.0.0:3000",
      "https://[::1]",
      "https://user:pass@confucius.example.com",
      "mailto:",
      "mailto:notanemail",
      "mailto:user@localhost",
      "mailto:user@sub.localhost",
      "mailto:confucius@example.invalid",
      "mailto:confucius@invalid",
      "mailto:user@domain",
      "mailto:user@example.com?subject=hi",
    ]
    for (const s of invalidSubjects) {
      expect(isValidVapidSubject(s)).toBe(false)
      expect(normalizeVapidSubject(s)).toBeNull()
    }
  })

  test("deriveVapidSubjectFromRequest extracts non-local https origin with Origin header fallback", () => {
    const forwarded = new Request("http://127.0.0.1:3000/api/push/subscriptions", {
      headers: { "x-forwarded-proto": "https", host: "confucius.example.com:443" },
    })
    expect(deriveVapidSubjectFromRequest(forwarded)).toBe("https://confucius.example.com")

    const directHttps = new Request("https://inbox.example.com/api/push/subscriptions")
    expect(deriveVapidSubjectFromRequest(directHttps)).toBe("https://inbox.example.com")

    const originFallback = new Request("http://127.0.0.1:3000/api/push/subscriptions", {
      headers: { origin: "https://pwa.example.com/extra" },
    })
    expect(deriveVapidSubjectFromRequest(originFallback)).toBe("https://pwa.example.com")

    const subLocalhost = new Request("https://sub.localhost:3000/api/push/subscriptions")
    expect(deriveVapidSubjectFromRequest(subLocalhost)).toBeNull()

    const zeroHost = new Request("https://0.0.0.0:3000/api/push/subscriptions")
    expect(deriveVapidSubjectFromRequest(zeroHost)).toBeNull()

    const localhostHttps = new Request("https://localhost:3000/api/push/subscriptions")
    expect(deriveVapidSubjectFromRequest(localhostHttps)).toBeNull()

    const badOrigin = new Request("http://127.0.0.1:3000/api/push/subscriptions", {
      headers: { origin: "https://app.localhost" },
    })
    expect(deriveVapidSubjectFromRequest(badOrigin)).toBeNull()

    const mailtoOrigin = new Request("http://127.0.0.1:3000/api/push/subscriptions", {
      headers: { origin: "mailto:alerts@example.com" },
    })
    expect(deriveVapidSubjectFromRequest(mailtoOrigin)).toBeNull()

    const plainHttp = new Request("http://confucius.example.com/api/push/subscriptions")
    expect(deriveVapidSubjectFromRequest(plainHttp)).toBeNull()
  })
})

describe("push persistence and delivery (isolated :memory: DB)", () => {
  let tempDataDir: string | undefined

  beforeAll(() => {
    tempDataDir = mkdtempSync(join(tmpdir(), "confucius-push-test-"))
    process.env.DATA_DIR = tempDataDir
    delete process.env.CONFUCIUS_SEED_DEMO
    delete process.env.CONFUCIUS_OWNER_KEY
    delete process.env.CONFUCIUS_AGENT_KEYS
  })

  beforeEach(() => {
    process.env.CONFUCIUS_DB_PATH = ":memory:"
    if (tempDataDir) process.env.DATA_DIR = tempDataDir
    delete process.env.CONFUCIUS_SEED_DEMO
    delete process.env.CONFUCIUS_OWNER_KEY
    delete process.env.CONFUCIUS_AGENT_KEYS
    delete process.env.CONFUCIUS_VAPID_PUBLIC_KEY
    delete process.env.CONFUCIUS_VAPID_PRIVATE_KEY
    delete process.env.CONFUCIUS_VAPID_SUBJECT
    delete process.env.CONFUCIUS_VAPID_KEYS_PATH
    if (tempDataDir) rmSync(join(tempDataDir, "vapid-keys.json"), { force: true })
    resetDbForTest()
    ensureMigrated()
  })

  afterEach(() => {
    delete process.env.CONFUCIUS_VAPID_PUBLIC_KEY
    delete process.env.CONFUCIUS_VAPID_PRIVATE_KEY
    delete process.env.CONFUCIUS_VAPID_SUBJECT
    delete process.env.CONFUCIUS_VAPID_KEYS_PATH
  })

  afterAll(() => {
    resetDbForTest()
    if (tempDataDir) {
      rmSync(tempDataDir, { recursive: true, force: true })
      tempDataDir = undefined
    }
    const restore = (key: string, orig: string | undefined) => {
      if (orig === undefined) delete process.env[key]
      else process.env[key] = orig
    }
    restore("CONFUCIUS_DB_PATH", origDbPath)
    restore("DATA_DIR", origDataDir)
    restore("CONFUCIUS_VAPID_PUBLIC_KEY", origPub)
    restore("CONFUCIUS_VAPID_PRIVATE_KEY", origPriv)
    restore("CONFUCIUS_VAPID_SUBJECT", origSub)
    restore("CONFUCIUS_VAPID_KEYS_PATH", origKeysPath)
    restore("CONFUCIUS_SEED_DEMO", origSeedDemo)
    restore("CONFUCIUS_OWNER_KEY", origOwnerKey)
    restore("CONFUCIUS_AGENT_KEYS", origAgentKeys)
  })

  test("schema v6+ auto-generates persistent VAPID keys in a 0600 file, never in meta", () => {
    expect(DB_SCHEMA_VERSION).toBeGreaterThanOrEqual(6)
    const first = getPushConfig()
    const second = getPushConfig()
    expect(first.publicKey.length).toBeGreaterThan(20)
    expect(first.publicKey).toBe(second.publicKey)
    expect(first.subscriptionCount).toBe(0)
    expect("privateKey" in first).toBe(false)

    const keysPath = vapidKeysPath()
    expect(keysPath).toBe(join(tempDataDir!, "vapid-keys.json"))
    expect(statSync(keysPath).mode & 0o777).toBe(0o600)
    const stored = JSON.parse(readFileSync(keysPath, "utf8")) as { publicKey: string; privateKey: string }
    expect(stored.publicKey).toBe(first.publicKey)
    expect(isValidVapidKey(stored.privateKey, 32)).toBe(true)

    const metaRows = ensureMigrated()
      .prepare("SELECT key FROM meta WHERE key IN ('vapid_public_key', 'vapid_private_key')")
      .all() as { key: string }[]
    expect(metaRows).toEqual([])
  })

  test("legacy meta VAPID keys migrate to the file with exact values preserved", () => {
    const legacy = generateVAPIDKeys()
    const db = ensureMigrated()
    const ins = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)")
    ins.run("vapid_public_key", legacy.publicKey)
    ins.run("vapid_private_key", legacy.privateKey)
    expect(existsSync(vapidKeysPath())).toBe(false)

    // Same public key out: existing subscriptions stay valid.
    expect(getPushConfig().publicKey).toBe(legacy.publicKey)
    const stored = JSON.parse(readFileSync(vapidKeysPath(), "utf8")) as { publicKey: string; privateKey: string }
    expect(stored).toEqual({ publicKey: legacy.publicKey, privateKey: legacy.privateKey })
    expect(statSync(vapidKeysPath()).mode & 0o777).toBe(0o600)
    const metaRows = db
      .prepare("SELECT key FROM meta WHERE key IN ('vapid_public_key', 'vapid_private_key')")
      .all() as { key: string }[]
    expect(metaRows).toEqual([])

    // Stable across calls after migration.
    expect(getPushConfig().publicKey).toBe(legacy.publicKey)
  })

  test("migration write failure keeps using the meta pair instead of rotating", () => {
    const legacy = generateVAPIDKeys()
    const db = ensureMigrated()
    const ins = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)")
    ins.run("vapid_public_key", legacy.publicKey)
    ins.run("vapid_private_key", legacy.privateKey)
    // Read-only dir (0500): read returns ENOENT (absent), write returns EACCES (migration failure).
    const readonlyDir = join(tempDataDir!, "readonly-migration-dir")
    mkdirSync(readonlyDir, { recursive: true })
    chmodSync(readonlyDir, 0o500)
    process.env.CONFUCIUS_VAPID_KEYS_PATH = join(readonlyDir, "vapid-keys.json")

    const warnSpy = spyOn(console, "warn").mockImplementation(() => {})
    try {
      expect(getPushConfig().publicKey).toBe(legacy.publicKey)
      expect(warnSpy).toHaveBeenCalled()
      const messages = warnSpy.mock.calls.map((c) => c.join(" "))
      expect(messages.some((m) => /Could not migrate VAPID keys/.test(m))).toBe(true)
      for (const msg of messages) {
        expect(msg).not.toContain(legacy.privateKey)
      }
    } finally {
      warnSpy.mockRestore()
      chmodSync(readonlyDir, 0o700)
      rmSync(readonlyDir, { recursive: true, force: true })
    }
    // Meta copy retained for the retry; nothing rotated.
    const row = db.prepare("SELECT value FROM meta WHERE key = 'vapid_private_key'").get() as { value: string }
    expect(row.value).toBe(legacy.privateKey)
  })

  test("generation branch throws without writing meta when path exists on link but is unreadable", () => {
    const dangling = join(tempDataDir!, "dangling-vapid-keys.json")
    symlinkSync(join(tempDataDir!, "missing-vapid-target.json"), dangling)
    process.env.CONFUCIUS_VAPID_KEYS_PATH = dangling

    const warnSpy = spyOn(console, "warn").mockImplementation(() => {})
    try {
      // readFileSync follows dangling symlink -> ENOENT (absent), then linkSync fails EEXIST ("exists"),
      // and reread is not valid -> must throw without falling into catch/meta fallback.
      expect(() => getPushConfig()).toThrow(/appeared during generation but is unreadable or invalid/)
      expect(warnSpy).not.toHaveBeenCalled()
    } finally {
      warnSpy.mockRestore()
      rmSync(dangling, { force: true })
    }
    const metaRows = ensureMigrated()
      .prepare("SELECT key FROM meta WHERE key IN ('vapid_public_key', 'vapid_private_key')")
      .all() as { key: string }[]
    expect(metaRows).toEqual([])
  })

  test("corrupt keys file with no meta copy refuses to rotate; with meta it is repaired after verification", () => {
    writeFileSync(vapidKeysPath(), "not json")
    expect(() => getPushConfig()).toThrow(/Refusing to generate replacement keys/)
    expect(readFileSync(vapidKeysPath(), "utf8")).toBe("not json")

    const legacy = generateVAPIDKeys()
    const db = ensureMigrated()
    const ins = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)")
    ins.run("vapid_public_key", legacy.publicKey)
    ins.run("vapid_private_key", legacy.privateKey)
    const warnSpy = spyOn(console, "warn").mockImplementation(() => {})
    try {
      expect(getPushConfig().publicKey).toBe(legacy.publicKey)
      const messages = warnSpy.mock.calls.map((c) => c.join(" "))
      expect(messages.some((m) => /Repaired unreadable VAPID keys file/.test(m))).toBe(true)
    } finally {
      warnSpy.mockRestore()
    }
    const stored = JSON.parse(readFileSync(vapidKeysPath(), "utf8")) as { publicKey: string; privateKey: string }
    expect(stored).toEqual({ publicKey: legacy.publicKey, privateKey: legacy.privateKey })
    expect(statSync(vapidKeysPath()).mode & 0o777).toBe(0o600)
    const metaRows = db
      .prepare("SELECT key FROM meta WHERE key IN ('vapid_public_key', 'vapid_private_key')")
      .all() as { key: string }[]
    expect(metaRows).toEqual([])

    // Repair write failure keeps meta and warns without leaking private key.
    ins.run("vapid_public_key", legacy.publicKey)
    ins.run("vapid_private_key", legacy.privateKey)
    const blocker = join(tempDataDir!, "repair-blocker")
    writeFileSync(blocker, "x")
    process.env.CONFUCIUS_VAPID_KEYS_PATH = join(blocker, "vapid-keys.json")
    const repairWarnSpy = spyOn(console, "warn").mockImplementation(() => {})
    try {
      expect(getPushConfig().publicKey).toBe(legacy.publicKey)
      const messages = repairWarnSpy.mock.calls.map((c) => c.join(" "))
      expect(messages.some((m) => /could not be repaired/.test(m))).toBe(true)
      for (const msg of messages) expect(msg).not.toContain(legacy.privateKey)
    } finally {
      repairWarnSpy.mockRestore()
      rmSync(blocker, { force: true })
    }
    const retained = db.prepare("SELECT value FROM meta WHERE key = 'vapid_private_key'").get() as { value: string }
    expect(retained.value).toBe(legacy.privateKey)
  })

  test("upsert, idempotent delete, and wipeEverything clear push_subscriptions", () => {
    const sub = {
      endpoint: "https://push.example/device-1",
      keys: { p256dh: "keyA", auth: "authA" },
    }
    upsertPushSubscription(sub, "Agent/1")
    expect(countPushSubscriptions()).toBe(1)

    // Re-subscribe updates existing row without duplicating
    upsertPushSubscription({ endpoint: sub.endpoint, keys: { p256dh: "keyB", auth: "authB" } }, "Agent/2")
    expect(countPushSubscriptions()).toBe(1)
    const rows = listPushSubscriptions()
    expect(rows[0].p256dh).toBe("keyB")
    expect(rows[0].user_agent).toBe("Agent/2")

    expect(deletePushSubscription(sub.endpoint)).toBe(true)
    expect(deletePushSubscription(sub.endpoint)).toBe(false)
    expect(countPushSubscriptions()).toBe(0)

    upsertPushSubscription(sub, "Agent/3")
    expect(countPushSubscriptions()).toBe(1)
    const pubBeforeWipe = getPushConfig().publicKey
    expect(existsSync(vapidKeysPath())).toBe(true)
    const avatarsDir = join(tempDataDir!, "avatars")
    const attachmentsDir = join(tempDataDir!, "attachments")
    mkdirSync(avatarsDir, { recursive: true })
    mkdirSync(attachmentsDir, { recursive: true })
    writeFileSync(join(avatarsDir, "test.png"), "x")
    writeFileSync(join(attachmentsDir, "test.txt"), "y")
    wipeEverything()
    expect(countPushSubscriptions()).toBe(0)
    expect(existsSync(avatarsDir)).toBe(false)
    expect(existsSync(attachmentsDir)).toBe(false)
    expect(existsSync(vapidKeysPath())).toBe(false)
    // Fresh install, fresh push identity.
    expect(getPushConfig().publicKey).not.toBe(pubBeforeWipe)
  })

  test("sendPushToAll counts sent/failed and prunes 404/410 subscriptions", async () => {
    upsertPushSubscription({ endpoint: "https://push.example/ok", keys: { p256dh: "k1", auth: "a1" } }, "ua")
    upsertPushSubscription({ endpoint: "https://push.example/gone", keys: { p256dh: "k2", auth: "a2" } }, "ua")
    upsertPushSubscription({ endpoint: "https://push.example/missing", keys: { p256dh: "k3", auth: "a3" } }, "ua")
    upsertPushSubscription({ endpoint: "https://push.example/err", keys: { p256dh: "k4", auth: "a4" } }, "ua")

    const sender: PushSender = async (sub) => {
      if (sub.endpoint.endsWith("/gone")) throw Object.assign(new Error("Gone"), { statusCode: 410 })
      if (sub.endpoint.endsWith("/missing")) throw Object.assign(new Error("Not found"), { statusCode: 404 })
      if (sub.endpoint.endsWith("/err")) throw Object.assign(new Error("Server error"), { statusCode: 500 })
      return { statusCode: 201 }
    }

    const res = await sendPushToAll(buildCardPushPayload(sampleCard(), 1), { urgency: "high", sender })
    expect(res).toEqual({ sent: 1, failed: 1, pruned: 2 })
    expect(listPushSubscriptions().map((s) => s.endpoint)).toEqual([
      "https://push.example/ok",
      "https://push.example/err",
    ])
  })

  test("sendTestPush throws 409 when there are no subscriptions", async () => {
    let caught: unknown
    try {
      await sendTestPush()
    } catch (e) {
      caught = e
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect((caught as ApiError).status).toBe(409)
  })

  test("openInboxBadgeCount counts only open decide/act/know cards", () => {
    const db = ensureMigrated()
    const ins = db.prepare(
      `INSERT INTO cards (id, schema_version, created_at, updated_at, source_agent, intent, title, summary, urgency, status, dedupe_key)
       VALUES (?, 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'sage', ?, 't', 's', 'today', ?, ?)`,
    )
    ins.run("c1", "decide", "open", "k1")
    ins.run("c2", "act", "open", "k2")
    ins.run("c3", "know", "open", "k3")
    ins.run("c4", "track", "open", "k4")
    ins.run("c5", "note", "open", "k5")
    ins.run("c6", "decide", "snoozed", "k6")
    ins.run("c7", "decide", "done", "k7")
    ins.run("c8", "decide", "responded", "k8")
    expect(openInboxBadgeCount()).toBe(3)
  })

  test("patchCard wakes a snoozed card when urgency escalates", () => {
    const agent = { id: "sage", name: "Sage", role: "agent" as const, agentId: "sage" }
    const owner = { id: "owner", name: "Owner", role: "owner" as const, agentId: "owner" }
    const created = pushCard(
      agent,
      validatePush({
        intent: "decide",
        title: "Snooze wake patch test",
        summary: "Summary",
        urgency: "normal",
        dedupe_key: "patch-snooze-wake",
      }),
    )
    const snoozed = snooze(owner, created.id, "2026-12-31T10:00:00.000Z", "later")
    expect(snoozed.status).toBe("snoozed")

    const woke = patchCard(agent, created.id, { urgency: "urgent", change_note: "Now urgent" })
    expect(woke.status).toBe("open")
    expect(woke.snoozed_until).toBeUndefined()
    expect(woke.urgency).toBe("urgent")
  })

  test("vapid_subject is derived once and never flips on later origins", async () => {
    const first = new Request("http://127.0.0.1:3000/api/push/subscriptions", {
      headers: { origin: "https://first.example.com" },
    })
    recordVapidSubjectFromRequest(first)
    const second = new Request("http://127.0.0.1:3000/api/push/subscriptions", {
      headers: { origin: "https://second.example.com" },
    })
    recordVapidSubjectFromRequest(second)

    const row = ensureMigrated().prepare("SELECT value FROM meta WHERE key = 'vapid_subject'").get() as { value: string }
    expect(row.value).toBe("https://first.example.com")

    upsertPushSubscription({ endpoint: "https://push.example/sub", keys: { p256dh: "k", auth: "a" } }, "ua")
    let seenSubject = ""
    const sender: PushSender = async (_sub, _payload, opts) => {
      seenSubject = opts.vapidDetails?.subject ?? ""
    }
    await sendPushToAll(buildCardPushPayload(sampleCard(), 1), { sender })
    expect(seenSubject).toBe("https://first.example.com")
  })

  test("invalid stored vapid_subject is repaired from the request origin", () => {
    ensureMigrated().prepare("INSERT INTO meta (key, value) VALUES ('vapid_subject', 'https://localhost')").run()
    recordVapidSubjectFromRequest(
      new Request("http://127.0.0.1:3000/api/push/subscriptions", {
        headers: { origin: "https://repaired.example.com" },
      }),
    )
    const row = ensureMigrated().prepare("SELECT value FROM meta WHERE key = 'vapid_subject'").get() as { value: string }
    expect(row.value).toBe("https://repaired.example.com")
  })

  test("subscription cap rejects new devices, always refreshes known ones, prunes stale at cap", () => {
    const mk = (i: number) => ({
      endpoint: `https://push.example/device-${i}`,
      keys: { p256dh: `k${i}`, auth: `a${i}` },
    })
    for (let i = 0; i < MAX_PUSH_SUBSCRIPTIONS; i++) upsertPushSubscription(mk(i), "ua")
    expect(countPushSubscriptions()).toBe(MAX_PUSH_SUBSCRIPTIONS)

    // One past the cap: 409, count unchanged.
    let caught: unknown
    try {
      upsertPushSubscription(mk(MAX_PUSH_SUBSCRIPTIONS), "ua")
    } catch (e) {
      caught = e
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect((caught as ApiError).status).toBe(409)
    expect(countPushSubscriptions()).toBe(MAX_PUSH_SUBSCRIPTIONS)

    // Refreshing a known endpoint at the cap still works.
    upsertPushSubscription({ endpoint: mk(0).endpoint, keys: { p256dh: "rotated", auth: "a0" } }, "ua2")
    expect(countPushSubscriptions()).toBe(MAX_PUSH_SUBSCRIPTIONS)
    expect(listPushSubscriptions().find((r) => r.endpoint === mk(0).endpoint)?.p256dh).toBe("rotated")

    // A stale device is pruned under cap pressure to make room.
    const staleIso = new Date(Date.now() - 181 * 24 * 60 * 60 * 1000).toISOString()
    ensureMigrated().prepare("UPDATE push_subscriptions SET last_seen_at = ? WHERE endpoint = ?").run(staleIso, mk(1).endpoint)
    upsertPushSubscription(mk(MAX_PUSH_SUBSCRIPTIONS), "ua")
    expect(countPushSubscriptions()).toBe(MAX_PUSH_SUBSCRIPTIONS)
    const endpoints = listPushSubscriptions().map((r) => r.endpoint)
    expect(endpoints).toContain(mk(MAX_PUSH_SUBSCRIPTIONS).endpoint)
    expect(endpoints).not.toContain(mk(1).endpoint)
  })

  test("at cap, upsertPushSubscription with replacesEndpoint atomically replaces old endpoint", () => {
    const mk = (i: number) => ({
      endpoint: `https://push.example/cap-device-${i}`,
      keys: { p256dh: `k${i}`, auth: `a${i}` },
    })
    for (let i = 0; i < MAX_PUSH_SUBSCRIPTIONS; i++) upsertPushSubscription(mk(i), "ua")
    expect(countPushSubscriptions()).toBe(MAX_PUSH_SUBSCRIPTIONS)

    const rotated = {
      endpoint: "https://push.example/cap-device-rotated",
      keys: { p256dh: "k-rot", auth: "a-rot" },
    }
    upsertPushSubscription(rotated, "ua-rot", { replacesEndpoint: mk(0).endpoint })
    expect(countPushSubscriptions()).toBe(MAX_PUSH_SUBSCRIPTIONS)
    const endpoints = listPushSubscriptions().map((r) => r.endpoint)
    expect(endpoints).toContain(rotated.endpoint)
    expect(endpoints).not.toContain(mk(0).endpoint)

    // Passing the same endpoint as replacesEndpoint refreshes in place without deleting.
    const createdBefore = listPushSubscriptions().find((r) => r.endpoint === rotated.endpoint)?.created_at
    upsertPushSubscription(
      { endpoint: rotated.endpoint, keys: { p256dh: "k-rot-2", auth: "a-rot-2" } },
      "ua-rot-2",
      { replacesEndpoint: rotated.endpoint },
    )
    expect(countPushSubscriptions()).toBe(MAX_PUSH_SUBSCRIPTIONS)
    const refreshed = listPushSubscriptions().find((r) => r.endpoint === rotated.endpoint)
    expect(refreshed?.p256dh).toBe("k-rot-2")
    expect(refreshed?.created_at).toBe(createdBefore)
  })

  test("sendPushToAll refreshes last_seen_at on successful delivery so active devices resist cap pruning", async () => {
    const activeEndpoint = "https://push.example/active"
    const failingEndpoint = "https://push.example/failing"
    upsertPushSubscription({ endpoint: activeEndpoint, keys: { p256dh: "k1", auth: "a1" } }, "ua")
    upsertPushSubscription({ endpoint: failingEndpoint, keys: { p256dh: "k2", auth: "a2" } }, "ua")

    const staleIso = new Date(Date.now() - 181 * 24 * 60 * 60 * 1000).toISOString()
    ensureMigrated().prepare("UPDATE push_subscriptions SET last_seen_at = ?").run(staleIso)

    const sender: PushSender = async (sub) => {
      if (sub.endpoint === failingEndpoint) throw Object.assign(new Error("Temporary error"), { statusCode: 500 })
      return { statusCode: 201 }
    }
    const errSpy = spyOn(console, "error").mockImplementation(() => {})
    try {
      const res = await sendPushToAll(buildCardPushPayload(sampleCard(), 1), { sender })
      expect(res).toEqual({ sent: 1, failed: 1, pruned: 0 })
    } finally {
      errSpy.mockRestore()
    }

    const rows = listPushSubscriptions()
    const activeRow = rows.find((r) => r.endpoint === activeEndpoint)
    const failingRow = rows.find((r) => r.endpoint === failingEndpoint)
    expect(activeRow?.last_seen_at).not.toBe(staleIso)
    expect(Date.parse(activeRow!.last_seen_at)).toBeGreaterThan(Date.parse(staleIso))
    expect(failingRow?.last_seen_at).toBe(staleIso)

    // Fill to cap and add one more: failing (still stale) is evicted, active survives.
    for (let i = 0; i < MAX_PUSH_SUBSCRIPTIONS - 2; i++) {
      upsertPushSubscription({ endpoint: `https://push.example/fill-${i}`, keys: { p256dh: `kf${i}`, auth: `af${i}` } }, "ua")
    }
    expect(countPushSubscriptions()).toBe(MAX_PUSH_SUBSCRIPTIONS)
    upsertPushSubscription({ endpoint: "https://push.example/new-device", keys: { p256dh: "kn", auth: "an" } }, "ua")
    expect(countPushSubscriptions()).toBe(MAX_PUSH_SUBSCRIPTIONS)
    const endpoints = listPushSubscriptions().map((r) => r.endpoint)
    expect(endpoints).toContain(activeEndpoint)
    expect(endpoints).not.toContain(failingEndpoint)
  })

  test("stale subscriptions are not pruned while under the cap", () => {
    upsertPushSubscription({ endpoint: "https://push.example/quiet", keys: { p256dh: "k", auth: "a" } }, "ua")
    const staleIso = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString()
    ensureMigrated().prepare("UPDATE push_subscriptions SET last_seen_at = ?").run(staleIso)
    upsertPushSubscription({ endpoint: "https://push.example/new", keys: { p256dh: "k", auth: "a" } }, "ua")
    expect(countPushSubscriptions()).toBe(2)
  })

  test("invalid CONFUCIUS_VAPID_SUBJECT warns and allows request origin derivation", async () => {
    const warnSpy = spyOn(console, "warn").mockImplementation(() => {})
    try {
      process.env.CONFUCIUS_VAPID_SUBJECT = "mailto:bad@example.invalid"
      const req = new Request("http://127.0.0.1:3000/api/push/subscriptions", {
        headers: { origin: "https://derived.example.com" },
      })
      recordVapidSubjectFromRequest(req)

      upsertPushSubscription({ endpoint: "https://push.example/sub", keys: { p256dh: "k", auth: "a" } }, "ua")
      let seenSubject = ""
      const sender: PushSender = async (_sub, _payload, opts) => {
        seenSubject = opts.vapidDetails?.subject ?? ""
      }
      await sendPushToAll(buildCardPushPayload(sampleCard(), 1), { sender })
      expect(seenSubject).toBe("https://derived.example.com")
      expect(warnSpy).toHaveBeenCalled()
    } finally {
      warnSpy.mockRestore()
    }
  })

  test("partial or malformed env VAPID keys warn without logging private key and fall back", async () => {
    const valid = generateVAPIDKeys()
    expect(isValidVapidKey(valid.publicKey, 65)).toBe(true)
    expect(isValidVapidKey(valid.privateKey, 32)).toBe(true)
    expect(isValidVapidKey(`${valid.publicKey}=`, 65)).toBe(false)

    // Baseline generated key stored in the keys file
    const generatedPub = getPushConfig().publicKey

    const warnSpy = spyOn(console, "warn").mockImplementation(() => {})
    try {
      // Partial pair: only public key set
      process.env.CONFUCIUS_VAPID_PUBLIC_KEY = valid.publicKey
      delete process.env.CONFUCIUS_VAPID_PRIVATE_KEY
      expect(getPushConfig().publicKey).toBe(generatedPub)
      expect(warnSpy).toHaveBeenCalled()

      // Partial pair: only private key set (never log private key material)
      warnSpy.mockClear()
      const secretPrivate = valid.privateKey
      delete process.env.CONFUCIUS_VAPID_PUBLIC_KEY
      process.env.CONFUCIUS_VAPID_PRIVATE_KEY = secretPrivate
      expect(getPushConfig().publicKey).toBe(generatedPub)
      expect(warnSpy).toHaveBeenCalled()
      for (const call of warnSpy.mock.calls) {
        expect(call.join(" ")).not.toContain(secretPrivate)
      }

      // Malformed pair: wrong byte length / padded base64
      warnSpy.mockClear()
      const badSecret = "SUPER_SECRET_PRIVATE_KEY_DO_NOT_LOG"
      process.env.CONFUCIUS_VAPID_PUBLIC_KEY = `${valid.publicKey}=`
      process.env.CONFUCIUS_VAPID_PRIVATE_KEY = badSecret
      expect(getPushConfig().publicKey).toBe(generatedPub)
      expect(warnSpy).toHaveBeenCalled()
      for (const call of warnSpy.mock.calls) {
        expect(call.join(" ")).not.toContain(badSecret)
      }

      // Valid env pair is used directly
      warnSpy.mockClear()
      process.env.CONFUCIUS_VAPID_PUBLIC_KEY = valid.publicKey
      process.env.CONFUCIUS_VAPID_PRIVATE_KEY = valid.privateKey
      expect(getPushConfig().publicKey).toBe(valid.publicKey)
      expect(warnSpy).not.toHaveBeenCalled()
    } finally {
      warnSpy.mockRestore()
    }
  })
})
