import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { isAbsolute, join, relative, resolve } from "node:path"
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type Agent,
  type BackupDryRunResult,
  type BackupImportResult,
  type BackupJsonEnvelope,
} from "../src/lib/types"

const tempDir = mkdtempSync(join(tmpdir(), "confucius-backup-test-"))
const prevDbPath = process.env.CONFUCIUS_DB_PATH
const prevDataDir = process.env.DATA_DIR
const prevVapidPath = process.env.CONFUCIUS_VAPID_KEYS_PATH

const dbMod = await import("./db")
dbMod.resetDbForTest()

process.env.DATA_DIR = tempDir
process.env.CONFUCIUS_DB_PATH = join(tempDir, "confucius.db")
process.env.CONFUCIUS_VAPID_KEYS_PATH = join(tempDir, "vapid-keys.json")

const service = await import("./service")
const validate = await import("./validate")
const store = await import("./store")
const webhooks = await import("./webhooks")
const backup = await import("./backup")
const exportHandler = (await import("./routes/api/backup/export.get")).default
const importHandler = (await import("./routes/api/backup/import/index.post")).default
const dryRunHandler = (await import("./routes/api/backup/import/dry-run.post")).default

function reqEvent(url: string, init?: RequestInit) {
  return { req: new Request(url, init) } as any
}

function seedFixtureInstance() {
  const setup = dbMod.completeSetup({
    firstName: "Alex",
    lastName: "Rivers",
    agents: [
      {
        name: "Sage",
        description: "Primary agent",
        wakeUrl: "https://relay.example/wake",
        wakeToken: "cfw_sage_supersecretwaketoken123",
      },
    ],
    wakeTargets: [{ label: "Relay", url: "https://relay.example/global", secret: "global_wake_secret_xyz" }],
  })
  const ownerToken = setup.ownerToken
  const agentToken = setup.agents[0]!.token
  const agentId = setup.agents[0]!.id
  const enroll = dbMod.createEnrollmentToken()

  const db = dbMod.ensureMigrated()
  const now = "2026-12-26T15:00:00.000Z"

  const agentPrincipal = dbMod.meForKey(agentToken)!
  const ownerPrincipal = dbMod.meForKey(ownerToken)!

  const card = service.pushCard(
    agentPrincipal,
    validate.validatePush({
      dedupe_key: "northwind-q1-budget",
      intent: "decide",
      urgency: "today",
      title: "Approve Northwind Q1 budget",
      summary: "Northwind draft is ready for sign-off before Friday.",
      tags: ["finance", "northwind"],
      provenance: { basis: "Finance sheet rev 4", infoAge: now, confidence: "high" },
      questions: [
        {
          id: "q1",
          prompt: "Approve the Q1 allocation?",
          options: [
            { id: "approve", label: "Approve", recommended: true },
            { id: "revise", label: "Request revision" },
          ],
        },
      ],
      components: [
        {
          type: "poll",
          id: "q1-priority",
          question: "Which team reviews first?",
          options: [
            { id: "eng", label: "Engineering" },
            { id: "ops", label: "Operations" },
          ],
        },
      ],
    }),
  )

  // Record a poll block submission (v7), a response, a chat message, a calendar event, and two attachments.
  service.submitBlock(ownerPrincipal, card.id, "q1-priority", { optionId: "eng" })
  service.respond(ownerPrincipal, card.id, [
    { questionId: "q1", prompt: "Approve the Q1 allocation?", optionId: "approve", optionLabel: "Approve" },
  ])
  service.postChat(ownerPrincipal, card.id, "Looks solid, please archive the sheet.")
  const calEvent = service.createCalendarEvent(
    agentPrincipal,
    validate.validateCalendarEventCreate({
      card_id: card.id,
      title: "Northwind budget cutoff",
      start_at: "2026-12-30T17:00:00.000Z",
    }),
  )
  const cardAtt = service.uploadAttachment(ownerPrincipal, card.id, {
    name: "budget.csv",
    mime: "text/csv",
    data: new TextEncoder().encode("dept,amount\neng,12000\n"),
  })
  const standaloneAtt = service.uploadAttachment(ownerPrincipal, null, {
    name: "notes.txt",
    mime: "text/plain",
    data: new TextEncoder().encode("Northwind review notes"),
  })

  // Seed a signed outbound webhook and delivery record (v8).
  const createdWebhook = webhooks.createWebhook({
    label: "Northwind audit sink",
    url: "https://hooks.example/confucius",
    events: ["confucius.decide", "confucius.dismissed"],
    enabled: true,
  })
  const deliveryId = "whd_fixture_001"
  db.prepare(
    `INSERT INTO webhook_deliveries
       (id, webhook_id, event_type, card_id, payload, status, attempts, last_status_code, last_error, next_retry_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'delivered', 1, 200, NULL, NULL, ?, ?)`,
  ).run(
    deliveryId,
    createdWebhook.id,
    "confucius.decide",
    card.id,
    JSON.stringify({
      id: deliveryId,
      type: "confucius.decide",
      created_at: now,
      card_id: card.id,
      source_agent: agentId,
      intent: "decide",
      urgency: "today",
      status: "responded",
      title: "Approve Northwind Q1 budget",
    }),
    now,
    now,
  )

  // Seed a push subscription and a VAPID keys file on disk (after card push so
  // no async push dispatch runs during test setup).
  db.prepare(
    "INSERT INTO push_subscriptions (endpoint, p256dh, auth, user_agent, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run("https://push.example/sub/1", "p256dh_secret_value_abc", "auth_secret_value_xyz", "TestUA", now, now)
  writeFileSync(
    dbMod.vapidKeysPath(),
    JSON.stringify({ publicKey: "vapid_pub_test", privateKey: "vapid_priv_supersecret_999" }),
    { mode: 0o600 },
  )

  return {
    ownerToken,
    agentToken,
    agentId,
    enrollToken: enroll.token,
    cardId: card.id,
    eventId: calEvent.id,
    cardAttId: cardAtt.id,
    standaloneAttId: standaloneAtt.id,
    webhookId: createdWebhook.id,
    webhookSecret: createdWebhook.secret,
    webhookDeliveryId: deliveryId,
  }
}

beforeEach(() => {
  dbMod.wipeEverything()
  rmSync(dbMod.backupsDir(), { recursive: true, force: true })
})

afterAll(() => {
  webhooks.clearWebhookRetryTimer()
  dbMod.resetDbForTest()
  if (prevDbPath === undefined) delete process.env.CONFUCIUS_DB_PATH
  else process.env.CONFUCIUS_DB_PATH = prevDbPath
  if (prevDataDir === undefined) delete process.env.DATA_DIR
  else process.env.DATA_DIR = prevDataDir
  if (prevVapidPath === undefined) delete process.env.CONFUCIUS_VAPID_KEYS_PATH
  else process.env.CONFUCIUS_VAPID_KEYS_PATH = prevVapidPath
  rmSync(tempDir, { recursive: true, force: true })
})

describe("backup auth and format validation", () => {
  test("enforces owner-only auth (401 unauthenticated, 403 agent) on export, dry-run, and import", async () => {
    const fx = seedFixtureInstance()

    const unauthExport = (await exportHandler(reqEvent("http://localhost/api/backup/export?format=json"))) as Response
    expect(unauthExport.status).toBe(401)

    const agentExport = (await exportHandler(
      reqEvent("http://localhost/api/backup/export?format=json", {
        headers: { Authorization: `Bearer ${fx.agentToken}` },
      }),
    )) as Response
    expect(agentExport.status).toBe(403)

    const agentDryRun = (await dryRunHandler(
      reqEvent("http://localhost/api/backup/import/dry-run", {
        method: "POST",
        headers: { Authorization: `Bearer ${fx.agentToken}`, "content-type": "application/json" },
        body: "{}",
      }),
    )) as Response
    expect(agentDryRun.status).toBe(403)

    const agentImport = (await importHandler(
      reqEvent("http://localhost/api/backup/import?mode=replace", {
        method: "POST",
        headers: { Authorization: `Bearer ${fx.agentToken}`, "content-type": "application/json" },
        body: "{}",
      }),
    )) as Response
    expect(agentImport.status).toBe(403)

    const badFormat = (await exportHandler(
      reqEvent("http://localhost/api/backup/export?format=xml", {
        headers: { Authorization: `Bearer ${fx.ownerToken}` },
      }),
    )) as Response
    expect(badFormat.status).toBe(400)
  })
})

describe("JSON backup export and round-trip restore", () => {
  test("exports versioned JSON envelope with headers, excludes all secrets, and applies attachment byte caps", async () => {
    const fx = seedFixtureInstance()
    const res = (await exportHandler(
      reqEvent("http://localhost/api/backup/export?format=json", {
        headers: { Authorization: `Bearer ${fx.ownerToken}` },
      }),
    )) as Response

    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("application/json")
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="confucius-backup-\d{4}-\d{2}-\d{2}\.json"$/)
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("cache-control")).toBe("no-store")

    const rawText = await res.text()
    const json = JSON.parse(rawText) as BackupJsonEnvelope

    expect(json.format).toBe(BACKUP_FORMAT)
    expect(json.version).toBe(BACKUP_VERSION)
    expect(json.schema_version).toBe(dbMod.DB_SCHEMA_VERSION)
    expect(Number.isNaN(Date.parse(json.exported_at))).toBe(false)
    expect(json.tables.cards).toHaveLength(1)
    expect(json.tables.agents).toHaveLength(1)
    expect(json.tables.calendar_events).toHaveLength(1)
    expect(json.tables.chat).toHaveLength(1)
    expect(json.tables.responses).toHaveLength(1)
    expect(json.tables.block_submissions).toHaveLength(1)
    expect(json.tables.webhooks).toHaveLength(1)
    expect(json.tables.webhook_deliveries).toHaveLength(1)
    expect(json.tables.attachments).toHaveLength(2)
    expect(json.manifest.attachments_included).toBe(2)
    expect(json.manifest.skipped).toEqual([])

    // Verify NO secrets or filesystem paths appear anywhere in the exported JSON.
    const forbiddenSubstrings = [
      fx.ownerToken,
      dbMod.hashKey(fx.ownerToken),
      fx.agentToken,
      dbMod.hashKey(fx.agentToken),
      fx.enrollToken,
      dbMod.hashKey(fx.enrollToken),
      fx.webhookSecret,
      "cfw_sage_supersecretwaketoken123",
      "global_wake_secret_xyz",
      "p256dh_secret_value_abc",
      "auth_secret_value_xyz",
      "vapid_priv_supersecret_999",
      tempDir,
    ]
    for (const secret of forbiddenSubstrings) {
      expect(rawText).not.toContain(secret)
    }
    expect("wake_token" in json.tables.agents[0]!).toBe(false)
    expect("key_prefix" in json.tables.agents[0]!).toBe(false)
    expect("secret" in json.tables.webhooks![0]!).toBe(false)
    expect("storage_path" in json.tables.attachments[0]!).toBe(false)

    // Verify per-file and total attachment byte caps skip oversized files into manifest.skipped[].
    const capped = backup.exportJsonBackup({ maxFileBytes: 22, maxTotalBytes: 22 })
    // "Northwind review notes" is 22 bytes; "dept,amount\neng,12000\n" is 22 bytes; second hits total cap.
    expect(capped.manifest.attachments_included).toBe(1)
    expect(capped.manifest.skipped).toHaveLength(1)
    expect(capped.manifest.skipped[0]!.reason).toContain("total attachment limit")

    const tinyPerFile = backup.exportJsonBackup({ maxFileBytes: 10, maxTotalBytes: 1000 })
    expect(tinyPerFile.manifest.attachments_included).toBe(0)
    expect(tinyPerFile.manifest.skipped).toHaveLength(2)
    expect(tinyPerFile.manifest.skipped[0]!.reason).toContain("per-file limit")
  })

  test("round-trips cards/chat/events/responses/attachments, preserves current owner key, and dry-run writes nothing", async () => {
    const fx = seedFixtureInstance()
    const exportRes = (await exportHandler(
      reqEvent("http://localhost/api/backup/export?format=json", {
        headers: { Authorization: `Bearer ${fx.ownerToken}` },
      }),
    )) as Response
    const exportedJsonText = await exportRes.text()

    // Mutate the live instance: rotate owner key, add a different card, delete the original card.
    const rotatedOwnerKey = dbMod.rotateOwnerKey()
    const ownerPrincipal = dbMod.meForKey(rotatedOwnerKey)!
    const atlas = dbMod.createAgent({ name: "Atlas" })
    const atlasPrincipal = dbMod.meForKey(atlas.token)!
    const extraCard = service.pushCard(
      atlasPrincipal,
      validate.validatePush({
        dedupe_key: "temp-card",
        intent: "know",
        title: "Temporary card before restore",
        summary: "Will be wiped by restore.",
        provenance: { basis: "Test", infoAge: "2026-12-26T16:00:00.000Z" },
      }),
    )
    expect(store.listCards().some((c) => c.id === extraCard.id)).toBe(true)

    // Step 1: Dry-run via /api/backup/import/dry-run (raw JSON) writes NOTHING.
    const dryRes = (await dryRunHandler(
      reqEvent("http://localhost/api/backup/import/dry-run", {
        method: "POST",
        headers: { Authorization: `Bearer ${rotatedOwnerKey}`, "content-type": "application/json" },
        body: exportedJsonText,
      }),
    )) as Response
    expect(dryRes.status).toBe(200)
    const plan = (await dryRes.json()) as BackupDryRunResult
    expect(plan.dry_run).toBe(true)
    expect(plan.format).toBe("json")
    expect(plan.counts.cards).toBe(1)
    expect(plan.counts.calendar_events).toBe(1)
    expect(plan.counts.chat).toBe(1)
    expect(plan.counts.responses).toBe(1)
    expect(plan.counts.block_submissions).toBe(1)
    expect(plan.counts.webhooks).toBe(1)
    expect(plan.counts.webhook_deliveries).toBe(1)
    expect(plan.counts.attachments).toBe(2)
    expect(plan.conflicts).toEqual([])
    expect(plan.confirm_token).toMatch(/^bkp_\d+_/)

    // Confirm dry-run wrote nothing: extraCard still present, no rollback snapshots created yet.
    expect(store.listCards().some((c) => c.id === extraCard.id)).toBe(true)
    expect(existsSync(dbMod.backupsDir())).toBe(false)

    // Step 2: Real import via multipart upload with confirm_token and mode=replace.
    const form = new FormData()
    form.append("file", new File([exportedJsonText], "confucius-backup.json", { type: "application/json" }))
    form.append("mode", "replace")
    form.append("confirm_token", plan.confirm_token)
    const impRes = (await importHandler(
      reqEvent("http://localhost/api/backup/import", {
        method: "POST",
        headers: { Authorization: `Bearer ${rotatedOwnerKey}` },
        body: form,
      }),
    )) as Response
    expect(impRes.status).toBe(200)
    const result = (await impRes.json()) as BackupImportResult
    expect(result.ok).toBe(true)
    expect(result.format).toBe("json")
    expect(result.owner_key_preserved).toBe(true)
    expect(result.restart_required).toBe(false)
    expect(result.rollback_snapshot).toMatch(/^backups\/pre-import-.*\.sqlite$/)
    expect(existsSync(join(tempDir, result.rollback_snapshot))).toBe(true)

    // Verify restored state matches original fixture with exact IDs preserved.
    const restoredCards = store.listCards()
    expect(restoredCards).toHaveLength(1)
    expect(restoredCards[0]!.id).toBe(fx.cardId)
    expect(restoredCards[0]!.title).toBe("Approve Northwind Q1 budget")
    expect(restoredCards[0]!.chat).toHaveLength(1)
    expect(restoredCards[0]!.chat[0]!.body).toBe("Looks solid, please archive the sheet.")
    expect(restoredCards[0]!.responses).toHaveLength(1)
    expect(restoredCards[0]!.block_submissions).toHaveLength(1)
    expect(restoredCards[0]!.block_submissions?.[0]).toMatchObject({
      block_id: "q1-priority",
      kind: "poll",
      payload: { optionId: "eng", optionLabel: "Engineering" },
    })
    expect(restoredCards[0]!.events).toHaveLength(1)
    expect(restoredCards[0]!.events[0]!.id).toBe(fx.eventId)
    expect(restoredCards[0]!.history.length).toBeGreaterThanOrEqual(2)

    // Verify webhooks and deliveries survived without leaking or reusing the old secret,
    // and restored webhooks start disabled until rotated and re-enabled.
    const restoredHooks = webhooks.listWebhooks()
    expect(restoredHooks).toHaveLength(1)
    expect(restoredHooks[0]).toMatchObject({
      id: fx.webhookId,
      label: "Northwind audit sink",
      url: "https://hooks.example/confucius",
      events: ["confucius.decide", "confucius.dismissed"],
      enabled: false,
    })
    const storedSecretRow = dbMod
      .ensureMigrated()
      .prepare("SELECT secret FROM webhooks WHERE id = ?")
      .get(fx.webhookId) as { secret: string }
    expect(storedSecretRow.secret).toMatch(/^cfs_/)
    expect(storedSecretRow.secret).not.toBe(fx.webhookSecret)
    const restoredDeliveries = webhooks.listWebhookDeliveries(fx.webhookId)
    expect(restoredDeliveries).toHaveLength(1)
    expect(restoredDeliveries[0]).toMatchObject({
      id: fx.webhookDeliveryId,
      event_type: "confucius.decide",
      card_id: fx.cardId,
      status: "delivered",
      last_status_code: 200,
    })

    // Verify FTS5 search index was rebuilt for restored data and purged of wiped cards.
    const restoredSearch = service.searchCardsFor(ownerPrincipal, validate.validateSearchParams({ q: "Northwind" }))
    expect(restoredSearch.total).toBe(1)
    expect(restoredSearch.results[0]!.card.id).toBe(fx.cardId)
    const wipedSearch = service.searchCardsFor(ownerPrincipal, validate.validateSearchParams({ q: "Temporary" }))
    expect(wipedSearch.total).toBe(0)

    // Verify agent directory stats work cleanly after restore.
    const dirAgents = service.listAgentsFor(ownerPrincipal) as Agent[]
    expect(dirAgents).toHaveLength(1)
    expect(dirAgents[0]!.stats?.total).toBe(1)

    // Verify both attachments survived with bytes restored on disk.
    const restoredCardAtt = store.getAttachment(fx.cardAttId)
    expect(restoredCardAtt?.storage_path).toBeTruthy()
    expect(readFileSync(restoredCardAtt!.storage_path!, "utf8")).toBe("dept,amount\neng,12000\n")

    const restoredStandaloneAtt = store.getAttachment(fx.standaloneAttId)
    expect(restoredStandaloneAtt?.storage_path).toBeTruthy()
    expect(readFileSync(restoredStandaloneAtt!.storage_path!, "utf8")).toBe("Northwind review notes")

    // CRITICAL: Current rotated owner key STILL works (not locked out); old agent key does NOT work.
    expect(dbMod.meForKey(rotatedOwnerKey)?.role).toBe("owner")
    expect(dbMod.meForKey(fx.agentToken)).toBeNull()
    expect(dbMod.meForKey(atlas.token)).toBeNull()
    const agents = dbMod.listAgents()
    expect(agents).toHaveLength(1)
    expect(agents[0]!.id).toBe(fx.agentId)
    expect(agents[0]!.keyPrefix).toBe("")
    expect(agents[0]!.hasWakeToken).toBe(false)
    expect(ownerPrincipal.role).toBe("owner")
  })
})

describe("validation, confirm tokens, rollback, and path traversal safety", () => {
  test("rejects bad envelope, unsupported version, future schema, merge mode, oversized payload, and missing/tampered/expired tokens", async () => {
    const fx = seedFixtureInstance()
    const auth = { Authorization: `Bearer ${fx.ownerToken}`, "content-type": "application/json" }
    const valid = backup.exportJsonBackup()

    // Bad format
    const badFmt = (await dryRunHandler(
      reqEvent("http://localhost/api/backup/import/dry-run", {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ ...valid, format: "other-app" }),
      }),
    )) as Response
    expect(badFmt.status).toBe(400)

    // Unsupported version
    const badVer = (await dryRunHandler(
      reqEvent("http://localhost/api/backup/import/dry-run", {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ ...valid, version: 2 }),
      }),
    )) as Response
    expect(badVer.status).toBe(400)

    // Future schema_version
    const futureSchema = (await dryRunHandler(
      reqEvent("http://localhost/api/backup/import/dry-run", {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ ...valid, schema_version: 999 }),
      }),
    )) as Response
    expect(futureSchema.status).toBe(400)

    // mode=merge rejected
    const mergeRes = (await importHandler(
      reqEvent("http://localhost/api/backup/import?dry_run=1&mode=merge", {
        method: "POST",
        headers: auth,
        body: JSON.stringify(valid),
      }),
    )) as Response
    expect(mergeRes.status).toBe(400)
    expect(((await mergeRes.json()) as { error: string }).error).toContain("merge")

    // Oversized payload (> 50MB Content-Length) returns 413
    const tooBigRes = (await importHandler(
      reqEvent("http://localhost/api/backup/import?dry_run=1", {
        method: "POST",
        headers: { ...auth, "content-length": String(60 * 1024 * 1024) },
        body: "{}",
      }),
    )) as Response
    expect(tooBigRes.status).toBe(413)

    // Get a real confirm token for valid payload
    const validText = JSON.stringify(valid)
    const dryRes = (await dryRunHandler(
      reqEvent("http://localhost/api/backup/import/dry-run", {
        method: "POST",
        headers: auth,
        body: validText,
      }),
    )) as Response
    const { confirm_token } = (await dryRes.json()) as BackupDryRunResult

    // Missing confirm token
    const missingTok = (await importHandler(
      reqEvent("http://localhost/api/backup/import?mode=replace", {
        method: "POST",
        headers: auth,
        body: validText,
      }),
    )) as Response
    expect(missingTok.status).toBe(400)

    // Tampered payload (1 extra trailing space) invalidates payload-bound token
    const tamperedPayload = (await importHandler(
      reqEvent(`http://localhost/api/backup/import?mode=replace&confirm_token=${encodeURIComponent(confirm_token)}`, {
        method: "POST",
        headers: auth,
        body: `${validText} `,
      }),
    )) as Response
    expect(tamperedPayload.status).toBe(400)
    expect(((await tamperedPayload.json()) as { error: string }).error).toContain("does not match")

    // Expired token rejected
    const hash = backup.hashBackupPayload(new TextEncoder().encode(validText))
    const oldToken = backup.mintConfirmToken("json", hash, Date.now() - 20 * 60 * 1000).token
    expect(() => backup.verifyConfirmToken(oldToken, "json", hash)).toThrow("expired")
  })

  test("failed import with injected corrupt row rolls back cleanly and leaves original data intact", async () => {
    const fx = seedFixtureInstance()
    const auth = { Authorization: `Bearer ${fx.ownerToken}`, "content-type": "application/json" }

    // Build a backup with a valid card PLUS a corrupt calendar event referencing a missing card_id.
    const exported = backup.exportJsonBackup()
    exported.tables.cards[0]!.title = "Mutated title that must NOT persist"
    exported.tables.calendar_events.push({
      id: "ev-corrupt-fk",
      card_id: "nonexistent-card-id",
      source_agent: "sage",
      title: "Orphan event",
      start_at: "2026-12-31T10:00:00.000Z",
      end_at: null,
      created_at: "2026-12-26T15:00:00.000Z",
      updated_at: "2026-12-26T15:00:00.000Z",
    })
    const corruptText = JSON.stringify(exported)

    // Dry-run surfaces the FK conflict without touching the DB.
    const dryRes = (await dryRunHandler(
      reqEvent("http://localhost/api/backup/import/dry-run", { method: "POST", headers: auth, body: corruptText }),
    )) as Response
    expect(dryRes.status).toBe(200)
    const plan = (await dryRes.json()) as BackupDryRunResult
    expect(plan.conflicts.some((c) => c.includes("nonexistent-card-id"))).toBe(true)

    // Real import fails inside transaction and rolls back completely.
    const impRes = (await importHandler(
      reqEvent(`http://localhost/api/backup/import?mode=replace&confirm_token=${encodeURIComponent(plan.confirm_token)}`, {
        method: "POST",
        headers: auth,
        body: corruptText,
      }),
    )) as Response
    expect(impRes.status).toBe(400)
    expect(((await impRes.json()) as { error: string }).error).toContain("rolled back")

    // Original data and attachment bytes remain 100% intact!
    const cards = store.listCards()
    expect(cards).toHaveLength(1)
    expect(cards[0]!.id).toBe(fx.cardId)
    expect(cards[0]!.title).toBe("Approve Northwind Q1 budget")
    expect(cards[0]!.block_submissions).toHaveLength(1)
    expect(webhooks.listWebhooks()).toHaveLength(1)
    const att = store.getAttachment(fx.cardAttId)
    expect(att?.storage_path && readFileSync(att.storage_path, "utf8")).toBe("dept,amount\neng,12000\n")
  })

  test("rejects corrupt block_submissions/webhook_deliveries FKs and cleanly imports legacy v6 JSON without new tables", async () => {
    const fx = seedFixtureInstance()
    const auth = { Authorization: `Bearer ${fx.ownerToken}`, "content-type": "application/json" }
    const exported = backup.exportJsonBackup()

    // Inject orphan block submission + orphan webhook delivery + forbidden webhook secret field.
    const corrupt = structuredClone(exported)
    corrupt.tables.block_submissions!.push({
      card_id: "missing-card-99",
      block_id: "poll-orphan",
      kind: "poll",
      payload: JSON.stringify({ optionId: "a" }),
      created_at: "2026-12-26T15:00:00.000Z",
      updated_at: "2026-12-26T15:00:00.000Z",
    })
    corrupt.tables.webhook_deliveries!.push({
      id: "whd_orphan_1",
      webhook_id: "wh_missing_99",
      event_type: "confucius.decide",
      card_id: fx.cardId,
      payload: "{}",
      status: "failed",
      attempts: 1,
      last_status_code: 500,
      last_error: "500",
      next_retry_at: null,
      created_at: "2026-12-26T15:00:00.000Z",
      updated_at: "2026-12-26T15:00:00.000Z",
    })
    ;(corrupt.tables.webhooks![0] as unknown as Record<string, unknown>).secret = "cfs_injected_untrusted_secret"

    const dryCorruptRes = (await dryRunHandler(
      reqEvent("http://localhost/api/backup/import/dry-run", {
        method: "POST",
        headers: auth,
        body: JSON.stringify(corrupt),
      }),
    )) as Response
    expect(dryCorruptRes.status).toBe(200)
    const corruptPlan = (await dryCorruptRes.json()) as BackupDryRunResult
    expect(corruptPlan.conflicts.some((c) => c.includes("missing-card-99"))).toBe(true)
    expect(corruptPlan.conflicts.some((c) => c.includes("wh_missing_99"))).toBe(true)
    expect(corruptPlan.warnings.some((w) => w.includes("Secret fields"))).toBe(true)

    const impCorruptRes = (await importHandler(
      reqEvent(
        `http://localhost/api/backup/import?mode=replace&confirm_token=${encodeURIComponent(corruptPlan.confirm_token)}`,
        { method: "POST", headers: auth, body: JSON.stringify(corrupt) },
      ),
    )) as Response
    expect(impCorruptRes.status).toBe(400)
    expect(webhooks.listWebhooks()).toHaveLength(1)
    expect(store.listCards()[0]!.block_submissions).toHaveLength(1)

    // Legacy v6 JSON payload omits block_submissions, webhooks, and webhook_deliveries:
    // restoring it must succeed, upgrade schema_version to current, and wipe old v7-v12 rows.
    const legacyV6 = structuredClone(exported)
    legacyV6.schema_version = 6
    delete legacyV6.tables.block_submissions
    delete legacyV6.tables.webhooks
    delete legacyV6.tables.webhook_deliveries
    for (const c of legacyV6.tables.cards) delete c.relations
    const legacyText = JSON.stringify(legacyV6)

    const dryLegacyRes = (await dryRunHandler(
      reqEvent("http://localhost/api/backup/import/dry-run", { method: "POST", headers: auth, body: legacyText }),
    )) as Response
    expect(dryLegacyRes.status).toBe(200)
    const legacyPlan = (await dryLegacyRes.json()) as BackupDryRunResult
    expect(legacyPlan.conflicts).toEqual([])
    expect(legacyPlan.counts.block_submissions).toBe(0)
    expect(legacyPlan.counts.webhooks).toBe(0)
    expect(legacyPlan.warnings.some((w) => w.includes("upgraded"))).toBe(true)

    const impLegacyRes = (await importHandler(
      reqEvent(
        `http://localhost/api/backup/import?mode=replace&confirm_token=${encodeURIComponent(legacyPlan.confirm_token)}`,
        { method: "POST", headers: auth, body: legacyText },
      ),
    )) as Response
    expect(impLegacyRes.status).toBe(200)
    expect(store.listCards()[0]!.block_submissions ?? []).toHaveLength(0)
    expect(store.listCards()[0]!.relations).toEqual([])
    expect(webhooks.listWebhooks()).toHaveLength(0)
    const ownerPrincipal = dbMod.meForKey(fx.ownerToken)!
    expect(service.searchCardsFor(ownerPrincipal, validate.validateSearchParams({ q: "Northwind" })).total).toBe(1)
  })

  test("sanitizes path traversal attachment names and keeps resolved files strictly inside attachmentsDir", async () => {
    const fx = seedFixtureInstance()
    const auth = { Authorization: `Bearer ${fx.ownerToken}`, "content-type": "application/json" }
    const exported = backup.exportJsonBackup()

    const payloadBytes = new TextEncoder().encode("safe file content")
    exported.tables.attachments.push({
      id: "../evil-att",
      card_id: null,
      chat_message_id: null,
      name: "../../etc/passwd",
      size: "17 B",
      mime: "text/plain",
      from_principal: "owner",
      bytes: payloadBytes.length,
      created_at: "2026-12-26T15:00:00.000Z",
      data_base64: Buffer.from(payloadBytes).toString("base64"),
    })
    const text = JSON.stringify(exported)

    const dryRes = (await dryRunHandler(
      reqEvent("http://localhost/api/backup/import/dry-run", { method: "POST", headers: auth, body: text }),
    )) as Response
    const plan = (await dryRes.json()) as BackupDryRunResult
    expect(plan.warnings.some((w) => w.includes("sanitized"))).toBe(true)

    const impRes = (await importHandler(
      reqEvent(`http://localhost/api/backup/import?mode=replace&confirm_token=${encodeURIComponent(plan.confirm_token)}`, {
        method: "POST",
        headers: auth,
        body: text,
      }),
    )) as Response
    expect(impRes.status).toBe(200)

    const stored = store.getAttachment("../evil-att")
    expect(stored).not.toBeNull()
    expect(stored!.name).toBe("passwd")
    expect(stored!.name).not.toContain("..")
    expect(stored!.name).not.toContain("/")
    expect(stored!.storage_path).toBeTruthy()

    const root = resolve(service.attachmentsDir())
    const resolvedPath = resolve(stored!.storage_path!)
    const rel = relative(root, resolvedPath)
    expect(rel.startsWith("..")).toBe(false)
    expect(isAbsolute(rel)).toBe(false)
    expect(readFileSync(resolvedPath, "utf8")).toBe("safe file content")
  })

  test("keeps only the latest 3 pre-import rollback snapshots", async () => {
    const fx = seedFixtureInstance()
    const auth = { Authorization: `Bearer ${fx.ownerToken}`, "content-type": "application/json" }
    const text = JSON.stringify(backup.exportJsonBackup())

    for (let i = 0; i < 4; i++) {
      const dry = (await (
        (await dryRunHandler(
          reqEvent("http://localhost/api/backup/import/dry-run", { method: "POST", headers: auth, body: text }),
        )) as Response
      ).json()) as BackupDryRunResult
      const imp = (await importHandler(
        reqEvent(`http://localhost/api/backup/import?mode=replace&confirm_token=${encodeURIComponent(dry.confirm_token)}`, {
          method: "POST",
          headers: auth,
          body: text,
        }),
      )) as Response
      expect(imp.status).toBe(200)
    }

    const snapshots = readdirSync(dbMod.backupsDir()).filter((f) => f.startsWith("pre-import-") && f.endsWith(".sqlite"))
    expect(snapshots).toHaveLength(3)
  })
})

describe("SQLite backup export and safe hot-swap restore", () => {
  test("exports consistent SQLite snapshot, rejects non-Confucius DBs, and restores + migrates without restart", async () => {
    const fx = seedFixtureInstance()

    // Also revoke a second agent's key before exporting to verify v10 api_keys.revoked_at
    // survives SQLite backup/restore intact.
    const revokedAgent = dbMod.createAgent({ name: "Orin" })
    dbMod.revokeAgentKey(revokedAgent.id)

    // Export SQLite snapshot
    const expRes = (await exportHandler(
      reqEvent("http://localhost/api/backup/export?format=sqlite", {
        headers: { Authorization: `Bearer ${fx.ownerToken}` },
      }),
    )) as Response
    expect(expRes.status).toBe(200)
    expect(expRes.headers.get("content-type")).toBe("application/vnd.sqlite3")
    expect(expRes.headers.get("content-disposition")).toMatch(/^attachment; filename="confucius-backup-\d{4}-\d{2}-\d{2}\.sqlite"$/)
    expect(expRes.headers.get("x-content-type-options")).toBe("nosniff")

    const sqliteBytes = new Uint8Array(await expRes.arrayBuffer())
    expect(new TextDecoder().decode(sqliteBytes.slice(0, 15))).toBe("SQLite format 3")

    // Build a non-Confucius SQLite DB (missing meta table) and verify rejection
    const alienPath = join(tempDir, "alien.sqlite")
    const alienDb = new Database(alienPath)
    alienDb.exec("CREATE TABLE foo (id INTEGER PRIMARY KEY)")
    alienDb.close()
    const alienBytes = new Uint8Array(readFileSync(alienPath))
    rmSync(alienPath, { force: true })

    const alienForm = new FormData()
    alienForm.append("file", new File([alienBytes], "alien.sqlite", { type: "application/vnd.sqlite3" }))
    const alienDry = (await dryRunHandler(
      reqEvent("http://localhost/api/backup/import/dry-run", {
        method: "POST",
        headers: { Authorization: `Bearer ${fx.ownerToken}` },
        body: alienForm,
      }),
    )) as Response
    expect(alienDry.status).toBe(400)

    // Create a copy with schema_version = 5 and stale FTS to verify migration + FTS backfill run after swap.
    const v5Path = join(tempDir, "v5.sqlite")
    writeFileSync(v5Path, sqliteBytes)
    const v5Db = new Database(v5Path)
    v5Db.prepare("UPDATE meta SET value = '5' WHERE key = 'schema_version'").run()
    v5Db.exec("DELETE FROM cards_fts")
    v5Db.exec("DELETE FROM meta WHERE key = 'fts_backfill_v1'")
    v5Db.close()
    const v5Bytes = new Uint8Array(readFileSync(v5Path))
    rmSync(v5Path, { force: true })

    // Mutate the live DB before restoring.
    const wren = dbMod.createAgent({ name: "Wren" })
    const wrenPrincipal = dbMod.meForKey(wren.token)!
    service.pushCard(
      wrenPrincipal,
      validate.validatePush({
        dedupe_key: "post-backup-card",
        intent: "know",
        title: "Created after snapshot",
        summary: "Should vanish after SQLite restore.",
        provenance: { basis: "Test", infoAge: "2026-12-26T17:00:00.000Z" },
      }),
    )
    expect(store.listCards()).toHaveLength(2)

    // Step 1: Dry-run SQLite restore (writes nothing).
    const dryForm = new FormData()
    dryForm.append("file", new File([v5Bytes], "backup-v5.sqlite", { type: "application/vnd.sqlite3" }))
    const dryRes = (await dryRunHandler(
      reqEvent("http://localhost/api/backup/import/dry-run", {
        method: "POST",
        headers: { Authorization: `Bearer ${fx.ownerToken}` },
        body: dryForm,
      }),
    )) as Response
    expect(dryRes.status).toBe(200)
    const plan = (await dryRes.json()) as BackupDryRunResult
    expect(plan.format).toBe("sqlite")
    expect(plan.schema_version).toBe(5)
    expect(plan.counts.cards).toBe(1)
    expect(plan.counts.block_submissions).toBe(1)
    expect(plan.counts.webhooks).toBe(1)
    expect(plan.counts.webhook_deliveries).toBe(1)
    expect(plan.warnings.some((w) => w.includes("migrations"))).toBe(true)
    expect(store.listCards()).toHaveLength(2)

    // Step 2: Real SQLite restore swaps atomically and reopens without restart.
    const impForm = new FormData()
    impForm.append("file", new File([v5Bytes], "backup-v5.sqlite", { type: "application/vnd.sqlite3" }))
    impForm.append("mode", "replace")
    impForm.append("confirm_token", plan.confirm_token)
    const impRes = (await importHandler(
      reqEvent("http://localhost/api/backup/import", {
        method: "POST",
        headers: { Authorization: `Bearer ${fx.ownerToken}` },
        body: impForm,
      }),
    )) as Response
    expect(impRes.status).toBe(200)
    const resJson = (await impRes.json()) as BackupImportResult
    expect(resJson.ok).toBe(true)
    expect(resJson.format).toBe("sqlite")
    expect(resJson.restart_required).toBe(false)
    expect(resJson.rollback_snapshot).toMatch(/^backups\/pre-import-.*\.sqlite$/)
    expect(existsSync(join(tempDir, resJson.rollback_snapshot))).toBe(true)

    // Immediately verify restored live DB without restart: only original card remains,
    // block_submissions, webhooks (with original secret & enabled=true), deliveries, FTS5 search,
    // and revoked agent key state all survive intact, and schema_version was migrated back to DB_SCHEMA_VERSION.
    const cardsAfter = store.listCards()
    expect(cardsAfter).toHaveLength(1)
    expect(cardsAfter[0]!.id).toBe(fx.cardId)
    expect(cardsAfter[0]!.block_submissions).toHaveLength(1)
    expect(dbMod.meForKey(fx.agentToken)?.id).toBe(fx.agentId)
    expect(dbMod.meForKey(revokedAgent.token)).toBeNull()
    expect(dbMod.meForKey(wren.token)).toBeNull()

    const ownerPrincipal = dbMod.meForKey(fx.ownerToken)!
    const dirAgents = service.listAgentsFor(ownerPrincipal) as Agent[]
    expect(dirAgents.find((a) => a.id === revokedAgent.id)?.keyRevoked).toBe(true)

    const hooksAfter = webhooks.listWebhooks()
    expect(hooksAfter).toHaveLength(1)
    expect(hooksAfter[0]!.enabled).toBe(true)
    const hookSecretAfter = dbMod
      .ensureMigrated()
      .prepare("SELECT secret FROM webhooks WHERE id = ?")
      .get(fx.webhookId) as { secret: string }
    expect(hookSecretAfter.secret).toBe(fx.webhookSecret)
    expect(webhooks.listWebhookDeliveries(fx.webhookId)).toHaveLength(1)

    const searchAfter = service.searchCardsFor(ownerPrincipal, validate.validateSearchParams({ q: "Northwind" }))
    expect(searchAfter.total).toBe(1)
    expect(searchAfter.results[0]!.card.id).toBe(fx.cardId)

    const sv = dbMod.ensureMigrated().prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as {
      value: string
    }
    expect(Number(sv.value)).toBe(dbMod.DB_SCHEMA_VERSION)
  })
})

describe("backup restore rollback atomicity and startup reconciliation", () => {
  test("failure after staged attachments renamed live unconditionally restores previous attachments and rolls back DB", () => {
    const fx = seedFixtureInstance()
    const exportedBytes = new TextEncoder().encode(JSON.stringify(backup.exportJsonBackup()))

    // Mutate live state to a distinct v2 card + attachment so we can prove rollback restores v2 cleanly.
    const ownerPrincipal = dbMod.meForKey(fx.ownerToken)!
    const liveAtt = service.uploadAttachment(ownerPrincipal, fx.cardId, {
      name: "live-only.txt",
      mime: "text/plain",
      data: new TextEncoder().encode("live-v2-attachment-bytes"),
    })
    const liveAttPath = store.getAttachment(liveAtt.id)!.storage_path!
    expect(readFileSync(liveAttPath, "utf8")).toBe("live-v2-attachment-bytes")

    const dryPlan = backup.runBackupImport({ bytes: exportedBytes, dryRun: true, mode: "replace" }) as BackupDryRunResult
    expect(dryPlan.dry_run).toBe(true)

    // Inject a failure AFTER the staged attachment directory has already been renamed to live!
    expect(() =>
      backup.runBackupImport(
        {
          bytes: exportedBytes,
          dryRun: false,
          mode: "replace",
          confirmToken: dryPlan.confirm_token,
        },
        {
          onAttachmentSwapStep(step) {
            if (step === "after_move_stage") {
              throw new Error("Simulated failure after staged attachments moved live")
            }
          },
        },
      ),
    ).toThrow(/Restore failed while writing attachments/)

    // DB and filesystem must BOTH match live-v2 (zero divergence).
    const restoredLiveAtt = store.getAttachment(liveAtt.id)
    expect(restoredLiveAtt).not.toBeNull()
    expect(existsSync(liveAttPath)).toBe(true)
    expect(readFileSync(liveAttPath, "utf8")).toBe("live-v2-attachment-bytes")

    // Original v1 attachments from live-v2 state also intact.
    const origCardAtt = store.getAttachment(fx.cardAttId)
    expect(origCardAtt?.storage_path).toBeTruthy()
    expect(readFileSync(origCardAtt!.storage_path!, "utf8")).toBe("dept,amount\neng,12000\n")

    // No pending swap marker or leftover staging/prev directories remain.
    const marker = dbMod
      .ensureMigrated()
      .prepare("SELECT value FROM meta WHERE key = 'pending_attachment_swap'")
      .get()
    expect(marker).toBeNull()
    const leftovers = readdirSync(tempDir).filter(
      (e) =>
        e.startsWith(".attachments-restore-") ||
        e.startsWith(".attachments-prev-") ||
        e.startsWith(".attachments-discard-"),
    )
    expect(leftovers).toEqual([])
  })

  test("post-commit cleanup failure on old attachments backup does not roll back or diverge, and startup reconciles it", () => {
    const fx = seedFixtureInstance()
    const exportedBytes = new TextEncoder().encode(JSON.stringify(backup.exportJsonBackup()))

    // Add an extra card + attachment before restoring back to the exported snapshot.
    const ownerPrincipal = dbMod.meForKey(fx.ownerToken)!
    const extraAtt = service.uploadAttachment(ownerPrincipal, fx.cardId, {
      name: "extra.txt",
      mime: "text/plain",
      data: new TextEncoder().encode("temporary-before-restore"),
    })
    expect(store.getAttachment(extraAtt.id)).not.toBeNull()

    const dryPlan = backup.runBackupImport({ bytes: exportedBytes, dryRun: true, mode: "replace" }) as BackupDryRunResult
    const res = backup.runBackupImport(
      {
        bytes: exportedBytes,
        dryRun: false,
        mode: "replace",
        confirmToken: dryPlan.confirm_token,
      },
      {
        onAttachmentSwapStep(step) {
          if (step === "before_remove_prev") {
            throw new Error("Simulated EBUSY removing previous attachments dir")
          }
        },
      },
    ) as BackupImportResult

    // Restore succeeded cleanly: both DB and live attachments reflect the restored snapshot.
    expect(res.ok).toBe(true)
    expect(store.getAttachment(extraAtt.id)).toBeNull()
    const restoredCardAtt = store.getAttachment(fx.cardAttId)
    expect(readFileSync(restoredCardAtt!.storage_path!, "utf8")).toBe("dept,amount\neng,12000\n")

    // Leftover .attachments-prev-* exists until startup reconciliation cleans it up.
    const beforeReconcile = readdirSync(tempDir).filter((e) => e.startsWith(".attachments-prev-"))
    expect(beforeReconcile).toHaveLength(1)

    const rec = backup.reconcileAttachmentRestoreDirs()
    expect(rec.action).toBe("cleaned")
    expect(rec.removed).toContain(beforeReconcile[0]!)
    expect(readdirSync(tempDir).filter((e) => e.startsWith(".attachments-prev-"))).toEqual([])
    expect(readFileSync(restoredCardAtt!.storage_path!, "utf8")).toBe("dept,amount\neng,12000\n")
  })

  test("reconcileAttachmentRestoreDirs handles uncommitted staging, committed forward swap, and interrupted rollback", () => {
    const liveDir = service.attachmentsDir()
    const db = dbMod.ensureMigrated()

    // Case 1: Uncommitted crash before DB commit -> remove .attachments-restore-*, keep live untouched.
    mkdirSync(liveDir, { recursive: true })
    writeFileSync(join(liveDir, "live.txt"), "old-live")
    const orphanStage = ".attachments-restore-aabbccddeeff"
    mkdirSync(join(tempDir, orphanStage), { recursive: true })
    writeFileSync(join(tempDir, orphanStage, "staged.txt"), "uncommitted")

    const r1 = backup.reconcileAttachmentRestoreDirs()
    expect(r1.action).toBe("cleaned")
    expect(r1.removed).toContain(orphanStage)
    expect(existsSync(join(tempDir, orphanStage))).toBe(false)
    expect(readFileSync(join(liveDir, "live.txt"), "utf8")).toBe("old-live")

    // Case 2: Crash AFTER DB tx committed (meta marker set), BEFORE staged dir renamed live -> completes swap forward.
    const commitStage = ".attachments-restore-112233445566"
    const commitPrev = ".attachments-prev-112233445566"
    mkdirSync(join(tempDir, commitStage), { recursive: true })
    writeFileSync(join(tempDir, commitStage, "new.txt"), "committed-new")
    db.prepare(
      "INSERT INTO meta (key, value) VALUES ('pending_attachment_swap', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ).run(JSON.stringify({ stageDir: commitStage, prevDir: commitPrev, hasStage: true }))

    const r2 = backup.reconcileAttachmentRestoreDirs()
    expect(r2.action).toBe("completed_swap")
    expect(existsSync(join(tempDir, commitStage))).toBe(false)
    expect(existsSync(join(tempDir, commitPrev))).toBe(false)
    expect(existsSync(join(liveDir, "live.txt"))).toBe(false)
    expect(readFileSync(join(liveDir, "new.txt"), "utf8")).toBe("committed-new")
    expect(db.prepare("SELECT value FROM meta WHERE key = 'pending_attachment_swap'").get()).toBeNull()

    // Case 3: Interrupted rollback (no meta marker, live dir missing, .attachments-prev-* present) -> restores prev.
    rmSync(liveDir, { recursive: true, force: true })
    const prevRecovery = ".attachments-prev-998877665544"
    mkdirSync(join(tempDir, prevRecovery), { recursive: true })
    writeFileSync(join(tempDir, prevRecovery, "recovered.txt"), "recovered-old")

    const r3 = backup.reconcileAttachmentRestoreDirs()
    expect(r3.action).toBe("restored_prev")
    expect(r3.restoredPrev).toBe(true)
    expect(existsSync(join(tempDir, prevRecovery))).toBe(false)
    expect(readFileSync(join(liveDir, "recovered.txt"), "utf8")).toBe("recovered-old")

    // Case 4: Committed 0-attachment restore (hasStage: false) -> replaces old live with empty live dir.
    const emptyPrev = ".attachments-prev-001122334455"
    db.prepare(
      "INSERT INTO meta (key, value) VALUES ('pending_attachment_swap', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ).run(JSON.stringify({ stageDir: null, prevDir: emptyPrev, hasStage: false }))

    const r4 = backup.reconcileAttachmentRestoreDirs()
    expect(r4.action).toBe("completed_swap")
    expect(existsSync(liveDir)).toBe(true)
    expect(readdirSync(liveDir)).toEqual([])
    expect(existsSync(join(tempDir, emptyPrev))).toBe(false)
  })
})
