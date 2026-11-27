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
  const byTarget = new Map<string, string>()
  const byPath = new Map<string, string>()
  const byNormalized = new Map<string, string>()

  for (const plugin of serverPlugins) {
    if (!plugin.id) continue
    if (plugin.source.type === "package") {
      byTarget.set(plugin.source.target, plugin.id)
      byNormalized.set(normalizePackageSpec(plugin.source.target), plugin.id)
    } else if (plugin.source.type === "local") {
      byPath.set(plugin.source.path, plugin.id)
      byNormalized.set(basename(plugin.source.path), plugin.id)
    }
  }

  for (const declaration of declarations) {
    if (declaration.id) continue

    const cached = cachedIds[sourceKey(declaration)]
    if (declaration.kind === "local") {
      const path = declaration.resolvedPath ?? declaration.spec
      declaration.id = byPath.get(path) ?? byNormalized.get(basename(path)) ?? cached
    } else {
      declaration.id =
        byTarget.get(declaration.spec) ??
        byNormalized.get(normalizePackageSpec(declaration.spec)) ??
        cached
    }
  }
}
