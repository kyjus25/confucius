import * as React from "react"

const subscribe = () => () => {}
const getServerSnapshot = () => ""

export function getInstanceHost(): string {
  return typeof window === "undefined" ? "" : (window.location?.host ?? "")
}

export function useInstanceHost(): string {
  return React.useSyncExternalStore(subscribe, getInstanceHost, getServerSnapshot)
}
