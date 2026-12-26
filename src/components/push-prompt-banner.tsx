import * as React from "react"
import { useRouterState } from "@tanstack/react-router"
import { BellIcon, DownloadIcon, XIcon } from "lucide-react"
import { useMe } from "@/lib/queries"
import {
  dismissPushPrompt,
  getPushBannerPresentation,
  IOS_INSTALL_INSTRUCTION,
  isPushPromptDismissed,
  subscribePushPromptDismiss,
  usePushNotifications,
} from "@/lib/pwa"
import { Button } from "@/components/ui/button"

const EXCLUDED_ROUTE_IDS = new Set(["/login", "/settings"])

/** Gentle, one-time in-app prompt inviting existing owner sessions to enable
 * push notifications on this device (or add to Home Screen on iOS). Renders
 * only after client state resolves so it never flashes during load. */
export function PushPromptBanner() {
  const { data: me } = useMe()
  const meId = me?.id ?? null
  const isOwner = me?.role === "owner"
  const routeId = useRouterState({
    select: (s) => s.matches[s.matches.length - 1]?.routeId ?? "",
  })
  const isExcludedRoute = EXCLUDED_ROUTE_IDS.has(routeId)

  // Start as null so SSR and the initial client frame never flash or fetch.
  const [dismissed, setDismissed] = React.useState<boolean | null>(null)

  React.useEffect(() => {
    const sync = () => setDismissed(isPushPromptDismissed())
    sync()
    return subscribePushPromptDismiss(sync)
  }, [])

  const shouldCheck = Boolean(meId) && isOwner && !isExcludedRoute && dismissed === false

  const push = usePushNotifications({
    enabled: shouldCheck,
    isOwner,
    sessionKey: meId,
    refreshOnMount: false,
    toasts: true,
  })

  const presentation =
    dismissed === null
      ? { variant: "hidden" as const, installRow: "hidden" as const }
      : getPushBannerPresentation({
          isOwner,
          isExcludedRoute,
          dismissed,
          pushState: push.state,
          installGuidance: push.installGuidance,
        })
  const variant = presentation.variant

  if (variant === "hidden") return null

  const handleDismiss = () => {
    dismissPushPrompt()
    setDismissed(true)
  }

  return (
    <div
      role="region"
      aria-label="Push notifications"
      className="mb-5 flex flex-col gap-3 rounded-xl border bg-card px-4 py-3"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3 sm:items-center">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <BellIcon className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium leading-snug text-foreground">
              {variant === "ios-install" ? "Add Confucius to your Home Screen" : "Enable push notifications"}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {variant === "ios-install"
                ? `${push.installGuidance.hasInstructions ? push.installGuidance.instruction : IOS_INSTALL_INSTRUCTION} Then enable alerts in Settings.`
                : "Get alerts on this device for new cards, follow-ups, and agent chat."}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-muted-foreground sm:hidden"
            aria-label="Dismiss notification prompt"
            disabled={push.busy !== null}
            onClick={handleDismiss}
          >
            <XIcon className="size-4" />
          </Button>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {variant === "enable" && (
            <Button
              type="button"
              size="sm"
              className="flex-1 sm:flex-initial"
              disabled={push.busy !== null}
              onClick={() => void push.enable()}
            >
              {push.busy === "enable" ? "Enabling..." : "Enable"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={variant === "enable" ? "text-muted-foreground" : "flex-1 text-muted-foreground sm:flex-initial"}
            disabled={push.busy !== null}
            onClick={handleDismiss}
          >
            {variant === "ios-install" ? "Got it" : "Not now"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="hidden shrink-0 text-muted-foreground sm:inline-flex"
            aria-label="Dismiss notification prompt"
            disabled={push.busy !== null}
            onClick={handleDismiss}
          >
            <XIcon className="size-4" />
          </Button>
        </div>
      </div>
      {presentation.installRow !== "hidden" && (
        <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-medium text-foreground">Install app</p>
            <p className="text-xs leading-relaxed text-muted-foreground">{push.installGuidance.instruction}</p>
          </div>
          {presentation.installRow === "prompt" && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="shrink-0"
              disabled={push.busy !== null}
              onClick={() => void push.installApp()}
            >
              <DownloadIcon className="size-3.5" />
              {push.busy === "install" ? "Installing..." : "Install"}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
