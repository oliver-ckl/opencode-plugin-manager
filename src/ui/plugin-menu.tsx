import { usePlugin } from "@opencode/plugin/tui"
import { existsSync } from "node:fs"
import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { disablePlugin, enablePlugin } from "../actions.ts"
import { mergeCachedIds } from "../cache.ts"
import { loadPluginData } from "../load.ts"
import { displayPath, globalConfigDir, isWritableFile } from "../paths.ts"
import { buildRows } from "../rows.ts"
import { isLocalServer } from "../server.ts"
import type { Control, Source } from "../sources.ts"
import { defaultConfigPath } from "../targets.ts"
import type { PluginRow, RowStatus, Scope } from "../types.ts"
import { visibleWindow } from "../window.ts"

type Group = { scope: Scope; rows: PluginRow[] }
type Item =
  | { type: "header"; label: string }
  | { type: "row"; row: PluginRow }

export function PluginMenu() {
  const context = usePlugin()
  const [rows, setRows] = createSignal<PluginRow[]>([])
  const [sources, setSources] = createSignal<Source[]>([])
  const [unmatched, setUnmatched] = createSignal<Control[]>([])
  const [selected, setSelected] = createSignal(0)
  const [error, setError] = createSignal<string>()
  const [loading, setLoading] = createSignal(true)
  const [serverLocal, setServerLocal] = createSignal(false)
  const [serverError, setServerError] = createSignal<string>()
  const [idCache, updateIdCache] = context.storage.store<Record<string, string>>(
    "plugin-menu.ids",
    { initial: {} },
  )

  const location = () => context.location?.directory ?? process.cwd()
  const globalDir = () => globalConfigDir()
  const readOnly = () => !serverLocal() || !existsSync(location())
  const selectedRow = () => rows()[selected()]

  const base = () => context.theme.text.base
  const muted = () => context.theme.text.muted

  const load = async () => {
    setLoading(true)
    setError(undefined)
    try {
      try {
        const info = await context.client.server.info()
        setServerLocal(isLocalServer(info))
        setServerError(undefined)
      } catch (caught) {
        setServerLocal(false)
        setServerError(messageFor(caught))
      }

      const snapshot = await loadPluginData({
        getConfigs: () =>
          context.client.config.get(
            context.location ? { location: context.location } : undefined,
          ),
        getPlugins: () =>
          context.client.plugin.list(
            context.location ? { location: context.location } : undefined,
          ),
      })

      const merged = mergeCachedIds(idCache, snapshot.serverPlugins)
      void updateIdCache((draft) => {
        for (const key of Object.keys(draft)) delete draft[key]
        Object.assign(draft, merged)
      })

      const result = buildRows({
        configs: snapshot.configs,
        serverPlugins: snapshot.serverPlugins,
        cachedIds: merged,
        globalDir: globalDir(),
        location: location(),
        exists: existsSync,
        writable: isWritableFile,
      })

      setRows(result.rows)
      setSources(result.sources)
      setUnmatched(result.unmatchedControls)
      setSelected((current) => Math.max(0, Math.min(current, result.rows.length - 1)))
      if (snapshot.runtimeError) {
        setError(`Runtime state unavailable: ${snapshot.runtimeError}`)
      }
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

  let refreshTimer: ReturnType<typeof setTimeout> | undefined

  const scheduleRefresh = (after?: () => void) => {
    if (refreshTimer) clearTimeout(refreshTimer)
    refreshTimer = setTimeout(async () => {
      await load()
      after?.()
    }, 750)
  }

  onCleanup(() => {
    if (refreshTimer) clearTimeout(refreshTimer)
  })

  const confirmCreate = async () => {
    const file = defaultConfigPath("project", location(), globalDir())
    return (
      (await context.ui.dialog.confirm({
        title: "Create project config?",
        message: `Create ${file}?`,
        label: { confirm: "Create", cancel: "Cancel" },
      })) === true
    )
  }

  const toggle = async () => {
    const row = selectedRow()
    if (!row) return
    if (readOnly()) {
      toast("Read-only: this location is not available locally.")
      return
    }
    const scope = row.scope
    if ((scope !== "global" && scope !== "project") || !row.canToggleScope) {
      toast("This plugin is read-only here.")
      return
    }

    const result = row.configEnabled
      ? await disablePlugin({
          id: row.id,
          scope,
          sources: sources(),
          location: location(),
          globalDir: globalDir(),
          confirmCreate,
        })
      : await enablePlugin({ id: row.id, scope, sources: sources() })

    if (!result.ok) {
      if (result.error !== "Cancelled.") toast(result.error)
      return
    }

    toast("Updating…")
    await load()
    scheduleRefresh(() => {
      const refreshed = rows().find((entry) => entry.id === row.id && entry.scope === row.scope)
      if (refreshed) toast(toggleMessage(refreshed))
    })
  }

  const toggleProject = async () => {
    const row = selectedRow()
    if (!row) return
    if (readOnly()) {
      toast("Read-only: this location is not available locally.")
      return
    }
    if (!row.canToggleProject) {
      toast("No project override is available for this plugin.")
      return
    }

    const result = row.projectOverride
      ? await enablePlugin({ id: row.id, scope: "project", sources: sources() })
      : await disablePlugin({
          id: row.id,
          scope: "project",
          sources: sources(),
          location: location(),
          globalDir: globalDir(),
          confirmCreate,
        })

    if (!result.ok) {
      if (result.error !== "Cancelled.") toast(result.error)
      return
    }

    toast("Updating…")
    await load()
    scheduleRefresh(() => {
      const refreshed = rows().find((entry) => entry.id === row.id && entry.scope === row.scope)
      if (refreshed) toast(toggleMessage(refreshed))
    })
  }

  context.keymap.layer(() => ({
    mode: "global",
    commands: [
      { id: "plugin-menu.up", bind: "up,k", run: () => move(-1) },
      { id: "plugin-menu.down", bind: "down,j", run: () => move(1) },
      { id: "plugin-menu.toggle", bind: "space", run: toggle },
      { id: "plugin-menu.project", bind: "p", run: toggleProject },
      { id: "plugin-menu.refresh", bind: "r", run: () => void load() },
    ],
  }))

  return (
    <box
      flexDirection="column"
      width="100%"
      padding={1}
      gap={1}
      backgroundColor={context.theme.background.base}
    >
      <box flexDirection="column">
        <text fg={base()} wrapMode="none">
          Plugin menu
        </text>
        <text fg={muted()} wrapMode="none">
          {displayPath(location())} · {rows().length} plugins
        </text>
      </box>

      <Show when={readOnly()}>
        <text fg={muted()} wrapMode="none">
          {serverLocal()
            ? "READ-ONLY: this location is not available locally."
            : "READ-ONLY: connected to a remote server or server identity is unavailable."}
        </text>
      </Show>

      <Show when={serverError()}>
        <text fg={muted()} wrapMode="none">
          Server identity check failed: {serverError()}
        </text>
      </Show>

      <Show when={error()}>
        <text fg={base()} wrapMode="none">
          Error: {error()}
        </text>
      </Show>

      <Show when={loading() && rows().length === 0}>
        <text fg={muted()} wrapMode="none">
          Loading plugins…
        </text>
      </Show>

      <Show when={!loading() && !error() && rows().length === 0}>
        <text fg={muted()} wrapMode="none">
          No non-builtin plugins found.
        </text>
      </Show>

      <For each={windowed().items}>
        {(item) =>
          item.type === "header" ? (
            <text fg={muted()} wrapMode="none">
              {item.label}
            </text>
          ) : (
            <text
              fg={item.row === selectedRow() ? base() : muted()}
              wrapMode="none"
            >
              {item.row === selectedRow() ? "› " : "  "}
              {marker(item.row.status)} {item.row.id} · {item.row.scope} · {statusText(item.row)}
              {item.row.features.length > 0 ? ` · ${item.row.features.join("/")}` : ""}
            </text>
          )
        }
      </For>

      <Show when={selectedRow()}>
        <text fg={muted()} wrapMode="char">
          {selectedRow()?.detail}
        </text>
      </Show>

      <Show when={unmatched().length > 0}>
        <For each={unmatched().slice(0, 3)}>
          {(control) => (
            <text fg={muted()} wrapMode="none">
              Unmatched: {control.value} ({control.source.path ?? "console"})
            </text>
          )}
        </For>
        <Show when={unmatched().length > 3}>
          <text fg={muted()} wrapMode="none">
            …and {unmatched().length - 3} more
          </text>
        </Show>
      </Show>

      <text fg={muted()} wrapMode="none">
        ↑↓ move · space toggle · p off in project
      </text>
      <text fg={muted()} wrapMode="none">
        r refresh · esc close
      </text>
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
      if (!row.status.reloadPending) return "on"
      if (row.status.pending?.scope === "project") {
        return row.status.pending.reason === "wildcard"
          ? `on (off in project by wildcard ${row.status.pending.pattern}, reload pending)`
          : "on (off in project, reload pending)"
      }
      return row.status.pending?.reason === "wildcard"
        ? `on (off by wildcard ${row.status.pending.pattern}, reload pending)`
        : "on (config off, reload pending)"
    case "failed":
      return "failed"
    case "off":
      return `off (${row.status.scope})`
    case "off-in-project":
      return row.status.reason === "wildcard"
        ? `off in this project (wildcard ${row.status.pattern})`
        : "off in this project"
    case "shadowed":
      return `shadowed by ${row.status.by}`
    case "not-loaded":
      return "not loaded"
    case "server-only":
      return "server only"
  }
}

function toggleMessage(row: PluginRow): string {
  switch (row.status.kind) {
    case "on":
      if (row.status.reloadPending && row.status.pending) {
        const pending = row.status.pending
        if (pending.scope === "project") {
          return pending.reason === "wildcard"
            ? `${row.id} still off in this project (${pending.pattern}); reload pending`
            : `${row.id} off in this project; reload pending`
        }
        return pending.reason === "wildcard"
          ? `${row.id} still off (${pending.pattern}); reload pending`
          : `${row.id} off; reload pending`
      }
      return `${row.id} on`
    case "off":
      if (row.status.reason === "wildcard") {
        return `${row.id} still off (${row.status.pattern})`
      }
      if (row.status.scope === "external") {
        return `${row.id} is controlled by ${row.status.source?.path ?? "external config"}`
      }
      return `${row.id} off (${row.status.scope})`
    case "off-in-project":
      return row.status.reason === "wildcard"
        ? `${row.id} still off in this project (${row.status.pattern})`
        : `${row.id} off in this project`
    case "failed":
      return `${row.id} failed`
    case "not-loaded":
      return `${row.id} not loaded`
    case "shadowed":
      return `${row.id} shadowed by ${row.status.by}`
    case "server-only":
      return `${row.id} is server-only`
  }
}

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
