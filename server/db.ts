// SQLite via Bun's native `bun:sqlite` — no driver dependency.
// Path: $CONFUCIUS_DB_PATH, else $DATA_DIR/confucius.db (Docker sets
// DATA_DIR=/data), else ./data/confucius.db. WAL mode (PRD section 11).

import { Database } from "bun:sqlite"
import { createHash, randomBytes } from "node:crypto"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { publishLive } from "./events"
import { backfillSearchIndex, SEARCH_FTS_SCHEMA } from "./search-index"

export const DB_SCHEMA_VERSION = 13

const g = globalThis as typeof globalThis & {
  __confuciusDb?: Database
  __confuciusMigrated?: boolean
  __confuciusMigratedVersion?: number
}

export function dataDir(): string {
  return process.env.DATA_DIR || "data"
}

export function backupsDir(): string {
  return join(dataDir(), "backups")
}

export function dbPath(): string {
  if (process.env.CONFUCIUS_DB_PATH) return process.env.CONFUCIUS_DB_PATH
  return join(dataDir(), "confucius.db")
}

/**
 * Generated VAPID keys live in a mode-0600 file next to the database (the
 * /data volume in Docker), never in SQLite. CONFUCIUS_VAPID_KEYS_PATH
 * overrides the location; with an in-memory database the file goes in
 * DATA_DIR. Defined here so wipeEverything can remove it without a
 * db.ts <-> push.ts import cycle.
 */
export function vapidKeysPath(): string {
  const override = process.env.CONFUCIUS_VAPID_KEYS_PATH?.trim()
  if (override) return override
  const db = dbPath()
  if (db !== ":memory:") return join(dirname(db) || ".", "vapid-keys.json")
  return join(dataDir(), "vapid-keys.json")
}

export function getDb(): Database {
  if (g.__confuciusDb) return g.__confuciusDb
  const path = dbPath()
  if (path !== ":memory:") mkdirSync(dirname(path) || ".", { recursive: true })
  const db = new Database(path, { create: true })
  db.exec("PRAGMA journal_mode = WAL")
  db.exec("PRAGMA foreign_keys = ON")
  db.exec("PRAGMA busy_timeout = 5000")
  db.exec("PRAGMA synchronous = NORMAL")
  g.__confuciusDb = db
  return db
}

// ---------------------------------------------------------------------------
// Schema (idempotent; applied on first use)
// ---------------------------------------------------------------------------

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner TEXT,
  key_prefix TEXT NOT NULL DEFAULT '',
  pfp_path TEXT,
  wake_url TEXT,
  wake_token TEXT,
  last_seen TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  principal_type TEXT NOT NULL CHECK (principal_type IN ('owner','agent')),
  principal_id TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT,
  deadline TEXT,
  source_agent TEXT NOT NULL,
  intent TEXT NOT NULL,
  title TEXT NOT NULL,
  short_title TEXT,
  summary TEXT NOT NULL,
  recommendation TEXT,
  waiting_on TEXT,
  urgency TEXT NOT NULL DEFAULT 'today',
  tags TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'open',
  snoozed_until TEXT,
  dedupe_key TEXT NOT NULL,
  change_note TEXT,
  links TEXT NOT NULL DEFAULT '[]',
  relates_to TEXT NOT NULL DEFAULT '[]',
  relations TEXT NOT NULL DEFAULT '[]',
  dashboard TEXT,
  components TEXT NOT NULL DEFAULT '[]',
  questions TEXT NOT NULL DEFAULT '[]',
  provenance TEXT NOT NULL DEFAULT '{}',
  history_summary TEXT NOT NULL DEFAULT '[]',
  resolution TEXT,
  UNIQUE (source_agent, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_cards_status ON cards(status);
CREATE INDEX IF NOT EXISTS idx_cards_agent ON cards(source_agent);
CREATE INDEX IF NOT EXISTS idx_cards_intent ON cards(intent);
CREATE INDEX IF NOT EXISTS idx_cards_created ON cards(created_at);
-- Calendar events are their own resource: one row per happening,
-- linked to its card via card_id (required: every event carries
-- provenance through its card). Many events per card.
-- (The SSE live stream keeps GET /api/events; CRUD is
-- /api/calendar-events.)
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  source_agent TEXT,
  title TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_card ON events(card_id, start_at);
CREATE INDEX IF NOT EXISTS idx_events_start ON events(start_at);
CREATE TABLE IF NOT EXISTS card_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  who TEXT NOT NULL,
  kind TEXT NOT NULL,
  note TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_card ON card_history(card_id, id);
CREATE TABLE IF NOT EXISTS card_responses (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  round INTEGER NOT NULL,
  at TEXT NOT NULL,
  option_id TEXT,
  option_label TEXT,
  note TEXT,
  delivery TEXT NOT NULL DEFAULT 'recorded',
  attempts INTEGER NOT NULL DEFAULT 1,
  last_attempt_at TEXT,
  answers TEXT NOT NULL DEFAULT '[]',
  UNIQUE (card_id, round)
);
CREATE INDEX IF NOT EXISTS idx_responses_card ON card_responses(card_id, round);
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  from_principal TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  suggestion TEXT,
  pending INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_chat_card ON chat_messages(card_id, at);
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  card_id TEXT REFERENCES cards(id) ON DELETE CASCADE,
  chat_message_id TEXT REFERENCES chat_messages(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  size TEXT NOT NULL DEFAULT '',
  mime TEXT NOT NULL,
  from_principal TEXT NOT NULL,
  storage_path TEXT,
  bytes INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachments_card ON attachments(card_id);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  pfp_path TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS enrollment_tokens (
  token_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE TABLE IF NOT EXISTS wake_targets (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  secret TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS block_submissions (
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  block_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('poll', 'form')),
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (card_id, block_id)
);
CREATE INDEX IF NOT EXISTS idx_block_submissions_card ON block_submissions(card_id);
-- Owner-managed signed outbound webhooks (distinct from per-agent wake pings).
-- Signing secrets (cfs_...) are stored plaintext in SQLite because HMAC-SHA256
-- signing requires the raw secret on every outbound delivery, mirroring how
-- wake_token / wake_targets.secret are stored. Secrets are never returned by
-- any API endpoint after creation or rotation.
CREATE TABLE IF NOT EXISTS webhooks (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  secret TEXT NOT NULL,
  events TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  card_id TEXT,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_status_code INTEGER,
  last_error TEXT,
  next_retry_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_webhook ON webhook_deliveries(webhook_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_retry ON webhook_deliveries(status, next_retry_at);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  principal_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  response_json TEXT NOT NULL,
  status INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (principal_id, scope, key)
);
CREATE INDEX IF NOT EXISTS idx_idempotency_keys_created ON idempotency_keys(created_at);
`

export interface AgentSeed {
  id: string
  name: string
  description: string
  owner?: string
}

// Mirrors src/lib/agents.ts (static roster). Keys themselves live in api_keys.
export const AGENT_SEEDS: AgentSeed[] = [
  { id: "sage", name: "Sage", description: "Primary agent." },
  { id: "pm-check", name: "Ledger", description: "Work-log time checks.", owner: "sage" },
  { id: "pr-watcher", name: "Scout", description: "GitHub reviews.", owner: "sage" },
  { id: "e2e-watcher", name: "Runner", description: "E2E dashboards.", owner: "sage" },
  { id: "atlas", name: "Atlas", description: "Reviewer." },
  { id: "wren", name: "Wren", description: "Reviewer." },
  { id: "orin", name: "Orin", description: "Reviewer. Suggests only." },
]

export const OWNER_ID = "owner"
export const ownerName = () => {
  if (process.env.CONFUCIUS_OWNER_NAME?.trim()) return process.env.CONFUCIUS_OWNER_NAME.trim()
  try {
    const u = getDb().prepare("SELECT first_name,last_name FROM users WHERE id='owner'").get() as any
    if (u && (u.first_name||u.last_name)) return `${u.first_name} ${u.last_name}`.trim()
    const row = getDb().prepare("SELECT value FROM meta WHERE key = 'owner_name'").get() as { value: string } | null
    if (row?.value) return row.value
  } catch {}
  return "Owner"
}

export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex")
export const keyPrefixOf = (key: string) => key.slice(0, 12)

function generateKey(principalId: string): string {
  const slug = principalId.replace(/[^a-z0-9]+/gi, "").toLowerCase() || "key"
  // ~24 chars of base62 — style only, entropy is randomBytes.
  const body = randomBytes(18).toString("base64").replace(/[^A-Za-z0-9]/g, "").slice(0, 24)
  return `cfx_${slug}_${body}`
}

/** Wake secret: the opposite direction from an API key. Confucius sends
 * it to the agent's wake URL (Bearer + X-Confucius-Secret) so the agent's
 * receiver can verify pings; it never authenticates API calls. The cfw_
 * prefix keeps it visually distinct from cfx_ API keys. Stored plaintext
 * in agents.wake_token because the server must present it on every ping. */
function generateWakeSecret(name: string): string {
  const slug = name.replace(/[^a-z0-9]+/gi, "").toLowerCase() || "agent"
  const body = randomBytes(18).toString("base64").replace(/[^A-Za-z0-9]/g, "").slice(0, 24)
  return `cfw_${slug}_${body}`
}

/** Parse CONFUCIUS_AGENT_KEYS="sage=cfx_a...,atlas=cfx_b..." (creation-time override). */
function envAgentKeys(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const pair of (process.env.CONFUCIUS_AGENT_KEYS ?? "").split(",")) {
    const [id, key] = pair.split("=").map((s) => s.trim())
    if (id && key) out[id] = key
  }
  return out
}

function insertKey(db: Database, principalType: "owner" | "agent", principalId: string, key: string, now: string) {
  db.prepare(
    "INSERT INTO api_keys (principal_type, principal_id, key_prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?)",
  ).run(principalType, principalId, keyPrefixOf(key), hashKey(key), now)
  if (principalType === "agent") {
    db.prepare("UPDATE agents SET key_prefix = ? WHERE id = ?").run(keyPrefixOf(key), principalId)
  }
}

export interface WakeTarget { id: string; label: string; url: string; secret?: string; created_at: string }

export function listWakeTargets(): WakeTarget[] {
  const db = ensureMigrated()
  return (db.prepare("SELECT * FROM wake_targets ORDER BY created_at").all() as any[]).map(r=>({id:r.id,label:r.label,url:r.url,secret:r.secret??undefined,created_at:r.created_at}))
}
export function addWakeTarget(label: string, url: string, secret?: string): WakeTarget {
  const db = ensureMigrated(); const t: WakeTarget={id:crypto.randomUUID(),label,url,secret,created_at:new Date().toISOString()}
  db.prepare("INSERT INTO wake_targets (id,label,url,secret,created_at) VALUES (?,?,?,?,?)").run(t.id,t.label,t.url,t.secret??null,t.created_at); return t
}
export function deleteWakeTarget(id: string): boolean {
  const db=ensureMigrated(); return db.prepare("DELETE FROM wake_targets WHERE id=?").run(id).changes>0
}

function seedAgentRoster(db: Database) {
  const now = new Date().toISOString()
  for (const a of AGENT_SEEDS) {
    db.prepare("INSERT OR IGNORE INTO agents (id, name, description, owner, last_seen, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(a.id,a.name,a.description,a.owner ?? null,now,now)
  }
}
const hasKey=(db:Database,type:string,id:string)=>!!db.prepare("SELECT 1 FROM api_keys WHERE principal_type=? AND principal_id=?").get(type,id)
export function isSetupComplete(): boolean { const db=ensureMigrated(); return hasKey(db,"owner",OWNER_ID) }
export const demoMode = () => process.env.CONFUCIUS_SEED_DEMO === "1"
export function setupStatus() { return { setupComplete: isSetupComplete(), demoSeedAvailable: demoMode() } }


export interface AgentInput { name: string; description?: string; wakeUrl?: string; wakeToken?: string; pfpDataUrl?: string }
export interface SetupResult {
  ownerToken: string
  agentToken: string | null
  agentId: string | null
  agents: { id: string; name: string; token: string }[]
  // Null when agents were added manually during setup: no enrollment
  // token is minted on that path (see completeSetup).
  enrollmentToken: string | null
  enrollmentTokenExpiresAt: string | null
}

export function avatarDir() { return join(dataDir(), "avatars") }
const AVATAR_MIMES: Record<string,string> = { "image/png":"png", "image/jpeg":"jpg", "image/webp":"webp", "image/gif":"gif" }
export function saveAvatarDataUrl(kind: string, id: string, dataUrl: string): string {
  const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim())
  if (!m) throw Object.assign(new Error("Profile picture must be a PNG, JPEG, WebP or GIF image"), {status:400})
  const bytes = Buffer.from(m[2], "base64")
  if (bytes.length > 2*1024*1024) throw Object.assign(new Error("Profile picture must be under 2 MB"), {status:400})
  const dir = avatarDir(); mkdirSync(dir, {recursive:true})
  const path = join(dir, `${kind}-${id}.${AVATAR_MIMES[m[1]]}`)
  writeFileSync(path, bytes); return path
}
export function saveAvatarBytes(kind: string, id: string, mime: string, bytes: Uint8Array): string {
  const ext = AVATAR_MIMES[mime]
  if (!ext) throw Object.assign(new Error("Profile picture must be a PNG, JPEG, WebP or GIF image"), {status:400})
  if (bytes.length > 2*1024*1024) throw Object.assign(new Error("Profile picture must be under 2 MB"), {status:400})
  const dir = avatarDir(); mkdirSync(dir, {recursive:true})
  const path = join(dir, `${kind}-${id}.${ext}`); writeFileSync(path, bytes); return path
}
export function avatarPath(kind: string, id: string): string | null {
  const db=ensureMigrated()
  const row = kind==="owner"
    ? db.prepare("SELECT pfp_path FROM users WHERE id='owner'").get() as any
    : db.prepare("SELECT pfp_path FROM agents WHERE id=?").get(id) as any
  return row?.pfp_path ?? null
}
export function setAvatarPath(kind: string, id: string, path: string) {
  const db=ensureMigrated()
  if (kind==="owner") { db.prepare("UPDATE users SET pfp_path=? WHERE id='owner'").run(path); publishLive({ type: "profile.updated" }) }
  else { db.prepare("UPDATE agents SET pfp_path=? WHERE id=?").run(path,id); publishLive({ type: "agent.updated", agent_id: id }) }
}
export function getOwnerProfile() {
  const db=ensureMigrated(); const u=db.prepare("SELECT * FROM users WHERE id='owner'").get() as any
  const name=ownerName(); const parts=name.split(" ")
  return { id: OWNER_ID, name, firstName: u?.first_name ?? parts[0] ?? "", lastName: u?.last_name ?? parts.slice(1).join(" "), pfpUrl: u?.pfp_path ? "/api/avatars/owner/owner" : undefined, role: "owner" as const }
}
export function updateOwnerProfile(firstName: string, lastName: string) {
  const db=ensureMigrated(); const now=new Date().toISOString()
  db.prepare("INSERT INTO users(id,first_name,last_name,created_at) VALUES('owner',?,?,?) ON CONFLICT(id) DO UPDATE SET first_name=excluded.first_name,last_name=excluded.last_name").run(firstName.trim(),lastName.trim(),now)
  publishLive({ type: "profile.updated" })
  return getOwnerProfile()
}
export function slugifyAgentId(name: string): string {
  const db=ensureMigrated(); let base=name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"agent"; let id=base; let n=2
  while (db.prepare("SELECT 1 FROM agents WHERE id=?").get(id)) id=`${base}-${n++}`
  return id
}
export interface CreatedAgent { id: string; name: string; token: string; wakeSecret?: string }
/** Create an agent and its scoped API key (token, shown once).
 * opts.generateWakeSecret (self-enrollment only): when a wakeUrl is given
 * but no wakeToken, generate the wake secret, store it as wake_token, and
 * return it once as wakeSecret so the agent can configure its receiver.
 * Owner-created agents (Settings, wizard) do not generate one: a secret
 * nobody was shown would sign pings the receiver cannot verify. */
export function createAgent(input: AgentInput, opts?: { generateWakeSecret?: boolean }): CreatedAgent {
  const db=ensureMigrated(); const name=input.name?.trim(); if(!name) throw Object.assign(new Error("Agent name is required"),{status:400})
  if (input.wakeUrl) { try{new URL(input.wakeUrl)}catch{throw Object.assign(new Error("Wake URL must be a valid URL"),{status:400})} }
  const base=name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"agent"
  const suppliedWake=input.wakeToken?.trim()||undefined
  const wakeSecret=opts?.generateWakeSecret && input.wakeUrl?.trim() && !suppliedWake ? generateWakeSecret(name) : undefined
  const existing=db.prepare("SELECT id FROM agents WHERE id=?").get(base) as any
  // hasKey matches any api_keys row (including revoked rows), so a
  // newly enrolled agent with the same name gets a fresh slug instead
  // of hijacking or reactivating a revoked agent.
  if (existing && !hasKey(db,"agent",base)) {
    // Reuse an existing keyless agent row instead of duplicating it.
    updateAgent(base, {...input, wakeToken: suppliedWake ?? wakeSecret})
    const token=generateKey(base); insertKey(db,"agent",base,token,new Date().toISOString())
    publishLive({ type: "agent.created", agent_id: base })
    return wakeSecret ? {id:base,name,token,wakeSecret} : {id:base,name,token}
  }
  const id=slugifyAgentId(name); const now=new Date().toISOString()
  const pfp=input.pfpDataUrl ? saveAvatarDataUrl("agent",id,input.pfpDataUrl) : null
  db.prepare("INSERT INTO agents(id,name,description,owner,key_prefix,pfp_path,wake_url,wake_token,last_seen,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
    .run(id,name,input.description??"",null,"",pfp,input.wakeUrl?.trim()||null,suppliedWake ?? wakeSecret ?? null,now,now)
  const token=generateKey(id); insertKey(db,"agent",id,token,now)
  publishLive({ type: "agent.created", agent_id: id })
  return wakeSecret ? {id,name,token,wakeSecret} : {id,name,token}
}
export function updateAgent(id: string, input: Partial<AgentInput>): AgentRow {
  const db=ensureMigrated(); const row=db.prepare("SELECT * FROM agents WHERE id=?").get(id) as any
  if(!row) throw Object.assign(new Error("Agent not found"),{status:404})
  if (input.wakeUrl) { try{new URL(input.wakeUrl)}catch{throw Object.assign(new Error("Wake URL must be a valid URL"),{status:400})} }
  const pfp=input.pfpDataUrl ? saveAvatarDataUrl("agent",id,input.pfpDataUrl) : row.pfp_path
  db.prepare("UPDATE agents SET name=?,description=?,pfp_path=?,wake_url=?,wake_token=? WHERE id=?").run(
    input.name?.trim()||row.name, input.description??row.description, pfp,
    input.wakeUrl!==undefined?(input.wakeUrl.trim()||null):row.wake_url,
    input.wakeToken!==undefined?(input.wakeToken.trim()||null):row.wake_token, id)
  publishLive({ type: "agent.updated", agent_id: id })
  return listAgents().find(a=>a.id===id)!
}
export function deleteAgent(id: string): void {
  const db=ensureMigrated()
  const n=(db.prepare("SELECT COUNT(*) AS n FROM cards WHERE source_agent=?").get(id) as any).n
  if(n>0) throw Object.assign(new Error("Agent has cards and cannot be removed"),{status:409})
  db.prepare("DELETE FROM api_keys WHERE principal_type='agent' AND principal_id=?").run(id)
  const r=db.prepare("DELETE FROM agents WHERE id=?").run(id)
  if(!r.changes) throw Object.assign(new Error("Agent not found"),{status:404})
  publishLive({ type: "agent.deleted", agent_id: id })
}
export function agentWake(id: string): {url:string;secret?:string}|null {
  const db=ensureMigrated(); const r=db.prepare("SELECT wake_url,wake_token FROM agents WHERE id=?").get(id) as any
  return r?.wake_url ? {url:r.wake_url, secret:r.wake_token??undefined} : null
}

/** Self-enrollment wake URLs must be https: Confucius sends the wake
 * secret to this URL on every ping, so plain http would leak it in
 * transit. http is allowed only for loopback hosts, for local dev.
 * Owner-controlled paths (Settings, wizard manual agents) are not gated
 * here; the owner may deliberately point at a tailnet/LAN receiver. */
export function assertEnrollableWakeUrl(wakeUrl?: string): void {
  const raw = wakeUrl?.trim(); if (!raw) return
  let url: URL
  try { url = new URL(raw) } catch { throw Object.assign(new Error("Wake URL must be a valid URL"), { status: 400 }) }
  if (url.username || url.password) {
    throw Object.assign(new Error("Wake URL must not include embedded credentials"), { status: 400 })
  }
  if (url.protocol === "https:") return
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  const loopback = host === "localhost" || host === "127.0.0.1" || host === "::1"
  if (url.protocol === "http:" && loopback) return
  throw Object.assign(new Error("Wake URL must use https (http is allowed only for localhost); omit wakeUrl to poll instead"), { status: 400 })
}

/** First-run setup (login-page wizard). Creates user + owner token +
 * optional agents (each with a scoped key). A single-use enrollment token
 * is minted only when no agents were added manually, so the first agent
 * can self-enroll right after onboarding without leaving a stray live
 * token on the manual path. No sample data, no demo keys. */
export function completeSetup(input:{firstName:string;lastName?:string;name?:string;pfpDataUrl?:string;agents?:AgentInput[];wakeTargets?:{label?:string;url:string;secret?:string}[]}): SetupResult {
  const db=ensureMigrated()
  if (hasKey(db,"owner",OWNER_ID)) throw Object.assign(new Error("Setup already complete"),{status:409})
  const first=(input.firstName||input.name||"").trim(); const last=(input.lastName||"").trim()
  if(!first) throw Object.assign(new Error("First name is required"),{status:400})
  const now=new Date().toISOString(); const ownerToken=generateKey(OWNER_ID)
  const pfp=input.pfpDataUrl ? saveAvatarDataUrl("owner",OWNER_ID,input.pfpDataUrl) : null
  const tx=db.transaction(()=>{
    db.prepare("INSERT INTO users(id,first_name,last_name,pfp_path,created_at) VALUES('owner',?,?,?,?) ON CONFLICT(id) DO UPDATE SET first_name=excluded.first_name,last_name=excluded.last_name,pfp_path=excluded.pfp_path").run(first,last,pfp,now)
    insertKey(db,"owner",OWNER_ID,ownerToken,now)
    for(const w of input.wakeTargets??[]){ if(w.url?.trim()) db.prepare("INSERT INTO wake_targets(id,label,url,secret,created_at) VALUES(?,?,?,?,?)").run(crypto.randomUUID(),w.label?.trim()||"",w.url.trim(),w.secret?.trim()||null,now) }
  }); tx()
  const wanted=(input.agents??[]).filter(a=>a.name?.trim())
  // No default agent: an empty agents step means zero agents. Agents can
  // be added later in Settings or self-enroll with the enrollment token below.
  const created = wanted.map(a=>createAgent(a))
  const enrollment = created.length === 0 ? createEnrollmentToken() : null
  return {
    ownerToken,
    agentToken: created[0]?.token ?? null,
    agentId: created[0]?.id ?? null,
    agents: created,
    enrollmentToken: enrollment?.token ?? null,
    enrollmentTokenExpiresAt: enrollment?.expiresAt ?? null,
  }
}
/** Owner-only: create/rotate an agent key, returned once. Replaces any
 * active or previously revoked key for this agent. */
export function rotateAgentKey(agentId:string): string {
  const db=ensureMigrated(); if(!db.prepare("SELECT 1 FROM agents WHERE id=?").get(agentId)) throw Object.assign(new Error("Unknown agent"),{status:404})
  const key=generateKey(agentId); const now=new Date().toISOString()
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM api_keys WHERE principal_type='agent' AND principal_id=?").run(agentId)
    insertKey(db,"agent",agentId,key,now)
  })
  tx()
  publishLive({ type: "agent.updated", agent_id: agentId })
  return key
}

export interface RevokeAgentKeyResult {
  agentId: string
  revoked: true
  revokedAt: string
  keyPrefix: string
}

/** Owner-only: immediately revoke an agent's current API key without
 * deleting the agent or its cards. No new key is issued; the agent gets
 * 401 until the owner explicitly rotates/issues a new key. Idempotent
 * if already revoked; 409 if the agent has no key at all. */
export function revokeAgentKey(agentId: string): RevokeAgentKeyResult {
  const db = ensureMigrated()
  const agent = db.prepare("SELECT id, key_prefix FROM agents WHERE id = ?").get(agentId) as { id: string; key_prefix: string } | null
  if (!agent) throw Object.assign(new Error("Unknown agent"), { status: 404 })
  const active = db.prepare(
    "SELECT id, key_prefix FROM api_keys WHERE principal_type = 'agent' AND principal_id = ? AND revoked_at IS NULL",
  ).all(agentId) as { id: number; key_prefix: string }[]
  if (active.length > 0) {
    const now = new Date().toISOString()
    db.prepare(
      "UPDATE api_keys SET revoked_at = ? WHERE principal_type = 'agent' AND principal_id = ? AND revoked_at IS NULL",
    ).run(now, agentId)
    publishLive({ type: "agent.updated", agent_id: agentId })
    return {
      agentId,
      revoked: true,
      revokedAt: now,
      keyPrefix: active[0].key_prefix || agent.key_prefix,
    }
  }
  const latestRevoked = db.prepare(
    "SELECT key_prefix, revoked_at FROM api_keys WHERE principal_type = 'agent' AND principal_id = ? AND revoked_at IS NOT NULL ORDER BY revoked_at DESC LIMIT 1",
  ).get(agentId) as { key_prefix: string; revoked_at: string } | null
  if (latestRevoked) {
    return {
      agentId,
      revoked: true,
      revokedAt: latestRevoked.revoked_at,
      keyPrefix: latestRevoked.key_prefix || agent.key_prefix,
    }
  }
  throw Object.assign(new Error("Agent has no API key to revoke"), { status: 409 })
}
export function rotateOwnerKey(): string {
  const db=ensureMigrated(); const key=generateKey(OWNER_ID); const now=new Date().toISOString()
  db.prepare("DELETE FROM api_keys WHERE principal_type='owner' AND principal_id=?").run(OWNER_ID); insertKey(db,"owner",OWNER_ID,key,now); return key
}

function envBootstrap(db: Database) {
  // Env-provided keys count as setup (headless installs skip the wizard).
  const now=new Date().toISOString(); const ownerEnv=process.env.CONFUCIUS_OWNER_KEY?.trim()
  if(ownerEnv && !hasKey(db,"owner",OWNER_ID)) insertKey(db,"owner",OWNER_ID,ownerEnv,now)
  for(const [id,key] of Object.entries(envAgentKeys())) {
    if(hasKey(db,"agent",id)) continue
    db.prepare("INSERT OR IGNORE INTO agents (id, name, description, created_at) VALUES (?, ?, '', ?)").run(id, id, now)
    insertKey(db,"agent",id,key,now)
  }
  // Demo/dev mode: cfx_demo owner + seeded cards, no wizard.
  const demo = process.env.CONFUCIUS_SEED_DEMO==="1"
  if(demo && !hasKey(db,"owner",OWNER_ID)){
    db.prepare("INSERT OR IGNORE INTO users(id,first_name,last_name,created_at) VALUES('owner','Alex','Rivers',?)").run(now)
    insertKey(db,"owner",OWNER_ID,"cfx_demo",now)
    if(!hasKey(db,"agent","sage")) insertKey(db,"agent","sage","cfx_sage_demo",now)
    const count=db.prepare("SELECT COUNT(*) AS n FROM cards").get() as {n:number}
    if(count.n===0) void import("./seed").then(m=>m.seedDemoCards()).catch(e=>console.error("[confucius] demo seed failed",e))
  }
}

function rebuildNullable(db: Database, table: string, ddl: string, columns: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as {name:string;notnull:number}[]
  const linkCol = table === "events" ? "card_id" : "card_id"
  const needs = cols.find(c=>c.name===linkCol)?.notnull === 1 || (table==="events" && !cols.some(c=>c.name==="source_agent"))
  if (!needs) return
  const hasSource = cols.some(c=>c.name==="source_agent")
  const selectCols = columns.split(", ").map(c=> c==="source_agent" && !hasSource ? "NULL" : c).join(", ")
  db.exec("PRAGMA foreign_keys = OFF")
  try {
    db.exec(`CREATE TABLE ${table}_new ${ddl}`)
    db.exec(`INSERT INTO ${table}_new (${columns}) SELECT ${selectCols} FROM ${table}`)
    db.exec(`DROP TABLE ${table}`)
    db.exec(`ALTER TABLE ${table}_new RENAME TO ${table}`)
  } finally { db.exec("PRAGMA foreign_keys = ON") }
}

/** v4 unified card model: tickets->cards, kind->intent
 * (decision/attention/fyi/dashboard -> decide/act/know/track),
 * urgency now/whenever -> urgent/normal, events.reference_id ->
 * card_id NOT NULL. Standalone events get a note card created for
 * them so every event carries provenance. Runs BEFORE SCHEMA so the
 * fresh CREATE TABLEs don't shadow the old data. Idempotent. */
function migrateUnifiedCards(db: Database) {
  const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as {name:string}[]).map(r=>r.name))
  const cols = (t:string) => (db.prepare(`PRAGMA table_info(${t})`).all() as {name:string}[]).map(c=>c.name)
  db.exec("PRAGMA foreign_keys = OFF")
  db.exec("PRAGMA legacy_alter_table = OFF")
  try {
    if (tables.has("tickets") && !tables.has("cards")) db.exec("ALTER TABLE tickets RENAME TO cards")
    if (tables.has("ticket_history") && !tables.has("card_history")) db.exec("ALTER TABLE ticket_history RENAME TO card_history")
    if (tables.has("ticket_responses") && !tables.has("card_responses")) db.exec("ALTER TABLE ticket_responses RENAME TO card_responses")
    for (const t of ["card_history","card_responses","chat_messages","attachments"]) {
      if (cols(t).includes("ticket_id")) db.exec(`ALTER TABLE ${t} RENAME COLUMN ticket_id TO card_id`)
    }
    if (cols("events").includes("reference_id")) db.exec("ALTER TABLE events RENAME COLUMN reference_id TO card_id")
    if (cols("cards").includes("kind")) db.exec("ALTER TABLE cards RENAME COLUMN kind TO intent")
    // Partial-migration repair: child FKs may still name tickets.
    const rebuilds: Record<string,string> = {
      card_history: "(id INTEGER PRIMARY KEY AUTOINCREMENT, card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE, at TEXT NOT NULL, who TEXT NOT NULL, kind TEXT NOT NULL, note TEXT NOT NULL)",
      card_responses: "(id TEXT PRIMARY KEY, card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE, round INTEGER NOT NULL, at TEXT NOT NULL, option_id TEXT, option_label TEXT, note TEXT, delivery TEXT NOT NULL DEFAULT 'recorded', attempts INTEGER NOT NULL DEFAULT 1, last_attempt_at TEXT, answers TEXT NOT NULL DEFAULT '[]', UNIQUE (card_id, round))",
      chat_messages: "(id TEXT PRIMARY KEY, card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE, at TEXT NOT NULL, from_principal TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', suggestion TEXT, pending INTEGER NOT NULL DEFAULT 0)",
      attachments: "(id TEXT PRIMARY KEY, card_id TEXT REFERENCES cards(id) ON DELETE CASCADE, chat_message_id TEXT REFERENCES chat_messages(id) ON DELETE CASCADE, name TEXT NOT NULL, size TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL, from_principal TEXT NOT NULL, storage_path TEXT, bytes INTEGER, created_at TEXT NOT NULL)",
    }
    for (const [t, ddl] of Object.entries(rebuilds)) {
      const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(t) as {sql:string}|null
      if (!row?.sql?.includes("tickets")) continue
      const columns = cols(t).join(", ")
      db.exec(`CREATE TABLE ${t}_new ${ddl}`)
      db.exec(`INSERT INTO ${t}_new (${columns}) SELECT ${columns} FROM ${t}`)
      db.exec(`DROP TABLE ${t}`); db.exec(`ALTER TABLE ${t}_new RENAME TO ${t}`)
    }
    if (cols("cards").includes("dedupe_key")) {
      // Duplicate or empty dedupe keys (partial migrations, hand edits)
      // would trip UNIQUE(source_agent,dedupe_key) on later inserts.
      const dupes = db.prepare("SELECT id, dedupe_key FROM cards WHERE dedupe_key IS NULL OR dedupe_key = '' OR (source_agent, dedupe_key) IN (SELECT source_agent, dedupe_key FROM cards GROUP BY source_agent, dedupe_key HAVING COUNT(*) > 1) ORDER BY created_at").all() as {id:string;dedupe_key:string|null}[]
      const seen = new Set<string>()
      for (const r of dupes) {
        const key = r.dedupe_key || ""
        if (key && !seen.has(key)) { seen.add(key); continue }
        db.prepare("UPDATE cards SET dedupe_key = ? WHERE id = ?").run(`${key || "card"}:${r.id}`, r.id)
      }
    }
    if (cols("cards").includes("intent")) {
      db.exec("UPDATE cards SET intent = CASE intent WHEN 'decision' THEN 'decide' WHEN 'attention' THEN 'act' WHEN 'fyi' THEN 'know' WHEN 'dashboard' THEN 'track' ELSE intent END")
      db.exec("UPDATE cards SET urgency = CASE urgency WHEN 'now' THEN 'urgent' WHEN 'whenever' THEN 'normal' ELSE urgency END")
    }
  } finally { db.exec("PRAGMA foreign_keys = ON") }
}

/** Every event requires a card: standalone rows (v3) get a note
 * card with provenance, then events rebuilds with card_id NOT NULL.
 * v5: provenance cards created by the v4 backfill were track, which
 * flooded the dashboard; they are note (calendar/search/history
 * only). Real track cards (today/weight/concerts) are untouched:
 * only the exact migration summary matches. */
function backfillStandaloneEventCards(db: Database) {
  // Old FK definitions may still name the pre-rename tickets table
  // until the events rebuild below; keep FKs off for the whole pass.
  db.exec("PRAGMA foreign_keys = OFF")
  try { backfillStandaloneEventCardsInner(db) } finally { db.exec("PRAGMA foreign_keys = ON") }
}
function backfillStandaloneEventCardsInner(db: Database) {
  const cols = db.prepare("PRAGMA table_info(events)").all() as {name:string;notnull:number}[]
  const orphan = db.prepare("SELECT * FROM events WHERE card_id IS NULL").all() as any[]
  const now = new Date().toISOString()
  for (const e of orphan) {
    const agent = e.source_agent || "sage"
    const existing = db.prepare("SELECT id FROM cards WHERE source_agent = ? AND dedupe_key = ?").get(agent, `calendar-event:${e.id}`) as {id:string}|null
    if (existing) { db.prepare("UPDATE events SET card_id=? WHERE id=?").run(existing.id, e.id); continue }
    const cardId = crypto.randomUUID()
    db.prepare(`INSERT INTO cards (id,schema_version,created_at,updated_at,source_agent,intent,title,summary,urgency,tags,status,dedupe_key,links,relates_to,components,questions,provenance,history_summary)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(cardId,1,e.created_at||now,now,agent,"note",e.title,
      `Calendar event migrated to the unified card model.`, "normal","[]","open",`calendar-event:${e.id}`,"[]","[]","[]","[]",
      JSON.stringify({basis:"Migrated standalone calendar event; provenance card created by schema v4",infoAge:e.created_at||now,confidence:"high"}),"[]")
    db.prepare("UPDATE events SET card_id=? WHERE id=?").run(cardId,e.id)
  }
  if (cols.find(c=>c.name==="card_id")?.notnull !== 1) {
    db.exec("PRAGMA foreign_keys = OFF")
    try {
      db.exec("CREATE TABLE events_new (id TEXT PRIMARY KEY, card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE, source_agent TEXT, title TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)")
      db.exec("INSERT INTO events_new (id,card_id,source_agent,title,start_at,end_at,created_at,updated_at) SELECT id,card_id,source_agent,title,start_at,end_at,created_at,updated_at FROM events")
      db.exec("DROP TABLE events"); db.exec("ALTER TABLE events_new RENAME TO events")
    } finally { db.exec("PRAGMA foreign_keys = ON") }
  }
}

export function ensureMigrated(): Database {
  const db = getDb()
  // Version-aware: under dev HMR the global flag survives from the old
  // module, so a schema bump must re-run the (idempotent) migration
  // instead of serving new code against the old schema.
  if (g.__confuciusMigrated && g.__confuciusMigratedVersion === DB_SCHEMA_VERSION) return db
  migrateUnifiedCards(db)
  db.exec(SCHEMA)
  db.exec(SEARCH_FTS_SCHEMA)
  // Attachments may be standalone (card_id optional, unlike events).
  backfillStandaloneEventCards(db)
  db.exec("UPDATE cards SET intent = 'note' WHERE intent = 'track' AND summary = 'Calendar event migrated to the unified card model.'")
  rebuildNullable(db, "attachments", `(id TEXT PRIMARY KEY, card_id TEXT REFERENCES cards(id) ON DELETE CASCADE, chat_message_id TEXT REFERENCES chat_messages(id) ON DELETE CASCADE, name TEXT NOT NULL, size TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL, from_principal TEXT NOT NULL, storage_path TEXT, bytes INTEGER, created_at TEXT NOT NULL)`, "id, card_id, chat_message_id, name, size, mime, from_principal, storage_path, bytes, created_at")
  db.exec("CREATE INDEX IF NOT EXISTS idx_events_card ON events(card_id, start_at)")
  db.exec("CREATE INDEX IF NOT EXISTS idx_events_start ON events(start_at)")
  db.exec("CREATE INDEX IF NOT EXISTS idx_attachments_card ON attachments(card_id)")
  for (const [col, type] of [["pfp_path","TEXT"],["wake_url","TEXT"],["wake_token","TEXT"]] as const) {
    const cols = db.prepare("PRAGMA table_info(agents)").all() as {name:string}[]
    if (!cols.some(c=>c.name===col)) db.exec(`ALTER TABLE agents ADD COLUMN ${col} ${type}`)
  }
  {
    const keyCols = db.prepare("PRAGMA table_info(api_keys)").all() as {name:string}[]
    if (!keyCols.some(c=>c.name==="revoked_at")) db.exec("ALTER TABLE api_keys ADD COLUMN revoked_at TEXT")
  }
  {
    const cols = db.prepare("PRAGMA table_info(cards)").all() as {name:string}[]
    if (!cols.some(c=>c.name==="deadline")) db.exec("ALTER TABLE cards ADD COLUMN deadline TEXT")
    if (!cols.some(c=>c.name==="relations")) db.exec("ALTER TABLE cards ADD COLUMN relations TEXT NOT NULL DEFAULT '[]'")
    if (!cols.some(c=>c.name==="dashboard")) db.exec("ALTER TABLE cards ADD COLUMN dashboard TEXT")
    // One-time backfill: the single event_at/event_end pair on cards
    // becomes a linked events row (deterministic id, INSERT OR IGNORE).
    // The meta flag keeps a later delete of that row from resurrecting
    // on restart. Existing DBs keep the now-deprecated event_at/
    // event_end columns unread (dropping them would be destructive
    // and a rollback to the previous build would lose the dates);
    // fresh DBs never get them.
    const backfilled = db.prepare("SELECT value FROM meta WHERE key = 'events_backfill_v1'").get()
    if (!backfilled) {
      if (cols.some(c=>c.name==="event_at")) {
        db.exec(
          `INSERT OR IGNORE INTO events (id, card_id, title, start_at, end_at, created_at, updated_at)
           SELECT 'evt-legacy-' || id, id, title, event_at, ${cols.some(c=>c.name==="event_end") ? "event_end" : "NULL"}, created_at, updated_at
             FROM cards WHERE event_at IS NOT NULL AND event_at != ''`,
        )
      }
      db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('events_backfill_v1', '1')").run()
    }
    const ftsBackfilled = db.prepare("SELECT value FROM meta WHERE key = 'fts_backfill_v1'").get()
    if (!ftsBackfilled) {
      backfillSearchIndex(db)
      db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('fts_backfill_v1', '1')").run()
    }
  }
  db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(DB_SCHEMA_VERSION))
  // The sample roster exists only on demo installs; real installs
  // start with exactly the agents created in setup/Settings.
  if (demoMode()) seedAgentRoster(db)
  g.__confuciusMigrated = true
  g.__confuciusMigratedVersion = DB_SCHEMA_VERSION
  envBootstrap(db)
  return db
}

// ---------------------------------------------------------------------------
// API keys / agents
// ---------------------------------------------------------------------------

export interface Me {
  id: string
  name: string
  role: "owner" | "agent"
}

export interface Principal extends Me {
  /** Agent id when role === "agent"; "owner" for the human. */
  agentId: string
}

interface KeyRow {
  principal_type: "owner" | "agent"
  principal_id: string
  name: string | null
}

/** Validate a plaintext key against api_keys. Returns the principal or null. */
export function meForKey(key: string | undefined | null): Principal | null {
  const trimmed = key?.trim()
  if (!trimmed) return null
  const db = ensureMigrated()
  const row = db
    .prepare(
      `SELECT k.principal_type, k.principal_id, a.name
         FROM api_keys k LEFT JOIN agents a ON a.id = k.principal_id
        WHERE k.key_hash = ? AND k.revoked_at IS NULL`,
    )
    .get(hashKey(trimmed)) as KeyRow | null
  if (!row) return null
  const now = new Date().toISOString()
  db.prepare("UPDATE api_keys SET last_used_at = ? WHERE key_hash = ?").run(now, hashKey(trimmed))
  if (row.principal_type === "owner") {
    return { id: OWNER_ID, name: ownerName(), role: "owner", agentId: OWNER_ID }
  }
  db.prepare("UPDATE agents SET last_seen = ? WHERE id = ?").run(now, row.principal_id)
  return { id: row.principal_id, name: row.name ?? row.principal_id, role: "agent", agentId: row.principal_id }
}

export interface AgentRow {
  id: string
  name: string
  description: string
  owner: string | null
  keyPrefix: string
  lastSeen: string
  online: boolean
  pfpUrl?: string
  wakeUrl?: string
  hasWakeToken?: boolean
}

export const ONLINE_WINDOW_MS = 5 * 60_000

export interface AgentKeyState {
  hasKey: boolean
  keyRevoked: boolean
  keyRevokedAt: string | null
  keyPrefix: string
}

export interface AgentCardAggregateRow {
  source_agent: string
  status: string
  intent: string
  count: number
  last_activity: string | null
}

export interface AgentDirectoryDbRow {
  id: string
  name: string
  description: string
  owner: string | null
  key_prefix: string
  pfp_path: string | null
  wake_url: string | null
  wake_token: string | null
  last_seen: string | null
  created_at: string
}

export function listAgentDirectoryRaw(): {
  agents: AgentDirectoryDbRow[]
  keyStates: Map<string, AgentKeyState>
  cardAggregates: AgentCardAggregateRow[]
} {
  const db = ensureMigrated()
  const agents = db.prepare(
    "SELECT id, name, description, owner, key_prefix, pfp_path, wake_url, wake_token, last_seen, created_at FROM agents ORDER BY name",
  ).all() as AgentDirectoryDbRow[]

  const keyRows = db.prepare(
    `SELECT principal_id, key_prefix, revoked_at
       FROM api_keys
      WHERE principal_type = 'agent'
      ORDER BY id DESC`,
  ).all() as { principal_id: string; key_prefix: string; revoked_at: string | null }[]

  const keyStates = new Map<string, AgentKeyState>()
  for (const r of keyRows) {
    const existing = keyStates.get(r.principal_id)
    if (!existing) {
      keyStates.set(r.principal_id, {
        hasKey: r.revoked_at === null,
        keyRevoked: r.revoked_at !== null,
        keyRevokedAt: r.revoked_at,
        keyPrefix: r.key_prefix,
      })
    } else if (r.revoked_at === null && !existing.hasKey) {
      existing.hasKey = true
      existing.keyRevoked = false
      existing.keyRevokedAt = null
      if (r.key_prefix) existing.keyPrefix = r.key_prefix
    }
  }

  const cardAggregates = db.prepare(
    `SELECT source_agent, status, intent, COUNT(*) AS count, MAX(updated_at) AS last_activity
       FROM cards
      GROUP BY source_agent, status, intent`,
  ).all() as AgentCardAggregateRow[]

  return { agents, keyStates, cardAggregates }
}

export function listAgents(): AgentRow[] {
  const db = ensureMigrated()
  const rows = db.prepare("SELECT id, name, description, owner, key_prefix, pfp_path, wake_url, wake_token, last_seen, created_at FROM agents ORDER BY name").all() as {
    id: string
    name: string
    description: string
    owner: string | null
    key_prefix: string
    pfp_path: string | null
    wake_url: string | null
    wake_token: string | null
    last_seen: string | null
    created_at: string
  }[]
  const now = Date.now()
  return rows.map((r) => {
    const lastSeen = r.last_seen ?? r.created_at
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      owner: r.owner,
      keyPrefix: r.key_prefix,
      lastSeen,
      online: now - new Date(lastSeen).getTime() < ONLINE_WINDOW_MS,
      pfpUrl: r.pfp_path ? `/api/avatars/agent/${r.id}` : undefined,
      wakeUrl: r.wake_url ?? undefined,
      hasWakeToken: !!r.wake_token,
    }
  })
}

/** Single-use enrollment token (24h): owner generates in Settings and
 * hands it to an agent, which redeems it at POST /api/agents/enroll.
 * It is neither an API key nor a wake secret; it only authorizes that
 * one enrollment, after which the agent holds its own cfx_ API key.
 * Stored hashed, like API keys. */
export function createEnrollmentToken(): { token: string; expiresAt: string } {
  const db = ensureMigrated()
  const token = generateKey("enroll")
  const now = new Date(); const expires = new Date(now.getTime() + 24 * 60 * 60_000)
  db.prepare("INSERT INTO enrollment_tokens (token_hash, created_at, expires_at) VALUES (?, ?, ?)")
    .run(hashKey(token), now.toISOString(), expires.toISOString())
  return { token, expiresAt: expires.toISOString() }
}

/** Redeem an enrollment token exactly once. False if unknown/expired/used. */
export function redeemEnrollmentToken(token: string | undefined | null): boolean {
  if (!token?.trim()) return false
  const db = ensureMigrated(); const now = new Date().toISOString()
  const r = db.prepare(
    "UPDATE enrollment_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?",
  ).run(now, hashKey(token.trim()), now)
  return r.changes > 0
}

/**
 * Owner-only total wipe (Settings danger zone): every row in every table
 * plus avatar/attachment files, back to fresh-install state so the
 * onboarding wizard runs again. Schema and schema_version meta remain.
 * Note: env-provided keys (CONFUCIUS_OWNER_KEY etc.) re-bootstrap on the
 * next process start; they are not re-applied here.
 */
export function wipeEverything(): void {
  const db = ensureMigrated()
  const files = [
    ...(db.prepare("SELECT storage_path AS p FROM attachments WHERE storage_path IS NOT NULL").all() as { p: string }[]),
    ...(db.prepare("SELECT pfp_path AS p FROM users WHERE pfp_path IS NOT NULL").all() as { p: string }[]),
    ...(db.prepare("SELECT pfp_path AS p FROM agents WHERE pfp_path IS NOT NULL").all() as { p: string }[]),
  ].map((r) => r.p)
  const tx = db.transaction(() => {
    for (const table of [
      "cards_fts", "block_submissions", "events", "attachments", "chat_messages", "card_responses", "card_history",
      "cards", "idempotency_keys", "api_keys", "enrollment_tokens", "webhook_deliveries", "webhooks",
      "wake_targets", "push_subscriptions", "agents", "users", "meta",
    ]) db.exec(`DELETE FROM ${table}`)
    db.exec("DELETE FROM sqlite_sequence")
    db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?)").run(String(DB_SCHEMA_VERSION))
  })
  tx()
  for (const f of files) rmSync(f, { force: true })
  rmSync(avatarDir(), { recursive: true, force: true })
  rmSync(join(dataDir(), "attachments"), { recursive: true, force: true })
  // Fresh install means fresh push identity too: subscriptions are gone
  // above, so the generated VAPID keys must not carry over to the next owner.
  rmSync(vapidKeysPath(), { force: true })
  publishLive({ type: "instance.wiped" })
}

/** Is `id` a registered agent? (source_agent validation.) */
export function isKnownAgent(id: string): boolean {
  try { return !!ensureMigrated().prepare("SELECT 1 FROM agents WHERE id=?").get(id) } catch { return AGENT_SEEDS.some((a) => a.id === id) }
}

/** Close the cached SQLite handle and clear migration state (checkpointing WAL first). */
export function closeDb(): void {
  if (g.__confuciusDb) {
    try {
      if (dbPath() !== ":memory:") g.__confuciusDb.exec("PRAGMA wal_checkpoint(TRUNCATE)")
    } catch {}
    try { g.__confuciusDb.close() } catch {}
  }
  g.__confuciusDb = undefined
  g.__confuciusMigrated = false
  g.__confuciusMigratedVersion = undefined
}

/** Safely close and reopen the SQLite handle, running any pending migrations. */
export function reopenDb(): Database {
  closeDb()
  return ensureMigrated()
}

/** Close and reset the cached SQLite handle (for isolated unit tests). */
export function resetDbForTest(): void {
  try { g.__confuciusDb?.close() } catch {}
  g.__confuciusDb = undefined
  g.__confuciusMigrated = false
  g.__confuciusMigratedVersion = undefined
}
