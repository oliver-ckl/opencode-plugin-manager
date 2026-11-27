import { existsSync, readdirSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"
import type { ConfigEntry } from "@opencode/client"
import { classifyPath, isWritablePath } from "./paths.ts"
import type { Scope } from "./types.ts"

export type PluginEntry =
  | string
  | { package: string; options?: Record<string, unknown> }

export interface DocumentSource {
  kind: "document"
  path?: string
  scope: Scope
  writable: boolean
  entries: PluginEntry[]
  priority: number
}

export interface DirectorySource {
  kind: "directory"
  path: string
  scope: Scope
  priority: number
}

export type Source = DocumentSource | DirectorySource

export interface Declaration {
  spec: string
  raw: PluginEntry
  source: DocumentSource
  index: number
  kind: "package" | "local"
  scope: Scope
  writable: boolean
  resolvedPath?: string
  id?: string
}

export interface Control {
  value: string
  kind: "exact-off" | "wildcard-off" | "bare-on"
  source: DocumentSource
  index: number
  pattern: string
}

export interface LocalPlugin {
  path: string
  scope: Scope
  priority: number
  id?: string
}

export function buildSources(
  entries: readonly ConfigEntry[],
  ctx: {
    globalDir: string
    location: string
    exists: (path: string) => boolean
    writable?: (path: string) => boolean
  },
): Source[] {
  return entries.map((entry, priority): Source => {
    if (entry.type === "directory") {
      return {
        kind: "directory",
        path: entry.path,
        scope: classifyPath(entry.path, ctx.globalDir, ctx.location),
        priority,
      }
    }

    const path = entry.path
    const scope = path ? classifyPath(path, ctx.globalDir, ctx.location) : "external"
    return {
      kind: "document",
      ...(path ? { path } : {}),
      scope,
      writable: path
        ? isWritablePath(
            path,
            scope,
            (candidate) => ctx.exists(candidate) && (ctx.writable?.(candidate) ?? true),
          )
        : false,
      entries: (entry.info.plugins ?? []) as PluginEntry[],
      priority,
    }
  })
}

export function parsePluginEntries(
  sources: readonly Source[],
  knownIds: ReadonlySet<string>,
): { declarations: Declaration[]; controls: Control[] } {
  const declarations: Declaration[] = []
  const controls: Control[] = []

  for (const source of sources) {
    if (source.kind !== "document") continue
    const seen = new Set<string>()

    source.entries.forEach((entry, index) => {
      if (typeof entry === "string") {
        if (entry.startsWith("-")) {
          const pattern = entry.slice(1)
          controls.push({
            value: entry,
            kind: hasWildcard(pattern) ? "wildcard-off" : "exact-off",
            source,
            index,
            pattern,
          })
          return
        }

        if (hasWildcard(entry) && !isPathLike(entry)) {
          controls.push({
            value: entry,
            kind: "wildcard-off",
            source,
            index,
            pattern: entry,
          })
          return
        }

        if (isPathLike(entry)) {
          const resolvedPath = resolveLocal(entry, source.path)
          declarations.push({
            spec: entry,
            raw: entry,
            source,
            index,
            kind: "local",
            scope: source.scope,
            writable: source.writable,
            ...(resolvedPath ? { resolvedPath } : {}),
          })
          seen.add(resolvedPath ?? entry)
          return
        }

        const key = bareKey(entry)
        if ((knownIds.has(entry) || knownIds.has(key)) && seen.has(key)) {
          controls.push({
            value: entry,
            kind: "bare-on",
            source,
            index,
            pattern: entry,
          })
          return
        }

        declarations.push({
          spec: entry,
          raw: entry,
          source,
          index,
          kind: "package",
          scope: source.scope,
          writable: source.writable,
        })
        seen.add(key)
        return
      }

      declarations.push({
        spec: entry.package,
        raw: entry,
        source,
        index,
        kind: "package",
        scope: source.scope,
        writable: source.writable,
      })
      seen.add(bareKey(entry.package))
    })
  }

  return { declarations, controls }
}

export function scanLocalPlugins(sources: readonly Source[]): LocalPlugin[] {
  const found: LocalPlugin[] = []

  for (const source of sources) {
    if (source.kind !== "directory") continue

    const pluginsDir = join(source.path, "plugins")
    let entries
    try {
      entries = readdirSync(pluginsDir, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      const path = join(pluginsDir, entry.name)
      if (entry.isFile() && /\.(ts|js)$/.test(entry.name)) {
        found.push({ path, scope: source.scope, priority: source.priority })
      } else if (entry.isDirectory() && existsSync(join(path, "package.json"))) {
        found.push({ path, scope: source.scope, priority: source.priority })
      }
    }
  }

  return found
}

function hasWildcard(value: string): boolean {
  return /[*?]/.test(value)
}

function isPathLike(value: string): boolean {
  return (
    value === "." ||
    value === ".." ||
    value.startsWith("./") ||
    value.startsWith("../") ||
    value.startsWith("/") ||
    value.startsWith("~/") ||
    value.startsWith("file://")
  )
}

function resolveLocal(spec: string, sourcePath: string | undefined): string | undefined {
  let path = spec
  if (path.startsWith("file://")) path = path.slice("file://".length)
  if (path.startsWith("~/")) path = join(homedir(), path.slice(2))
  if (isAbsolute(path)) return resolve(path)
  if (!sourcePath) return undefined
  return resolve(dirname(sourcePath), path)
}

function bareKey(spec: string): string {
  if (spec.startsWith("@")) {
    const slash = spec.indexOf("/")
    const at = spec.indexOf("@", 1)
    return slash !== -1 && at > slash ? spec.slice(0, at) : spec
  }
  const at = spec.indexOf("@")
  return at > 0 ? spec.slice(0, at) : spec
}
