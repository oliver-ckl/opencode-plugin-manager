import type { PluginInfo } from "@opencode/client"
import { normalizePackageSpec } from "./match.ts"

export function mergeCachedIds(
  cached: Readonly<Record<string, string>>,
  serverPlugins: readonly PluginInfo[],
): Record<string, string> {
  const result = { ...cached }
  const normalized = new Map<string, string | null>()

  for (const plugin of serverPlugins) {
    if (!plugin.id) continue
    if (plugin.source.type === "package") {
      result[`package:${plugin.source.target}`] = plugin.id
      setUnique(normalized, normalizePackageSpec(plugin.source.target), plugin.id)
    } else if (plugin.source.type === "local") {
      result[`path:${plugin.source.path}`] = plugin.id
    }
  }

  for (const [key, id] of normalized) {
    if (id) result[`package:${key}`] = id
  }
  return result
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
