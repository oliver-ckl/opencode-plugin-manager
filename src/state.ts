import type { Control, Declaration, DocumentSource, LocalPlugin } from "./sources.ts"
import type { Scope } from "./types.ts"

export interface StateEvent {
  id: string
  kind: "declaration" | "exact-off" | "wildcard-off" | "bare-on"
  scope: Scope
  priority: number
  index: number
  source?: DocumentSource
  pattern?: string
}

export interface ConfigState {
  enabled: boolean
  reason: "declaration" | "re-enable" | "exact" | "wildcard"
  scope: Scope
  source?: DocumentSource
  pattern?: string
}

export function buildStateEvents(
  declarations: readonly Declaration[],
  controls: readonly Control[],
  localPlugins: readonly LocalPlugin[] = [],
): StateEvent[] {
  const events: StateEvent[] = []

  for (const declaration of declarations) {
    if (!declaration.id) continue
    events.push({
      id: declaration.id,
      kind: "declaration",
      scope: declaration.scope,
      priority: declaration.source.priority,
      index: declaration.index,
      source: declaration.source,
    })
  }

  for (const plugin of localPlugins) {
    if (!plugin.id) continue
    events.push({
      id: plugin.id,
      kind: "declaration",
      scope: plugin.scope,
      priority: plugin.priority,
      index: -1,
    })
  }

  for (const control of controls) {
    events.push({
      id: control.kind === "bare-on" ? control.value : control.pattern,
      kind: control.kind,
      scope: control.source.scope,
      priority: control.source.priority,
      index: control.index,
      source: control.source,
      ...(control.kind === "wildcard-off" ? { pattern: control.pattern } : {}),
    })
  }

  return events.sort(compareEvents)
}

export function scanState(id: string, events: readonly StateEvent[]): ConfigState {
  const sorted = [...events].sort(compareEvents)
  let last: StateEvent | undefined

  for (const event of sorted) {
    if (!matches(id, event)) continue
    last = event
  }

  if (!last) {
    return { enabled: false, reason: "exact", scope: "external" }
  }

  const base = {
    enabled: last.kind === "declaration" || last.kind === "bare-on",
    scope: last.scope,
    ...(last.source ? { source: last.source } : {}),
    ...(last.pattern ? { pattern: last.pattern } : {}),
  }

  switch (last.kind) {
    case "declaration":
      return { ...base, reason: "declaration" }
    case "bare-on":
      return { ...base, reason: "re-enable" }
    case "exact-off":
      return { ...base, reason: "exact" }
    case "wildcard-off":
      return { ...base, reason: "wildcard" }
  }
}

export function scanGlobalState(id: string, events: readonly StateEvent[]): ConfigState {
  return scanState(
    id,
    events.filter((event) => event.scope !== "project"),
  )
}

function matches(id: string, event: StateEvent): boolean {
  if (event.kind === "wildcard-off") {
    return matchesPattern(event.pattern ?? "", id)
  }
  return event.id === id
}

export function matchesPattern(pattern: string, value: string): boolean {
  if (!/[*?]/.test(pattern)) return pattern === value
  const expression = pattern
    .split("")
    .map((character) => {
      if (character === "*") return ".*"
      if (character === "?") return "."
      return character.replace(/[.+^${}()|[\]\\]/g, "\\$&")
    })
    .join("")
  return new RegExp(`^${expression}$`).test(value)
}

function compareEvents(left: StateEvent, right: StateEvent): number {
  return left.priority - right.priority || left.index - right.index
}
