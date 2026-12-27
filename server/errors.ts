export class ApiError extends Error {
  status: number
  data?: Record<string, unknown>
  constructor(status: number, message: string, data?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.data = data
  }
}

export const badRequest = (m: string) => new ApiError(400, m)
export const unauthorized = (m = "Missing API key") => new ApiError(401, m)
export const forbidden = (m: string) => new ApiError(403, m)
export const notFound = (m = "Not found") => new ApiError(404, m)
export const conflict = (m: string, data?: Record<string, unknown>) => new ApiError(409, m, data)
export const payloadTooLarge = (m: string) => new ApiError(413, m)

export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) return Response.json({ error: err.message, ...(err.data ?? {}) }, { status: err.status })
  console.error("[confucius] unhandled error", err)
  return Response.json({ error: "Internal server error" }, { status: 500 })
}

/** Wrap a Nitro handler body so ApiErrors become { error } JSON responses. */
export async function handle<T>(fn: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await fn()
  } catch (err) {
    return errorResponse(err)
  }
}
