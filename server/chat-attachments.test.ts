import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resetDbForTest } from "./db"
import { ApiError } from "./errors"
import { getAttachment } from "./store"
import * as service from "./service"

const prevDbPath = process.env.CONFUCIUS_DB_PATH
const prevDataDir = process.env.DATA_DIR
const dataDir = mkdtempSync(join(tmpdir(), "confucius-chat-att-"))

beforeAll(() => {
  resetDbForTest()
  process.env.CONFUCIUS_DB_PATH = ":memory:"
  process.env.DATA_DIR = dataDir
})

afterAll(() => {
  resetDbForTest()
  if (prevDbPath === undefined) delete process.env.CONFUCIUS_DB_PATH
  else process.env.CONFUCIUS_DB_PATH = prevDbPath
  if (prevDataDir === undefined) delete process.env.DATA_DIR
  else process.env.DATA_DIR = prevDataDir
  rmSync(dataDir, { recursive: true, force: true })
})

type P = Parameters<typeof service.pushCard>[0]
const owner = { role: "owner", agentId: "owner" } as P
const sage = { role: "agent", agentId: "sage" } as P
const aria = { role: "agent", agentId: "aria" } as P

const makeCard = (dedupeKey: string) =>
  service.pushCard(owner, {
    schema_version: 1,
    intent: "decide",
    title: "Northwind release hold",
    summary: "All tests green.",
    source_agent: "sage",
    dedupe_key: dedupeKey,
    urgency: "today",
    tags: [],
    links: [],
    relates_to: [],
    relations: [],
    components: [],
    questions: [],
    attachments: [],
    provided: [],
  } as unknown as Parameters<typeof service.pushCard>[1])

const file = (name: string) => ({ name, mime: "text/plain", data: new TextEncoder().encode(name) })

function statusOf(fn: () => unknown): number {
  try {
    fn()
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError)
    return (err as ApiError).status
  }
  throw new Error("Expected ApiError")
}

describe("chat replies with uploaded attachments", () => {
  test("a file uploaded to the card moves onto the reply and stays downloadable", () => {
    const card = makeCard("chat-att:reply")
    const other = service.uploadAttachment(owner, card.id, file("keep.txt"))
    const att = service.uploadAttachment(owner, card.id, file("reply.txt"))

    const saved = service.postChat(owner, card.id, "See attached", [att])

    expect(saved.chat).toHaveLength(1)
    expect(saved.chat[0].body).toBe("See attached")
    expect(saved.chat[0].attachments?.map((a) => a.id)).toEqual([att.id])
    expect(saved.attachments.map((a) => a.id)).toEqual([other.id])
    expect(existsSync(getAttachment(att.id)!.storage_path!)).toBe(true)

    // A later write to the card keeps both files.
    const again = service.postChat(owner, card.id, "Follow-up")
    expect(again.chat[0].attachments).toHaveLength(1)
    expect(getAttachment(att.id)!.storage_path).toBeTruthy()
  })

  test("a standalone upload can be sent in a reply", () => {
    const card = makeCard("chat-att:standalone")
    const att = service.uploadAttachment(owner, null, file("standalone.txt"))
    const saved = service.postChat(owner, card.id, "", [att])
    expect(saved.chat[0].attachments?.map((a) => a.id)).toEqual([att.id])
    expect(getAttachment(att.id)).toMatchObject({ card_id: card.id, storage_path: expect.any(String) })
  })

  test("rejects files that are already used elsewhere with a clear status", () => {
    const a = makeCard("chat-att:a")
    const b = makeCard("chat-att:b")
    const att = service.uploadAttachment(owner, a.id, file("a.txt"))
    expect(statusOf(() => service.postChat(owner, b.id, "x", [att]))).toBe(400)
    service.postChat(owner, a.id, "x", [att])
    expect(statusOf(() => service.postChat(owner, a.id, "x", [att]))).toBe(409)
  })

  test("another agent's suggestion cannot take over the card's files", () => {
    const card = makeCard("chat-att:suggestion")
    const att = service.uploadAttachment(sage, card.id, file("sage.txt"))
    expect(statusOf(() => service.postChat(aria, card.id, "x", [att]))).toBe(403)
    expect(service.postChat(sage, card.id, "x", [att]).chat[0].attachments).toHaveLength(1)
  })
})
