import type { PluginInfo } from "@opencode/client"
import { basename } from "node:path"
import type { Declaration } from "./sources.ts"

export function normalizePackageSpec(spec: string): string {
  let value = spec
  if (value.startsWith("file://")) return value

  if (value.startsWith("github:")) {
    const rest = value.slice("github:".length)
    value = rest.split("/").pop() ?? rest
  }

  if (value.startsWith("@")) {
    const slash = value.indexOf("/")
    if (slash === -1) return value
    const at = value.indexOf("@", slash)
    return at === -1 ? value : value.slice(0, at)
  }

  const at = value.indexOf("@")
  return at > 0 ? value.slice(0, at) : value
}

export function sourceKey(declaration: Declaration): string {
  if (declaration.kind === "local") {
    return `path:${declaration.resolvedPath ?? declaration.spec}`
  }
  return `package:${declaration.spec}`
}

export function resolveDeclarationIds(
  declarations: Declaration[],
  serverPlugins: readonly PluginInfo[],
  cachedIds: Readonly<Record<string, string>>,
): void {
  const packageByTarget = new Map<string, string>()
  const packageByNormalized = new Map<string, string | null>()
  const localByPath = new Map<string, string>()
  const localByBasename = new Map<string, string | null>()

  for (const plugin of serverPlugins) {
    if (!plugin.id) continue
    if (plugin.source.type === "package") {
      packageByTarget.set(plugin.source.target, plugin.id)
      setUnique(packageByNormalized, normalizePackageSpec(plugin.source.target), plugin.id)
    } else if (plugin.source.type === "local") {
      localByPath.set(plugin.source.path, plugin.id)
      setUnique(localByBasename, basename(plugin.source.path), plugin.id)
    }
  }

  for (const declaration of declarations) {
    if (declaration.id) continue

    if (declaration.kind === "local") {
      const path = declaration.resolvedPath ?? declaration.spec
      declaration.id =
        localByPath.get(path) ??
        unique(localByBasename, basename(path)) ??
        cachedIds[sourceKey(declaration)]
    } else {
      declaration.id =
        packageByTarget.get(declaration.spec) ??
        unique(packageByNormalized, normalizePackageSpec(declaration.spec)) ??
        cachedIds[sourceKey(declaration)] ??
        cachedIds[`package:${normalizePackageSpec(declaration.spec)}`]
    }
  }
}

function setUnique(
  map: Map<string, string | null>,
  key: string,
  value: string,
): void {
  if (!map.has(key)) {
    map.set(key, value)
    return
  }
  if (map.get(key) !== value) map.set(key, null)
}

function unique(map: Map<string, string | null>, key: string): string | undefined {
  return map.get(key) ?? undefined
}
