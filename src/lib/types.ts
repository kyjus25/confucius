// Confucius card schema: mirrors docs/PRD.md sections 5 and 6.
// This is the contract the API returns and the UI is built against.

export const SCHEMA_VERSION = 1

export const SUMMARY_MAX_CHARS = 280
export const ACCORDION_MAX_ITEMS = 12
export const ACCORDION_TITLE_MAX_CHARS = 80
export const ACCORDION_BODY_MAX_CHARS = 8000

export const DIVIDER_LABEL_MAX_CHARS = 80
export const BADGE_ROW_MAX_ITEMS = 12
export const BADGE_LABEL_MAX_CHARS = 40
export const BEFORE_AFTER_LABEL_MAX_CHARS = 60
export const BEFORE_AFTER_BODY_MAX_CHARS = 4000
export const BEFORE_AFTER_CAPTION_MAX_CHARS = 200
export const METRIC_LABEL_MAX_CHARS = 80
export const METRIC_VALUE_MAX_CHARS = 60
export const METRIC_DELTA_MAX_CHARS = 60
export const METRIC_NOTE_MAX_CHARS = 240
export const STEPS_MAX_ITEMS = 16
export const STEPS_TITLE_MAX_CHARS = 100
export const STEPS_DETAIL_MAX_CHARS = 400
export const KEY_POINTS_MAX_ITEMS = 12
export const KEY_POINTS_TITLE_MAX_CHARS = 80
export const KEY_POINTS_ITEM_MAX_CHARS = 280
export const CALENDAR_MAX_DAYS = 62
export const CALENDAR_TITLE_MAX_CHARS = 80
export const CALENDAR_UNIT_MAX_CHARS = 24
export const CALENDAR_LABEL_MAX_CHARS = 40
export const CALENDAR_DETAIL_MAX_CHARS = 1000
export const MAP_LABEL_MAX_CHARS = 80
export const MAP_ADDRESS_MAX_CHARS = 200
export const MAP_QUERY_MAX_CHARS = 200
export const MAP_HREF_MAX_CHARS = 2048
export const COUNTDOWN_LABEL_MAX_CHARS = 80
export const COUNTDOWN_NOTE_MAX_CHARS = 240
export const QUOTE_BODY_MAX_CHARS = 1000
export const QUOTE_AUTHOR_MAX_CHARS = 80
export const QUOTE_SOURCE_LABEL_MAX_CHARS = 80
export const QUOTE_SOURCE_HREF_MAX_CHARS = 2048
export const DIFF_MAX_LINES = 200
export const DIFF_LINE_TEXT_MAX_CHARS = 300
export const DIFF_TITLE_MAX_CHARS = 80
export const DIFF_LANGUAGE_MAX_CHARS = 20
export const GALLERY_MAX_IMAGES = 12
export const GALLERY_TITLE_MAX_CHARS = 80
export const GALLERY_ALT_MAX_CHARS = 200
export const GALLERY_CAPTION_MAX_CHARS = 200
export const FILE_ATTACHMENT_ID_MAX_CHARS = 128

export const ATTACHMENT_MAX_UPLOAD_BYTES = 25 * 1024 * 1024 // 25 MB
export const ATTACHMENT_PREVIEW_MAX_BYTES = 10 * 1024 * 1024 // 10 MB
export const ATTACHMENT_TEXT_PREVIEW_MAX_BYTES = 64 * 1024 // 64 KB
export const ATTACHMENT_TEXT_PREVIEW_MAX_LINES = 20

export const PREVIEW_SAFE_MIMES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/csv",
] as const

export type PreviewSafeMime = (typeof PREVIEW_SAFE_MIMES)[number]
export type AttachmentMime = PreviewSafeMime | (string & {})

export const BLOCK_ID_MAX_CHARS = 64
export const BLOCK_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/
export const POLL_MIN_OPTIONS = 2
export const POLL_MAX_OPTIONS = 8
export const POLL_QUESTION_MAX_CHARS = 200
export const POLL_OPTION_LABEL_MAX_CHARS = 80
export const POLL_OPTION_DETAIL_MAX_CHARS = 200
export const FORM_TITLE_MAX_CHARS = 120
export const FORM_MIN_FIELDS = 1
export const FORM_MAX_FIELDS = 12
export const FORM_FIELD_LABEL_MAX_CHARS = 80
export const FORM_SELECT_MIN_OPTIONS = 2
export const FORM_SELECT_MAX_OPTIONS = 12
export const FORM_SELECT_OPTION_MAX_CHARS = 80
export const FORM_PLACEHOLDER_MAX_CHARS = 120
export const FORM_TEXT_ANSWER_MAX_CHARS = 2000

export const WEBHOOK_LABEL_MAX_CHARS = 80
export const WEBHOOK_URL_MAX_CHARS = 2048
export const WEBHOOK_MAX_EVENTS = 20
export const WEBHOOK_EVENT_MAX_CHARS = 64

/** Known outbound webhook events emitted on this build. Subscriptions store
 * arbitrary event strings so future event types can be added seamlessly. */
export const WEBHOOK_EVENTS = [
  "confucius.decide",
  "confucius.dismissed",
  "confucius.chat",
] as const

export type KnownWebhookEvent = (typeof WEBHOOK_EVENTS)[number]
export type WebhookDeliveryStatus = "pending" | "delivered" | "failed"

export interface WebhookEventPayload {
  id: string
  type: string
  created_at: string
  card_id: string | null
  source_agent: string | null
  intent: CardIntent | null
  urgency: Urgency | null
  status: CardStatus | null
  title: string | null
}

export interface Webhook {
  id: string
  label: string
  url: string
  events: string[]
  enabled: boolean
  created_at: string
}

export interface WebhookWithSecret extends Webhook {
  secret: string
}

export interface WebhookDelivery {
  id: string
  webhook_id: string
  event_type: string
  card_id: string | null
  payload: WebhookEventPayload
  status: WebhookDeliveryStatus
  attempts: number
  last_status_code: number | null
  last_error: string | null
  next_retry_at: string | null
  created_at: string
  updated_at: string
}

export const SEARCH_DEFAULT_LIMIT = 30
export const SEARCH_MAX_LIMIT = 100
export const SEARCH_SNIPPET_MAX_CHARS = 160
export const SEARCH_QUERY_MAX_CHARS = 500

export const BACKUP_FORMAT = "confucius-backup" as const
export const BACKUP_VERSION = 1 as const
export const BACKUP_MAX_IMPORT_BYTES = 50 * 1024 * 1024
export const BACKUP_MAX_ATTACHMENT_FILE_BYTES = 5 * 1024 * 1024
export const BACKUP_MAX_ATTACHMENT_TOTAL_BYTES = 25 * 1024 * 1024
export const BACKUP_CONFIRM_TTL_MS = 10 * 60 * 1000
export const BACKUP_ROLLBACK_KEEP = 3
export const BACKUP_JSON_EXCLUDED_SECRETS = [
  "api_keys",
  "agents.wake_token",
  "webhooks.secret",
  "enrollment_tokens",
  "wake_targets",
  "push_subscriptions",
  "vapid_keys",
] as const

export const IDEMPOTENCY_KEY_MIN_LENGTH = 8
export const IDEMPOTENCY_KEY_MAX_LENGTH = 128
export const IDEMPOTENCY_WINDOW_HOURS = 24

export const RELATIONS_MAX_ITEMS = 20
export const RELATION_CARD_ID_MAX_CHARS = 128
export const RELATION_CHAIN_MAX_DEPTH = 10

export const DASHBOARD_SPANS = ["full", "two-thirds", "half", "third"] as const
export type DashboardSpan = (typeof DASHBOARD_SPANS)[number]

export const DASHBOARD_WIDGET_KINDS = ["chart", "stat", "timeline", "agenda", "standard"] as const
export type DashboardWidgetKind = (typeof DASHBOARD_WIDGET_KINDS)[number]

export const DASHBOARD_ORDER_MIN = -1000
export const DASHBOARD_ORDER_MAX = 1000
export const DASHBOARD_SECTION_MAX_CHARS = 24

/** Optional agent-declared presentation for intent "track" cards on the Home Dashboard.
 * Omitted fields are inferred from the card's components. No section = unsectioned. */
export interface DashboardLayout {
  section?: string
  span?: DashboardSpan
  widget?: DashboardWidgetKind
  order?: number
}

export type AgentId = "sage" | "atlas" | "wren" | "pm-check" | "pr-watcher" | "e2e-watcher" | "orin" | (string & {})

/** Intent drives placement: decide/act land in the inbox (needs
 * review), know is FYI (auto-dismisses on open), track is a dashboard
 * life card, note is a keep-this provenance card (calendar/search/
 * history only, never dashboard or inbox). Questions only make sense
 * on decide cards. Urgency
 * (urgent/today/normal, agent-set) drives color, not placement. */
export type CardIntent = "decide" | "act" | "know" | "track" | "note"
export const CARD_INTENTS: readonly CardIntent[] = ["decide", "act", "know", "track", "note"] as const
export const INBOX_INTENTS: CardIntent[] = ["decide", "act", "know"]
export const DASHBOARD_INTENTS: CardIntent[] = ["track"]
export const isInboxCard = (c: { intent: CardIntent }) => INBOX_INTENTS.includes(c.intent)
export type Urgency = "urgent" | "today" | "normal"
export type CardStatus =
  | "open"
  | "responded" // Owner answered; agent may ask more, agent marks Done
  | "done" // Agent marked Done: it has everything it needs
  | "dismissed"
  | "snoozed"
  | "resolved" // Agent closed it without the owner
  | "withdrawn"
  | "acknowledged" // FYI opened
export const CARD_STATUSES: readonly CardStatus[] = [
  "open",
  "responded",
  "done",
  "dismissed",
  "snoozed",
  "resolved",
  "withdrawn",
  "acknowledged",
] as const

export type SearchAge = "today" | "week" | "month" | "stale" | "any"
export const SEARCH_AGE_VALUES: readonly SearchAge[] = ["today", "week", "month", "stale", "any"] as const
export type SearchMatchField = "title" | "summary" | "tags" | "components" | "chat" | "history"

export interface SearchHit {
  card: Card
  matched_in: SearchMatchField[]
  snippet: string
}

export interface SearchResponse {
  results: SearchHit[]
  total: number
  limit: number
}

export type DeliveryStatus = "recorded" | "pinging" | "delivered" | "acked" | "retrying" | "failed"

export type Tone = "ok" | "warn" | "bad" | "neutral"
export type BadgeTone = Tone | "info"
export type CalendarTone = BadgeTone
export type StepStatus = "done" | "current" | "todo"
export type DiffLineKind = "add" | "remove" | "context"

export interface DiffLine {
  kind: DiffLineKind
  text: string
}

export interface GalleryImage {
  src: string
  alt: string
  caption?: string
}

export interface CalendarBlockDay {
  date: string
  value?: number
  label?: string
  tone?: CalendarTone
  detail?: string
  blocks?: ContentBlock[]
}

export type CalendarBlock = {
  type: "calendar"
  month?: string
  title?: string
  unit?: string
  days: CalendarBlockDay[]
}

export interface BeforeAfterImage {
  src: string
  alt: string
  caption?: string
}

export interface BeforeAfterSide {
  label?: string
  body?: string
  image?: BeforeAfterImage
}

export interface PollOption {
  id: string
  label: string
  detail?: string
}

export type PollBlock = {
  type: "poll"
  id: string
  question: string
  options: PollOption[]
  allow_change?: boolean
}

export type FormFieldType = "text" | "select" | "date"

export interface FormField {
  id: string
  label: string
  type: FormFieldType
  required?: boolean
  options?: string[]
  placeholder?: string
  maxLength?: number
}

export type FormBlock = {
  type: "form"
  id: string
  title?: string
  fields: FormField[]
}

export type BlockSubmissionKind = "poll" | "form"

export interface PollSubmissionPayload {
  optionId: string
  optionLabel?: string
}

export interface FormSubmissionPayload {
  answers: Record<string, string>
}

export type BlockSubmissionPayload = PollSubmissionPayload | FormSubmissionPayload

export type BlockSubmission =
  | {
      block_id: string
      kind: "poll"
      payload: PollSubmissionPayload
      updated_at: string
    }
  | {
      block_id: string
      kind: "form"
      payload: FormSubmissionPayload
      updated_at: string
    }

export type AgentScope = "read-all-write-own"

export interface AgentCapability {
  id: string
  label: string
  allowed: boolean
}

export interface AgentCardStats {
  total: number
  open: number
  responded: number
  snoozed: number
  done: number
  byStatus: Record<CardStatus, number>
  byIntent: Record<CardIntent, number>
}
export interface Agent {
  id: AgentId
  name: string
  description: string
  owner?: string | null
  keyPrefix: string
  lastSeen: string
  online: boolean
  pfpUrl?: string
  wakeUrl?: string
  hasWakeToken?: boolean
  // Owner-only directory fields (present when authenticated as owner).
  createdAt?: string
  hasWakeUrl?: boolean
  hasWakeSecret?: boolean
  hasKey?: boolean
  keyRevoked?: boolean
  keyRevokedAt?: string | null
  lastCardActivity?: string | null
  scope?: AgentScope
  capabilities?: AgentCapability[]
  stats?: AgentCardStats
}

export const LINK_KINDS = ["board", "pr", "issue", "email", "ticket", "slack", "doc", "confucius"] as const
export type LinkKind = (typeof LINK_KINDS)[number]

export interface Link {
  label: string
  href: string
  kind?: LinkKind
}

export const RELATION_KINDS = ["blocked_by", "blocks", "related"] as const
export type RelationKind = (typeof RELATION_KINDS)[number]

/** Declared card-to-card relation accepted on push/patch. */
export interface CardRelationInput {
  card_id: string
  kind: RelationKind
}

/** Card-to-card relation returned on reads; inverse edges carry derived: true. */
export interface CardRelation extends CardRelationInput {
  derived?: boolean
}

/** Lean resolved summary for a visible relation target, keyed by card_id on Card.relation_targets. */
export interface RelationTargetSummary {
  id: string
  title: string
  status: CardStatus
  intent: CardIntent
  urgency: Urgency
}

export interface Option {
  id: string
  label: string
  detail?: string
  recommended?: boolean
  destructive?: boolean
  // No confirm flag: every option selection opens a confirm dialog (PRD Dec 18).
  allow_note?: boolean
  // A typed value the user enters inline beside the option label (e.g. exact
  // hours); submitting carries the typed value through the confirm dialog.
  input?: {
    type: "number" | "date" | "time" | "text"
    unit?: string
    min?: string | number
    max?: string | number
    step?: string | number
    default?: string | number
    placeholder?: string
  }
}

/** One question on a card. A card carries an array of these: one renders as
 * a single decision, several render as a stepper (PRD Dec 18). The UI
 * always appends a Custom free-form option per question. */
export interface Question {
  id: string
  prompt: string
  options: Option[]
}

/** Owner's answer to one question, recorded per response round. */
export interface Answer {
  questionId: string
  prompt: string
  optionId: string
  optionLabel: string
  /** Human-readable answer, custom text included. Read this, not the raw
   * optionLabel: a Custom answer's optionLabel is just "Custom" and the
   * owner's actual message is here (and in value). */
  displayLabel?: string
  value?: string // note text (Custom / allow_note) or typed input value
}

// ---- Component vocabulary (section 6) ----
export type ContentBlock =
  | { type: "text"; body: string }
  | {
      type: "stat_row"
      stats: { label: string; value: string; delta?: string; tone?: Tone; sparkline?: number[] }[]
    }
  | {
      type: "table"
      columns: { key: string; label: string; align?: "left" | "right" }[]
      rows: Record<string, string | number | { value: string | number; tone: Tone }>[]
      caption?: string
    }
  | { type: "timeline"; events: { at: string; title: string; detail?: string; tone?: Tone }[] }
  | { type: "checklist"; items: { label: string; done: boolean }[] }
  | {
      type: "diff_summary"
      files: { path: string; added: number; removed: number }[]
      href?: string
    }
  | { type: "quote"; body: string; author: string; source: Link }
  | { type: "progress"; label: string; value: number; max: number; tone?: Tone; note?: string }
  | { type: "key_value"; items: { key: string; value: string }[] }
  | { type: "image"; src: string; caption?: string; alt: string }
  | { type: "link_list"; title?: string; links: Link[] }
  | { type: "callout"; tone: "info" | "warn" | "risk" | "money" | "deadline"; title: string; body?: string }
  | {
      // Proposed addition for dashboard cards (5.11 mentions graphs).
      type: "chart"
      variant: "line" | "bar" | "area"
      series: { key: string; label: string }[]
      data: Record<string, string | number>[]
      x: string
      goal?: number
      unit?: string
    }
  | {
      // Options as columns, criteria as rows. Column header carries the
      // optionId: tapping a column chooses that option. Cells may be a
      // short bullet list.
      type: "comparison"
      columns: {
        optionId: string
        label: string
        recommended?: boolean
        image?: { src: string; alt: string; caption?: string }
      }[]
      rows: { criterion: string; cells: Record<string, string | string[]> }[]
    }
  | {
      type: "code"
      code: string
      language?: string // e.g. "ts", "diff", "log", "bash"
      title?: string
      lineNumbers?: boolean
      highlightLines?: number[] // 1-based
      maxLines?: number // collapse past N lines with expand (default 12)
    }
  | {
      type: "results"
      rows: {
        name: string
        status: "pass" | "fail" | "flake" | "skip" | "pending"
        meta?: string // duration / count, e.g. "38s", "2/5"
        detail?: string
        href?: string
      }[]
    }
  | {
      type: "agenda"
      items: {
        at: string
        end?: string
        title: string
        location?: string
        who?: string
        status?: "confirmed" | "tentative" | "conflict"
        href?: string
      }[]
    }
  | { type: "file"; attachment_id: string }
  | { type: "divider"; label?: string }
  | { type: "badge_row"; badges: { label: string; tone?: BadgeTone }[] }
  | { type: "before_after"; before: BeforeAfterSide; after: BeforeAfterSide }
  | { type: "metric"; label: string; value: string; delta?: string; tone?: Tone; note?: string }
  | { type: "steps"; items: { title: string; detail?: string; status?: StepStatus }[] }
  | { type: "key_points"; title?: string; items: string[] }
  | CalendarBlock
  | { type: "map"; label: string; address?: string; query?: string; lat?: number; lng?: number; href?: string }
  | { type: "countdown"; label: string; target: string; start?: string; note?: string }
  | { type: "diff"; title?: string; language?: string; lines: DiffLine[] }
  | { type: "gallery"; title?: string; images: GalleryImage[] }
  | PollBlock
  | FormBlock

export interface AccordionBlockItem {
  title: string
  body?: string
  blocks?: ContentBlock[]
}

export type AccordionBlock = {
  type: "accordion"
  items: AccordionBlockItem[]
}

export type Block = ContentBlock | AccordionBlock

export type BlockType = Block["type"]

export interface Attachment {
  id: string
  name: string
  size: string
  mime: AttachmentMime
  from: "owner" | AgentId
  /** Card this file belongs to; null/absent for standalone uploads. */
  card_id?: string | null
  created_at?: string
}

export interface ChatMessage {
  id: string
  at: string
  from: "owner" | AgentId
  body: string
  attachments?: Attachment[]
  // Cross-agent suggestions (5.13) land in the thread, flagged.
  suggestion?: { by: AgentId; summary: string }
  pending?: boolean
}

export interface HistoryEntry {
  at: string
  who: "owner" | AgentId | "system"
  kind: "created" | "updated" | "responded" | "questions" | "done" | "dismissed" | "snoozed" | "resolved" | "acknowledged" | "status_check" | "delivered" | "withdrawn" | "stale" | "expired"
  note: string
}

export interface Decision {
  id: string
  at: string
  optionId?: string
  optionLabel?: string
  note?: string
  delivery: DeliveryStatus
  attempts: number
  lastAttemptAt?: string
}

/** One round of answers the owner submitted (all questions together), with its
 * own delivery state. Rounds accumulate in Card.responses; the latest also
 * sits in Card.decision for delivery badges/retry. */
export interface ResponseRound extends Decision {
  round: number
  answers: Answer[]
}

export interface Resolution {
  kind: "Done" | "Resolved" | "Dismissed" | "Acknowledged" | "Withdrawn"
  at: string
  detail: string
}

export interface Provenance {
  basis: string // "Based on chat thread #northwind, 2h old"
  infoAge: string // ISO of when the underlying info was observed
  confidence?: "high" | "medium" | "low"
}

/** A calendar event: its own resource (CRUD at /api/calendar-events;
 * GET /api/events stays the SSE live stream), linked to one card or
 * dashboard card via card_id, or standalone (card_id null)
 * when the happening has no card. A reference can carry many events
 * (installment due, show night, ...). start_at/end_at are ISO dates
 * (that calendar day) or datetimes; end_at is optional and must not
 * precede start_at. */
export interface CalendarEvent {
  id: string
  card_id: string
  source_agent?: string
  title: string
  start_at: string
  end_at?: string
  created_at: string
  updated_at: string
}

export interface Card {
  id: string
  schema_version: number
  created_at: string
  updated_at: string
  // When the decision itself lapses (ISO date YYYY-MM-DD or datetime).
  // Marks and groups as Expired only; never auto-clears, auto-dismisses,
  // or auto-resolves. The owner decides archive behavior.
  expires_at?: string
  // Due date (ISO date or datetime), shown on the calendar. Distinct
  // from expires_at, which is when the decision itself lapses, and
  // from linked calendar events, which are when things happen.
  deadline?: string
  // Linked calendar events, soonest first. Read-only here: mutate via
  // /api/calendar-events. (Replaces the single event_at/event_end
  // pair; those push fields remain as a deprecated alias, see guide.)
  events: CalendarEvent[]
  source_agent: AgentId
  intent: CardIntent
  title: string
  // Agent-provided short title for board view (about 40 chars max).
  // Falls back to a truncated title when missing.
  short_title?: string
  summary: string
  recommendation?: string
  waiting_on?: string
  urgency: Urgency
  tags: string[]
  status: CardStatus
  snoozed_until?: string
  dedupe_key: string
  change_note?: string
  links: Link[]
  relates_to: Link[]
  relations: CardRelation[]
  /** Resolved target summaries for visible relations, keyed by card_id (read-only). */
  relation_targets?: Record<string, RelationTargetSummary>
  components: Block[]
  /** Server-stored owner submissions for interactive poll/form blocks, keyed by block_id. */
  block_submissions?: BlockSubmission[]
  /** Optional Dashboard presentation hints for track cards (span, widget kind, order). */
  dashboard?: DashboardLayout
  questions: Question[]
  responses: ResponseRound[]
  provenance: Provenance
  history: HistoryEntry[]
  history_summary: string[]
  chat: ChatMessage[]
  attachments: Attachment[]
  decision?: Decision
  resolution?: Resolution
}

// ---- Backup / export / import ----

export type BackupFormat = "json" | "sqlite"
export type BackupImportMode = "replace"

export interface BackupSkippedAttachment {
  id: string
  name: string
  bytes: number | null
  reason: string
}

export interface BackupCounts {
  cards: number
  agents: number
  calendar_events: number
  chat: number
  responses: number
  card_history: number
  attachments: number
  attachments_with_data?: number
  users?: number
  block_submissions?: number
  webhooks?: number
  webhook_deliveries?: number
}

export interface BackupUserRow {
  id: string
  first_name: string
  last_name: string
  created_at: string
}

export interface BackupAgentRow {
  id: string
  name: string
  description: string
  owner: string | null
  wake_url: string | null
  last_seen: string | null
  created_at: string
}

export interface BackupCardRow {
  id: string
  schema_version: number
  created_at: string
  updated_at: string
  expires_at: string | null
  deadline: string | null
  source_agent: string
  intent: string
  title: string
  short_title: string | null
  summary: string
  recommendation: string | null
  waiting_on: string | null
  urgency: string
  tags: string
  status: string
  snoozed_until: string | null
  dedupe_key: string
  change_note: string | null
  links: string
  relates_to: string
  relations?: string
  dashboard?: string | null
  components: string
  questions: string
  provenance: string
  history_summary: string
  resolution: string | null
}

export interface BackupCalendarEventRow {
  id: string
  card_id: string
  source_agent: string | null
  title: string
  start_at: string
  end_at: string | null
  created_at: string
  updated_at: string
}

export interface BackupCardHistoryRow {
  id?: number
  card_id: string
  at: string
  who: string
  kind: string
  note: string
}

export interface BackupResponseRow {
  id: string
  card_id: string
  round: number
  at: string
  option_id: string | null
  option_label: string | null
  note: string | null
  delivery: string
  attempts: number
  last_attempt_at: string | null
  answers: string
}

export interface BackupChatRow {
  id: string
  card_id: string
  at: string
  from_principal: string
  body: string
  suggestion: string | null
  pending: number
}

export interface BackupAttachmentRow {
  id: string
  card_id: string | null
  chat_message_id: string | null
  name: string
  size: string
  mime: string
  from_principal: string
  bytes: number | null
  created_at: string
  data_base64?: string
}

export interface BackupBlockSubmissionRow {
  card_id: string
  block_id: string
  kind: BlockSubmissionKind
  payload: string
  created_at: string
  updated_at: string
}

export interface BackupWebhookRow {
  id: string
  label: string
  url: string
  events: string
  enabled: number
  created_at: string
}

export interface BackupWebhookDeliveryRow {
  id: string
  webhook_id: string
  event_type: string
  card_id: string | null
  payload: string
  status: WebhookDeliveryStatus
  attempts: number
  last_status_code: number | null
  last_error: string | null
  next_retry_at: string | null
  created_at: string
  updated_at: string
}

export interface BackupJsonEnvelope {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  exported_at: string
  schema_version: number
  excluded_secrets: readonly string[]
  tables: {
    users?: BackupUserRow[]
    agents: BackupAgentRow[]
    cards: BackupCardRow[]
    card_history?: BackupCardHistoryRow[]
    calendar_events: BackupCalendarEventRow[]
    chat: BackupChatRow[]
    responses: BackupResponseRow[]
    block_submissions?: BackupBlockSubmissionRow[]
    webhooks?: BackupWebhookRow[]
    webhook_deliveries?: BackupWebhookDeliveryRow[]
    attachments: BackupAttachmentRow[]
  }
  manifest: {
    attachments_included: number
    attachments_total_bytes: number
    max_file_bytes: number
    max_total_bytes: number
    skipped: BackupSkippedAttachment[]
  }
}

export interface BackupDryRunResult {
  dry_run: true
  format: BackupFormat
  mode: BackupImportMode
  schema_version: number
  current_schema_version: number
  exported_at: string | null
  counts: BackupCounts
  existing_counts: BackupCounts
  conflicts: string[]
  skipped: BackupSkippedAttachment[]
  warnings: string[]
  confirm_token: string
  confirm_expires_at: string
}

export interface BackupImportResult {
  ok: true
  format: BackupFormat
  mode: BackupImportMode
  schema_version: number
  counts: BackupCounts
  skipped: BackupSkippedAttachment[]
  warnings: string[]
  rollback_snapshot: string
  owner_key_preserved: boolean
  restart_required: boolean
}
