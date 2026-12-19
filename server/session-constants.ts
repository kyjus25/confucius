// Shared by the Nitro session handlers (server/routes/api/session.*) and the
// TanStack session server function (src/lib/session.ts). Pure constants only:
// this module must stay importable from the client bundle.
export const SESSION_COOKIE = "confucius_key"
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30 // 30 days, seconds
