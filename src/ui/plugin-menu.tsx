import type { ConfigEntry } from "@opencode/client"
import { usePlugin } from "@opencode/plugin/tui"
import { existsSync } from "node:fs"
import { For, Show, createMemo, createSignal, onMount } from "solid-js"
import { mergeCachedIds } from "../cache.ts"
import { displayPath, globalConfigDir } from "../paths.ts"
import { buildRows } from "../rows.ts"
import type { Source } from "../sources.ts"
import type { PluginRow, RowStatus, Scope } from "../types.ts"
import { visibleWindow } from "../window.ts"

type Group = { scope: Scope; rows: PluginRow[] }
type Item =
  | { type: "header"; label: string }
  | { type: "row"; row: PluginRow }

export function PluginMenu(props: { onClose: () => void }) {
  const context = usePlugin()
  const [rows, setRows] = createSignal<PluginRow[]>([])
  const [sources, setSources] = createSignal<Source[]>([])
  const [unmatched, setUnmatched] = createSignal(0)
  const [selected, setSelected] = createSignal(0)
  const [error, setError] = createSignal<string>()
  const [loading, setLoading] = createSignal(true)
  const [idCache, updateIdCache] = context.storage.store<Record<string, string>>(
    "plugin-menu.ids",
    { initial: {} },
  )

  const location = () => context.location?.directory ?? process.cwd()
  const globalDir = () => globalConfigDir()
  const readOnly = () => !existsSync(location())
  const selectedRow = () => rows()[selected()]

  const base = () => context.theme.text.base
  const muted = () => context.theme.text.muted

  const load = async () => {
    setLoading(true)
    setError(undefined)
    try {
      const configs = await context.client.config.get(
        context.location ? { location: context.location } : undefined,
      )
      const pluginResult = await context.client.plugin.list(
        context.location ? { location: context.location } : undefined,
      )

      const merged = mergeCachedIds(idCache, pluginResult.data)
      void updateIdCache((draft) => {
        for (const key of Object.keys(draft)) delete draft[key]
        Object.assign(draft, merged)
      })

      const result = buildRows({
        configs: configs as ConfigEntry[],
        serverPlugins: pluginResult.data,
        cachedIds: merged,
        globalDir: globalDir(),
        location: location(),
        exists: existsSync,
      })

      setRows(result.rows)
      setSources(result.sources)
      setUnmatched(result.unmatchedControls.length)
      setSelected((current) => Math.max(0, Math.min(current, result.rows.length - 1)))
    } catch (caught) {
      setError(messageFor(caught))
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void load()
  })

  const groups = createMemo<Group[]>(() => {
    const order: Scope[] = ["global", "project", "external", "server"]
    return order
      .map((scope) => ({ scope, rows: rows().filter((row) => row.scope === scope) }))
      .filter((group) => group.rows.length > 0)
  })

  const items = createMemo<Item[]>(() => {
    const list: Item[] = []
    for (const group of groups()) {
      list.push({ type: "header", label: groupLabel(group.scope) })
      for (const row of group.rows) list.push({ type: "row", row })
    }
    return list
  })

  const selectedItem = createMemo(() => {
    const row = selectedRow()
    return items().findIndex((item) => item.type === "row" && item.row === row)
  })

  const windowed = createMemo(() => visibleWindow(items(), Math.max(0, selectedItem()), 14))

  const move = (delta: number) => {
    setSelected((current) => Math.max(0, Math.min(current + delta, rows().length - 1)))
  }

  const toast = (message: string) => {
    context.ui.toast.show({ title: "Plugin menu", message })
  }

  const toggle = () => {
    const row = selectedRow()
    if (!row) return
    toast("Toggle wiring comes next")
  }

  const toggleProject = () => {
    const row = selectedRow()
    if (!row) return
    toast("Toggle wiring comes next")
  }

  context.keymap.layer(() => ({
    mode: "global",
    commands: [
      { id: "plugin-menu.up", bind: "up,k", run: () => move(-1) },
      { id: "plugin-menu.down", bind: "down,j", run: () => move(1) },
      { id: "plugin-menu.toggle", bind: "space", run: toggle },
      { id: "plugin-menu.project", bind: "p", run: toggleProject },
      { id: "plugin-menu.refresh", bind: "r", run: () => void load() },
      { id: "plugin-menu.close", bind: "escape", run: () => props.onClose() },
    ],
  }))

  return (
    <box flexDirection="column" width="100%" height="100%" padding={1} gap={1}>
      <box flexDirection="column">
        <text fg={base()}>Plugin menu</text>
        <text fg={muted()}>
          {displayPath(location())} · {rows().length} plugins
        </text>
      </box>

      <Show when={readOnly()}>
        <text fg={muted()}>READ-ONLY: this location is not available locally.</text>
      </Show>

      <Show when={error()}>
        <text fg={base()}>Error: {error()}</text>
      </Show>

      <Show when={loading() && rows().length === 0}>
        <text fg={muted()}>Loading plugins…</text>
      </Show>

      <Show when={!loading() && !error() && rows().length === 0}>
        <text fg={muted()}>No non-builtin plugins found.</text>
      </Show>

      <For each={windowed().items}>
        {(item) =>
          item.type === "header" ? (
            <text fg={muted()}>{item.label}</text>
          ) : (
            <text fg={item.row === selectedRow() ? base() : muted()}>
              {item.row === selectedRow() ? "› " : "  "}
              {marker(item.row.status)} {item.row.id} · {item.row.scope} · {statusText(item.row)}
              {item.row.features.length > 0 ? ` · ${item.row.features.join("/")}` : ""}
            </text>
          )
        }
      </For>

      <Show when={selectedRow()}>
        <text fg={muted()}>{selectedRow()?.detail}</text>
      </Show>

      <box flexGrow={1} />

      <Show when={unmatched() > 0}>
        <text fg={muted()}>{unmatched()} unmatched control entries</text>
      </Show>

      <text fg={muted()}>↑↓ move · space toggle · p off in project · r refresh · esc close</text>
    </box>
  )
}

function groupLabel(scope: Scope): string {
  switch (scope) {
    case "global":
      return "Global"
    case "project":
      return "This project"
    case "external":
      return "External (read-only)"
    case "server":
      return "Server only (read-only)"
  }
}

function marker(status: RowStatus): string {
  switch (status.kind) {
    case "on":
      return "●"
    case "failed":
      return "!"
    case "off":
    case "off-in-project":
      return "○"
    case "shadowed":
      return "-"
    case "not-loaded":
      return "?"
    case "server-only":
      return "·"
  }
}

function statusText(row: PluginRow): string {
  switch (row.status.kind) {
    case "on":
      return row.status.reloadPending ? "on (reload pending)" : "on"
    case "failed":
      return "failed"
    case "off":
      return `off (${row.status.scope})`
    case "off-in-project":
      return "off in this project"
    case "shadowed":
      return `shadowed by ${row.status.by}`
    case "not-loaded":
      return "not loaded"
    case "server-only":
      return "server only"
  }
}

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
