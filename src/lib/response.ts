import type { Answer, ResponseRound } from "./types"

/** Pure helpers shared by the optimistic UI (initial bundle) and the
 * mock API (lazy chunk), so neither drags the other in. */
export function buildResponseRound(
  answers: Answer[],
  round: number,
  at = new Date().toISOString(),
  id = `dec-${Math.random().toString(36).slice(2, 9)}`,
): ResponseRound {
  const summary = answers
    .map((a) => (a.optionId === "custom" && a.value ? a.value : a.value ? `${a.optionLabel}: ${a.value}` : a.optionLabel))
    .join(" · ")
  return {
    id,
    round,
    at,
    answers,
    optionId: answers[0].optionId,
    optionLabel: answers[0].optionLabel,
    note: answers.length === 1 ? answers[0].value : summary,
    delivery: "recorded",
    attempts: 1,
  }
}

export const answerSummary = (answers: Answer[]) =>
  answers.map((a) => (a.optionId === "custom" && a.value ? a.value : a.value ? `${a.optionLabel}: ${a.value}` : a.optionLabel)).join(" · ")
