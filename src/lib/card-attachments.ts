import type { Attachment, Card } from "./types"

export interface CardFile {
  attachment: Attachment
  source: "card" | "thread"
}

/** Every file on a card: ones attached to the card itself, then ones sent in its thread. */
export function cardFiles(card: Pick<Card, "attachments" | "chat">): CardFile[] {
  return [
    ...card.attachments.map((attachment) => ({ attachment, source: "card" as const })),
    ...card.chat.flatMap((m) => (m.attachments ?? []).map((attachment) => ({ attachment, source: "thread" as const }))),
  ]
}

/** Attachments that `file` blocks may reference by id, wherever the file lives on the card. */
export function cardFileAttachments(card: Pick<Card, "attachments" | "chat">): Attachment[] {
  return cardFiles(card).map((f) => f.attachment)
}
