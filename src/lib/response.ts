import type { Answer, ResponseRound } from "./types"

/** Human-readable form of one answer, custom text included. A Custom
 * answer's raw optionLabel is just "Custom"; the owner's message is the
 * value, so displayLabel carries it. Agents scanning optionLabel alone
 * must never miss what the owner actually said. */
export const answerDisplayLabel = (a: Answer): string =>
  a.optionId === "custom" && a.value ? a.value : a.value ? `${a.optionLabel}: ${a.value}` : a.optionLabel

export const withDisplayLabels = (answers: Answer[]): Answer[] =>
  answers.map((a) => ({ ...a, displayLabel: answerDisplayLabel(a) }))

export const answerSummary = (answers: Answer[]) => answers.map(answerDisplayLabel).join(" \u00b7 ")

/** Pure helpers for the optimistic UI and the server decide path. */
export function buildResponseRound(
  answers: Answer[],
  round: number,
  at = new Date().toISOString(),
  id = `dec-${Math.random().toString(36).slice(2, 9)}`,
): ResponseRound {
  const labeled = withDisplayLabels(answers)
  const summary = answerSummary(labeled)
  return {
    id,
    round,
    at,
    answers: labeled,
    optionId: answers[0].optionId,
    // Summary, not the raw first label: for a Custom answer this is the
    // owner's message itself, never a bare "Custom".
    optionLabel: summary,
    note: answers.length === 1 ? answers[0].value : summary,
    delivery: "recorded",
    attempts: 1,
  }
}
