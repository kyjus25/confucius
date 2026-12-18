import {
  BotIcon,
  CircleDotIcon,
  FileTextIcon,
  GitPullRequestIcon,
  LinkIcon as LinkGlyph,
  MailIcon,
  MessageSquareIcon,
  SquareKanbanIcon,
  TicketIcon,
} from "lucide-react"
import type { Link } from "@/lib/types"

export function LinkIcon({ kind, className }: { kind?: Link["kind"]; className?: string }) {
  const Icon =
    kind === "pr"
      ? GitPullRequestIcon
      : kind === "issue"
        ? CircleDotIcon
        : kind === "email"
          ? MailIcon
          : kind === "board"
            ? SquareKanbanIcon
            : kind === "ticket"
              ? TicketIcon
              : kind === "slack"
                ? MessageSquareIcon
                : kind === "doc"
                  ? FileTextIcon
                  : kind === "confucius"
                    ? BotIcon
                    : LinkGlyph
  return <Icon className={className} />
}
