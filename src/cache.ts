import type { PluginInfo } from "@opencode/client"

export function mergeCachedIds(
  cached: Readonly<Record<string, string>>,
  serverPlugins: readonly PluginInfo[],
): Record<string, string> {
  const result = { ...cached }
  for (const plugin of serverPlugins) {
    if (!plugin.id) continue
    if (plugin.source.type === "package") {
      result[`package:${plugin.source.target}`] = plugin.id
    } else if (plugin.source.type === "local") {
      result[`path:${plugin.source.path}`] = plugin.id
    }
  }
  return result
}
