// Lazy toast: sonner is only fetched on the first toast, not in the
// initial bundle. Calls queue on the same promise, so a loading toast
// and its success replacement (same id) still land in order. The
// Toaster itself mounts on idle in the root route, well before any
// user action can produce a toast.

type SonnerToast = typeof import("sonner").toast

let loading: Promise<SonnerToast> | null = null
function load(): Promise<SonnerToast> {
  loading ??= import("sonner").then((m) => m.toast)
  return loading
}

type Args = Parameters<SonnerToast>

export const toast = Object.assign(
  (...args: Args) => {
    void load().then((t) => t(...args))
  },
  {
    success: (...args: Args) => {
      void load().then((t) => t.success(...args))
    },
    error: (...args: Args) => {
      void load().then((t) => t.error(...args))
    },
    info: (...args: Args) => {
      void load().then((t) => t.info(...args))
    },
    loading: (...args: Args) => {
      void load().then((t) => t.loading(...args))
    },
  },
)
