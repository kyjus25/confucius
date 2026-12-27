import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "bun:test"
import { QueryClientProvider } from "@tanstack/react-query"
import { createQueryClient } from "@/lib/queries"
import type { BackupDryRunResult, BackupImportResult } from "@/lib/types"
import {
  BackupSection,
  backupCountEntries,
  buildConfirmCopy,
  formatBackupBytes,
  formatBackupLabel,
} from "./backup-section"

function renderBackup(props: React.ComponentProps<typeof BackupSection>) {
  const qc = createQueryClient()
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <BackupSection {...props} />
    </QueryClientProvider>,
  )
}

function makePlan(overrides: Partial<BackupDryRunResult> = {}): BackupDryRunResult {
  return {
    dry_run: true,
    format: "json",
    mode: "replace",
    schema_version: 10,
    current_schema_version: 10,
    exported_at: "2026-12-26T15:00:00.000Z",
    counts: {
      cards: 4,
      agents: 2,
      calendar_events: 3,
      chat: 7,
      responses: 2,
      card_history: 9,
      attachments: 1,
      block_submissions: 2,
      webhooks: 1,
      webhook_deliveries: 3,
    },
    existing_counts: {
      cards: 1,
      agents: 1,
      calendar_events: 0,
      chat: 0,
      responses: 0,
      card_history: 1,
      attachments: 0,
      block_submissions: 0,
      webhooks: 0,
      webhook_deliveries: 0,
    },
    conflicts: [],
    skipped: [],
    warnings: ["Existing instance data will be replaced after saving a rollback snapshot."],
    confirm_token: "bkp_1800000000000_abcdef",
    confirm_expires_at: "2026-12-26T15:10:00.000Z",
    ...overrides,
  }
}

describe("backup UI helpers", () => {
  test("backupCountEntries safely handles missing or legacy count shapes", () => {
    expect(backupCountEntries(undefined).every((e) => e.count === 0)).toBe(true)
    expect(backupCountEntries({ cards: 5, agents: Number.NaN }).find((e) => e.key === "cards")?.count).toBe(5)
    expect(backupCountEntries({ cards: 5, agents: Number.NaN }).find((e) => e.key === "agents")?.count).toBe(0)
  })

  test("formatBackupLabel and formatBackupBytes fall back cleanly on unknown values", () => {
    expect(formatBackupLabel("json")).toBe("JSON")
    expect(formatBackupLabel("sqlite")).toBe("SQLite")
    expect(formatBackupLabel("legacy-v0")).toBe("Backup")
    expect(formatBackupBytes(512)).toBe("512 B")
    expect(formatBackupBytes(2048)).toBe("2 KB")
    expect(formatBackupBytes(2 * 1024 * 1024)).toBe("2.0 MB")
    expect(formatBackupBytes(null)).toBe("unknown size")
  })

  test("buildConfirmCopy provides two paragraphs covering rollback snapshot and authorization boundary without em dashes", () => {
    for (const format of ["json", "sqlite"] as const) {
      const copy = buildConfirmCopy({ format })
      expect(copy.whatHappens).toContain("rollback snapshot")
      expect(copy.authorizationBoundary).toContain("Owner-only")
      expect(copy.authorizationBoundary).toContain("never executes")
      expect(copy.whatHappens).not.toContain("\u2014")
      expect(copy.authorizationBoundary).not.toContain("\u2014")
    }
  })
})

describe("BackupSection component", () => {
  test("restricts controls to owner accounts", () => {
    const html = renderBackup({ isOwnerOverride: false })
    expect(html).toContain("owner account only")
    expect(html).not.toContain("Export JSON")
    expect(html).not.toContain("Export SQLite")
    expect(html).not.toContain("\u2014")
  })

  test("renders export buttons, SQLite secrets warning, and progressive disclosure default state", () => {
    const html = renderBackup({ isOwnerOverride: true })
    expect(html).toContain("Export JSON")
    expect(html).toContain("Export SQLite")
    expect(html).toContain("contains secrets")
    expect(html).toContain("Restore from backup")
    expect(html).not.toContain("Dry-run plan")
    expect(html).not.toContain("Restore complete")
    expect(html).not.toContain("\u2014")
  })

  test("renders dry-run plan counts, skipped attachments, warnings, and conflicts cleanly", () => {
    const html = renderBackup({
      isOwnerOverride: true,
      initialPlan: makePlan({
        conflicts: ["Calendar event ev-1 references missing card c-missing"],
        skipped: [{ id: "att-1", name: "archive.zip", bytes: 9_000_000, reason: "exceeds per-file limit" }],
      }),
    })
    expect(html).toContain("Dry-run plan")
    expect(html).toContain("schema v10")
    expect(html).toContain("Block submissions")
    expect(html).toContain("Webhooks")
    expect(html).toContain("Conflicts found (1)")
    expect(html).toContain("Skipped attachments (1)")
    expect(html).toContain("archive.zip")
    expect(html).toContain("Restore backup")
    expect(html).not.toContain("\u2014")
  })

  test("renders result summary with rollback snapshot path and no em dashes", () => {
    const result: BackupImportResult = {
      ok: true,
      format: "json",
      mode: "replace",
      schema_version: 10,
      counts: {
        cards: 4,
        agents: 2,
        calendar_events: 3,
        chat: 7,
        responses: 2,
        card_history: 9,
        attachments: 1,
        block_submissions: 2,
        webhooks: 1,
        webhook_deliveries: 3,
      },
      skipped: [],
      warnings: [],
      rollback_snapshot: "backups/pre-import-2026-12-26T15-00-00-000Z-0001.sqlite",
      owner_key_preserved: true,
      restart_required: false,
    }
    const html = renderBackup({ isOwnerOverride: true, initialResult: result })
    expect(html).toContain("Restore complete")
    expect(html).toContain("backups/pre-import-2026-12-26T15-00-00-000Z-0001.sqlite")
    expect(html).toContain("owner API key was preserved")
    expect(html).not.toContain("\u2014")
  })
})
