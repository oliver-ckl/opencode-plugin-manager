import type { ConfigEntry, PluginInfo } from "@opencode/client"

type FixturePlugin = string | { package: string; options?: Record<string, unknown> }

export function document(path: string | undefined, plugins: FixturePlugin[] = []): ConfigEntry {
  return {
    type: "document",
    ...(path ? { path } : {}),
    info: { plugins },
  } as unknown as ConfigEntry
}

export function directory(path: string): ConfigEntry {
  return { type: "directory", path } as ConfigEntry
}

export function serverPlugin(
  id: string,
  target: string,
  status: "active" | "failed" = "active",
): PluginInfo {
  return {
    id,
    source: { type: "package", target },
    features: { server: true },
    state: status === "failed" ? { status: "failed", error: "boom" } : { status: "active" },
  } as PluginInfo
}
