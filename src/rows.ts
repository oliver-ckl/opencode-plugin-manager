import type { ConfigEntry, PluginInfo } from "@opencode/client"
import { mergeCachedIds } from "./cache.ts"
import { resolveDeclarationIds } from "./match.ts"
import {
  buildSources,
  parsePluginEntries,
  scanLocalPlugins,
  type Control,
  type Declaration,
  type LocalPlugin,
  type Source,
} from "./sources.ts"
import {
  buildStateEvents,
  matchesPattern,
  scanGlobalState,
  scanState,
  type ConfigState,
  type StateEvent,
} from "./state.ts"
import type { PluginRow, RowStatus, Scope } from "./types.ts"

interface Candidate {
  key: string
  id: string
  known: boolean
  scope: Scope
  priority: number
  declarations: Declaration[]
  localPath?: string
  server?: PluginInfo
  effective: boolean
}

export interface BuildRowsInput {
  configs: readonly ConfigEntry[]
  serverPlugins: readonly PluginInfo[]
  cachedIds: Readonly<Record<string, string>>
  globalDir: string
  location: string
  exists: (path: string) => boolean
  writable?: (path: string) => boolean
}

export function buildRows(input: BuildRowsInput): {
  rows: PluginRow[]
  sources: Source[]
  unmatchedControls: Control[]
} {
  const sources = buildSources(input.configs, {
    globalDir: input.globalDir,
    location: input.location,
    exists: input.exists,
    writable: input.writable,
  })
  const serverPlugins = input.serverPlugins.filter((plugin) => plugin.source.type !== "builtin")
  const localPlugins = scanLocalPlugins(sources)
  const knownIds = new Set<string>([
    ...serverPlugins.flatMap((plugin) => (plugin.id ? [plugin.id] : [])),
    ...Object.values(input.cachedIds),
  ])
  const { declarations, controls } = parsePluginEntries(sources, knownIds)
  const cachedIds = mergeCachedIds(input.cachedIds, serverPlugins)
  resolveDeclarationIds(declarations, serverPlugins, cachedIds)
  resolveLocalIds(localPlugins, serverPlugins, cachedIds)
  const events = buildStateEvents(declarations, controls, localPlugins)

  const candidates = buildCandidates(declarations, localPlugins, serverPlugins)
  markEffective(candidates)

  const effectiveScopes = new Map<string, Scope>()
  for (const candidate of candidates.values()) {
    if (candidate.known && candidate.effective) {
      effectiveScopes.set(candidate.id, candidate.scope)
    }
  }

  const rows = [...candidates.values()]
    .map((candidate) =>
      toRow(candidate, events, effectiveScopes.get(candidate.id) ?? candidate.scope),
    )
    .sort(compareRows)

  const unmatchedControls = controls.filter(
    (control) =>
      !rows.some((row) => {
        if (control.kind === "wildcard-off") return matchesPattern(control.pattern, row.id)
        return row.id === control.pattern
      }),
  )

  return { rows, sources, unmatchedControls }
}

function buildCandidates(
  declarations: readonly Declaration[],
  localPlugins: readonly LocalPlugin[],
  serverPlugins: readonly PluginInfo[],
): Map<string, Candidate> {
  const candidates = new Map<string, Candidate>()

  for (const declaration of declarations) {
    const key = declaration.id
      ? `${declaration.id}|${declaration.scope}`
      : `unknown|${declaration.scope}|${declaration.spec}`
    const existing = candidates.get(key)
    if (existing) {
      existing.declarations.push(declaration)
      existing.priority = Math.max(existing.priority, declaration.source.priority)
    } else {
      candidates.set(key, {
        key,
        id: declaration.id ?? declaration.spec,
        known: Boolean(declaration.id),
        scope: declaration.scope,
        priority: declaration.source.priority,
        declarations: [declaration],
        effective: false,
      })
    }
  }

  for (const local of localPlugins) {
    const key = local.id
      ? `${local.id}|${local.scope}`
      : `local|${local.scope}|${local.path}`
    const existing = candidates.get(key)
    if (existing) {
      existing.localPath = local.path
      existing.priority = Math.max(existing.priority, local.priority)
    } else {
      candidates.set(key, {
        key,
        id: local.id ?? local.path,
        known: Boolean(local.id),
        scope: local.scope,
        priority: local.priority,
        declarations: [],
        localPath: local.path,
        effective: false,
      })
    }
  }

  for (const plugin of serverPlugins) {
    const id = plugin.id
    if (!id) {
      const descriptor = serverDescriptor(plugin)
      candidates.set(`server|${descriptor}`, {
        key: `server|${descriptor}`,
        id: descriptor,
        known: false,
        scope: "server",
        priority: Number.MAX_SAFE_INTEGER,
        declarations: [],
        server: plugin,
        effective: false,
      })
      continue
    }

    const matching = [...candidates.values()].filter(
      (candidate) => candidate.known && candidate.id === id,
    )
    if (matching.length === 0) {
      candidates.set(`server|${id}`, {
        key: `server|${id}`,
        id,
        known: true,
        scope: "server",
        priority: Number.MAX_SAFE_INTEGER,
        declarations: [],
        server: plugin,
        effective: false,
      })
      continue
    }

    matching.sort((left, right) => {
      return right.priority - left.priority || scopeRank(right.scope) - scopeRank(left.scope)
    })
    matching[0].server = plugin
  }

  return candidates
}

function markEffective(candidates: Map<string, Candidate>): void {
  const groups = new Map<string, Candidate[]>()
  for (const candidate of candidates.values()) {
    if (!candidate.known) {
      candidate.effective = true
      continue
    }
    const group = groups.get(candidate.id)
    if (group) group.push(candidate)
    else groups.set(candidate.id, [candidate])
  }

  for (const group of groups.values()) {
    group.sort((left, right) => {
      return right.priority - left.priority || scopeRank(right.scope) - scopeRank(left.scope)
    })
    group[0].effective = true
  }
}

function resolveLocalIds(
  localPlugins: LocalPlugin[],
  serverPlugins: readonly PluginInfo[],
  cachedIds: Readonly<Record<string, string>>,
): void {
  const byPath = new Map<string, string>()
  for (const plugin of serverPlugins) {
    if (plugin.id && plugin.source.type === "local") {
      byPath.set(plugin.source.path, plugin.id)
    }
  }
  for (const local of localPlugins) {
    local.id = byPath.get(local.path) ?? cachedIds[`path:${local.path}`]
  }
}

function toRow(
  candidate: Candidate,
  events: readonly StateEvent[],
  effectiveScope: Scope,
): PluginRow {
  const full = candidate.known ? scanState(candidate.id, events) : undefined
  const global = candidate.known ? scanGlobalState(candidate.id, events) : undefined

  const configEnabled = candidate.known
    ? candidate.scope === "global"
      ? Boolean(global?.enabled)
      : candidate.scope === "project"
        ? Boolean(full?.enabled)
        : false
    : false
  const globalConfigEnabled = Boolean(global?.enabled)

  const status = rowStatus(candidate, full, global, effectiveScope)
  const projectOverride = status.kind === "off-in-project"

  return {
    id: candidate.id,
    scope: candidate.scope,
    declarations: candidate.declarations,
    ...(candidate.localPath ? { localPath: candidate.localPath } : {}),
    ...(candidate.server ? { server: candidate.server } : {}),
    status,
    features: candidate.server ? Object.keys(candidate.server.features) : [],
    configEnabled,
    globalConfigEnabled,
    projectOverride,
    canToggleScope: candidate.known && (candidate.scope === "global" || candidate.scope === "project"),
    canToggleProject:
      candidate.known &&
      candidate.effective &&
      candidate.scope === "global" &&
      Boolean(global?.enabled),
    detail: detailFor(candidate, status),
  }
}

function rowStatus(
  candidate: Candidate,
  full: ConfigState | undefined,
  global: ConfigState | undefined,
  effectiveScope: Scope,
): RowStatus {
  if (!candidate.known) return { kind: "not-loaded" }
  if (!candidate.effective) return { kind: "shadowed", by: effectiveScope }

  if (candidate.scope === "server") {
    if (candidate.server?.state.status === "failed") {
      return { kind: "failed", error: candidate.server.state.error }
    }
    return { kind: "server-only" }
  }

  if (candidate.server?.state.status === "failed") {
    return { kind: "failed", error: candidate.server.state.error }
  }

  if (candidate.server?.state.status === "active") {
    return {
      kind: "on",
      reloadPending: !full?.enabled,
      ...(full && !full.enabled
        ? {
            pending: {
              scope: full.scope,
              reason: full.reason === "wildcard" ? ("wildcard" as const) : ("exact" as const),
              ...(full.pattern ? { pattern: full.pattern } : {}),
            },
          }
        : {}),
    }
  }

  if (!full?.enabled) {
    const reason = full?.reason === "wildcard" ? "wildcard" : "exact"
    if (
      candidate.scope === "global" &&
      global?.enabled &&
      full?.scope === "project"
    ) {
      return {
        kind: "off-in-project",
        reason,
        ...(full?.source ? { source: full.source } : {}),
        ...(full?.pattern ? { pattern: full.pattern } : {}),
      }
    }
    return {
      kind: "off",
      scope: full?.scope ?? candidate.scope,
      reason,
      ...(full?.source ? { source: full.source } : {}),
      ...(full?.pattern ? { pattern: full.pattern } : {}),
    }
  }

  return { kind: "not-loaded" }
}

function detailFor(candidate: Candidate, status: RowStatus): string {
  const parts: string[] = []

  for (const declaration of candidate.declarations) {
    parts.push(`${declaration.source.path ?? "console"}: ${declaration.spec}`)
  }
  if (candidate.localPath) parts.push(`discovered: ${candidate.localPath}`)
  if (candidate.server) parts.push(`server: ${serverDescriptor(candidate.server)}`)

  if (status.kind === "failed") parts.push(`error: ${status.error}`)
  if (status.kind === "shadowed") parts.push(`shadowed by ${status.by}`)
  if (status.kind === "not-loaded") parts.push("declared but not loaded")
  if (status.kind === "server-only") parts.push("no local declaration")
  if (status.kind === "off" || status.kind === "off-in-project") {
    const source = status.source?.path ?? "project config"
    parts.push(`off by ${source}${status.pattern ? ` (${status.pattern})` : ""}`)
  }
  if (status.kind === "on" && status.reloadPending) parts.push("reload pending")

  return parts.join(" · ")
}

function serverDescriptor(plugin: PluginInfo): string {
  if (plugin.source.type === "package") return plugin.source.target
  if (plugin.source.type === "local") return plugin.source.path
  return plugin.source.type
}

function compareRows(left: PluginRow, right: PluginRow): number {
  return scopeRank(left.scope) - scopeRank(right.scope) || left.id.localeCompare(right.id)
}

function scopeRank(scope: Scope): number {
  switch (scope) {
    case "global":
      return 0
    case "project":
      return 1
    case "external":
      return 2
    case "server":
      return 3
  }
}
