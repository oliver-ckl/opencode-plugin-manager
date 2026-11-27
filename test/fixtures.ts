import type { ConfigEntry, PluginInfo } from "@opencode/client"
import type { Control, Declaration, DocumentSource } from "../src/sources.ts"
import type { Scope } from "../src/types.ts"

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

export function declaration(
  overrides: Partial<Declaration> & { spec: string },
): Declaration {
  const scope = overrides.scope ?? "global"
  const source: DocumentSource = overrides.source ?? {
    kind: "document",
    path: `/config/${scope}/opencode.jsonc`,
    scope,
    writable: true,
    entries: [],
    priority: 1,
  }
  return {
    spec: overrides.spec,
    raw: overrides.raw ?? overrides.spec,
    source,
    index: overrides.index ?? 0,
    kind: overrides.kind ?? (isPathLike(overrides.spec) ? "local" : "package"),
    scope,
    writable: overrides.writable ?? true,
    ...(overrides.resolvedPath ? { resolvedPath: overrides.resolvedPath } : {}),
    ...(overrides.id ? { id: overrides.id } : {}),
  }
}

export function declarationAt(
  priority: number,
  spec: string,
  scope: Scope = "global",
): Declaration {
  return declaration({
    spec,
    scope,
    id: spec,
    source: {
      kind: "document",
      path: `/config/${scope}/opencode.jsonc`,
      scope,
      writable: true,
      entries: [],
      priority,
    },
  })
}

export function controlAt(priority: number, scope: Scope, value: string): Control {
  const pattern = value.startsWith("-") ? value.slice(1) : value
  const isOff = value.startsWith("-") || /[*?]/.test(value)
  return {
    value,
    kind: isOff
      ? /[*?]/.test(pattern)
        ? "wildcard-off"
        : "exact-off"
      : "bare-on",
    source: {
      kind: "document",
      path: `/config/${scope}/opencode.jsonc`,
      scope,
      writable: true,
      entries: [],
      priority,
    },
    index: 0,
    pattern,
  }
}

function isPathLike(spec: string): boolean {
  return (
    spec.startsWith("./") ||
    spec.startsWith("../") ||
    spec.startsWith("/") ||
    spec.startsWith("~/") ||
    spec.startsWith("file://")
  )
}

