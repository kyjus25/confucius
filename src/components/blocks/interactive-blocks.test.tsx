import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "bun:test"
import type { Block, BlockSubmission, FormBlock, PollBlock } from "@/lib/types"
import { BlockView } from "./blocks"
import {
  findFormSubmission,
  findPollSubmission,
  isInteractiveReadOnly,
  isMultilineTextField,
  normalizeFormFieldType,
  validateFormDraft,
} from "./interactive-blocks"

const samplePoll: PollBlock = {
  type: "poll",
  id: "release-window",
  question: "When should Sage promote Northwind v2.4?",
  options: [
    { id: "tonight", label: "Tonight at 8 PM", detail: "Low traffic window" },
    { id: "tomorrow", label: "Tomorrow at 9 AM", detail: "Full team online" },
  ],
}

const sampleForm: FormBlock = {
  type: "form",
  id: "deploy-details",
  title: "Release handoff",
  fields: [
    { id: "window", label: "Target date", type: "date", required: true },
    { id: "region", label: "Primary region", type: "select", required: true, options: ["us-east", "eu-central"] },
    { id: "owner", label: "Reviewer", type: "text", maxLength: 80, placeholder: "Atlas or Wren" },
    { id: "notes", label: "Handoff notes", type: "text", maxLength: 400, placeholder: "Extra context" },
  ],
}

describe("interactive block pure helpers", () => {
  test("findPollSubmission and findFormSubmission handle missing and malformed data safely", () => {
    const subs: BlockSubmission[] = [
      {
        block_id: "release-window",
        kind: "poll",
        payload: { optionId: "tonight", optionLabel: "Tonight at 8 PM" },
        updated_at: "2026-12-26T12:00:00Z",
      },
      {
        block_id: "deploy-details",
        kind: "form",
        payload: { answers: { window: "2026-12-28", region: "us-east" } },
        updated_at: "2026-12-26T12:01:00Z",
      },
    ]

    expect(findPollSubmission(subs, "release-window")).toEqual({
      optionId: "tonight",
      optionLabel: "Tonight at 8 PM",
    })
    expect(findPollSubmission(subs, "deploy-details")).toBeNull()
    expect(findPollSubmission(undefined, "release-window")).toBeNull()

    expect(findFormSubmission(subs, "deploy-details")).toEqual({
      window: "2026-12-28",
      region: "us-east",
    })
    expect(findFormSubmission(subs, "release-window")).toBeNull()
    expect(findFormSubmission([{ block_id: "x", kind: "form", payload: null } as unknown as BlockSubmission], "x")).toBeNull()
  })

  test("validateFormDraft validates required, select, real dates, and maxLength", () => {
    const missing = validateFormDraft(sampleForm.fields, { window: "", region: "", owner: "  " })
    expect(missing.errors).toEqual({ window: "Required", region: "Required" })

    const invalid = validateFormDraft(sampleForm.fields, {
      window: "2026-02-29",
      region: "unknown",
      owner: "x".repeat(81),
    })
    expect(invalid.errors.window).toBe("Enter a valid date")
    expect(invalid.errors.region).toBe("Choose a listed option")
    expect(invalid.errors.owner).toBe("Max 80 characters")

    const valid = validateFormDraft(sampleForm.fields, {
      window: "2026-12-28",
      region: "eu-central",
      owner: "  Atlas  ",
      notes: "   ",
    })
    expect(valid.errors).toEqual({})
    expect(valid.answers).toEqual({
      window: "2026-12-28",
      region: "eu-central",
      owner: "Atlas",
    })
  })

  test("helpers normalize unknown field types, multiline threshold, and read-only precedence", () => {
    expect(normalizeFormFieldType("date")).toBe("date")
    expect(normalizeFormFieldType("legacy-slider")).toBe("text")
    expect(isMultilineTextField({ id: "a", label: "A", type: "text", maxLength: 80 })).toBe(false)
    expect(isMultilineTextField({ id: "a", label: "A", type: "text", maxLength: 300 })).toBe(true)
    expect(isMultilineTextField({ id: "a", label: "A", type: "text" }, "line 1\nline 2")).toBe(true)

    expect(isInteractiveReadOnly(undefined)).toBe(false)
    expect(isInteractiveReadOnly({ disabled: true })).toBe(true)
    expect(isInteractiveReadOnly({ disabled: true, frozen: false })).toBe(false)
    expect(isInteractiveReadOnly({ disabled: false, frozen: true })).toBe(true)
  })
})

describe("PollBlockView and FormBlockView rendering", () => {
  test("poll renders selectable options before vote and results bar after vote", () => {
    const unvoted = renderToStaticMarkup(<BlockView block={samplePoll} context={{ cardId: "card-1" }} />)
    expect(unvoted).toContain(samplePoll.question)
    expect(unvoted).toContain('data-poll-option="tonight"')
    expect(unvoted).toContain('data-poll-option="tomorrow"')
    expect(unvoted).not.toContain("Your pick")
    expect(unvoted).not.toContain("\u2014")

    const voted = renderToStaticMarkup(
      <BlockView
        block={samplePoll}
        context={{
          cardId: "card-1",
          blockSubmissions: [
            {
              block_id: "release-window",
              kind: "poll",
              payload: { optionId: "tonight", optionLabel: "Tonight at 8 PM" },
              updated_at: "2026-12-26T12:00:00Z",
            },
          ],
        }}
      />,
    )
    expect(voted).toContain("Your pick")
    expect(voted).toContain("100%")
    expect(voted).toContain("0%")
    expect(voted).toContain("Change vote")
    expect(voted).not.toContain("\u2014")

    const locked = renderToStaticMarkup(
      <BlockView
        block={{ ...samplePoll, allow_change: false }}
        context={{
          cardId: "card-1",
          blockSubmissions: [
            {
              block_id: "release-window",
              kind: "poll",
              payload: { optionId: "tonight" },
              updated_at: "2026-12-26T12:00:00Z",
            },
          ],
        }}
      />,
    )
    expect(locked).toContain("Vote locked")
    expect(locked).not.toContain("Change vote")

    const frozen = renderToStaticMarkup(
      <BlockView
        block={samplePoll}
        context={{
          cardId: "card-1",
          frozen: true,
          blockSubmissions: [
            {
              block_id: "release-window",
              kind: "poll",
              payload: { optionId: "tonight" },
              updated_at: "2026-12-26T12:00:00Z",
            },
          ],
        }}
      />,
    )
    expect(frozen).toContain("Your pick")
    expect(frozen).not.toContain("Change vote")
  })

  test("form renders inputs by type, submitted summary with Edit, and read-only on frozen cards", () => {
    const initial = renderToStaticMarkup(<BlockView block={sampleForm} context={{ cardId: "card-1" }} />)
    expect(initial).toContain("Release handoff")
    expect(initial).toContain('type="date"')
    expect(initial).toContain("<textarea")
    expect(initial).toContain('data-slot="select-trigger"')
    expect(initial).toContain("Submit")
    expect(initial).not.toContain("\u2014")

    const submitted = renderToStaticMarkup(
      <BlockView
        block={sampleForm}
        context={{
          cardId: "card-1",
          blockSubmissions: [
            {
              block_id: "deploy-details",
              kind: "form",
              payload: { answers: { window: "2026-12-28", region: "us-east", owner: "Atlas" } },
              updated_at: "2026-12-26T12:00:00Z",
            },
          ],
        }}
      />,
    )
    expect(submitted).toContain("Submitted")
    expect(submitted).toContain("2026-12-28")
    expect(submitted).toContain("us-east")
    expect(submitted).toContain("Atlas")
    expect(submitted).toContain("Edit")
    expect(submitted).not.toContain("<form")

    const frozen = renderToStaticMarkup(
      <BlockView
        block={sampleForm}
        context={{
          cardId: "card-1",
          frozen: true,
          blockSubmissions: [
            {
              block_id: "deploy-details",
              kind: "form",
              payload: { answers: { window: "2026-12-28", region: "us-east" } },
              updated_at: "2026-12-26T12:00:00Z",
            },
          ],
        }}
      />,
    )
    expect(frozen).toContain("Submitted")
    expect(frozen).not.toContain("Edit")
  })

  test("never crashes on malformed legacy payloads or showcase without card context", () => {
    const legacyPoll = { type: "poll", id: "legacy", question: "Old poll", options: null } as unknown as Block
    const legacyForm = {
      type: "form",
      id: "legacy-form",
      fields: [
        { id: "weird", label: "Legacy field", type: "unknown-widget" },
        { id: "bad-select", label: "Broken select", type: "select", options: null },
      ],
    } as unknown as Block

    expect(renderToStaticMarkup(<BlockView block={legacyPoll} />)).toContain("No options available")
    const legacyFormHtml = renderToStaticMarkup(<BlockView block={legacyForm} />)
    expect(legacyFormHtml).toContain("Legacy field")
    expect(legacyFormHtml).toContain("Broken select")

    // Showcase (no cardId) renders cleanly
    expect(renderToStaticMarkup(<BlockView block={samplePoll} />)).toContain('data-poll-option="tonight"')
    expect(renderToStaticMarkup(<BlockView block={sampleForm} />)).toContain("Submit")
  })
})
