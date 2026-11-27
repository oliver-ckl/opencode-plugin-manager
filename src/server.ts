import { hostname } from "node:os"

export interface ServerIdentity {
  hostname?: string
  urls: readonly string[]
}

export function isLocalServer(
  info: ServerIdentity,
  localHostname: string = hostname(),
): boolean {
  if (info.hostname && info.hostname === localHostname) return true

  return info.urls.some((value) => {
    try {
      const host = new URL(value).hostname
      return (
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "::1" ||
        host === "[::1]" ||
        host === localHostname
      )
    } catch {
      return false
    }
  })
}
