# Plugin Menu — Design

## Intent

A terminal UI inside OpenCode for turning installed plugins on and off without
editing config files or uninstalling anything. The immediate use case is A/B
testing two plugin bundles that register conflicting skills (`superpowers` and
`pstack`), but the same control is useful for any plugin.

The manager lives in the terminal because that is where the user works. It is a
local TUI-only plugin, not a desktop GUI and not a separate app.

## Goals

- `/plugin-menu` opens a list of installed, non-builtin plugins.
- Each row shows the plugin's ID, source, scope, and effective state.
- Toggle a plugin at the scope where it is installed (global or project).
- For a globally installed plugin, offer "off in this project only" without
  changing the global config.
- Preserve JSONC comments, formatting, and unrelated config.
- Apply changes live through OpenCode's normal config reload.
- Never uninstall, install, or update a package.
- Be honest when a plugin is controlled by a file the manager may not edit.

## Non-goals

- Managing built-in plugins.
- Managing TUI-only plugins declared in `cli.json` (the manager itself is one).
- Editing system, managed, Console, or well-known configuration.
- Installing, removing, updating, or version-pinning packages. Use
  `opencode plugin add/remove/update` for that.
- Editing plugin options, MCP servers, skills, agents, providers, or models.
- A desktop GUI.
- Windows-specific path polish beyond best effort.

## Vocabulary

- **Plugin ID**: the ID OpenCode uses for control entries. It comes from the
  server plugin list for loaded or failed plugins, from an exact `-id` control
  entry, or from a small local ID cache built from earlier successful matches.
- **Declaration**: a `plugins` array entry that loads something, e.g.
  `"superpowers@git+https://..."`, `"./plugins/local"`, or
  `{ "package": "@acme/plugin", "options": {...} }`.
- **Control**: an entry that changes another entry's state, e.g. `"-acme"`,
  `"*"`, `"-opencode.provider.*"`, or a bare `"acme"` re-enable.
- **Scope**: `global`, `project`, or `external`.
  - `global`: a document under `~/.config/opencode` or
    `$XDG_CONFIG_HOME/opencode`, or a plugin directory discovered there.
  - `project`: a document under the current location's directory tree, or a
    plugin directory discovered there.
  - `external`: system config, Console-delivered config, well-known config, or
    any loaded document outside the two writable roots above.
- **Effective state**: what is true for the current location after applying all
  entries in OpenCode's precedence order.

## Authoritative data sources

The manager does not re-implement OpenCode config discovery. It asks the
connected server:

```ts
const configs = await context.client.config.get({ location })
const plugins = await context.client.plugin.list({ location })
```

`config.get` returns the loaded configuration documents and discovery
directories from lowest to highest priority. Each document has:
- `path` when it came from a file (absent for Console-delivered config),
- `info.plugins` for that document's own plugin entries.

Each directory entry has a `path`; its `plugins/` subdirectory is an
auto-discovery root.

This order is the source of truth for precedence. The manager reads the raw
files at document paths only to edit them with JSONC preservation. It never
walks the filesystem to guess which configs OpenCode loaded.

If either API call fails, the manager shows the error and does not guess. A
failed `plugin.list` leaves config-derived rows visible but all runtime states
unknown.

## Writable scope

A document or directory is writable only when all of these are true:

- Its path exists locally and is a regular file or directory.
- Its path is under the global config directory, or under the current
  location's directory tree.
- It is not a system/Console/well-known document.

Everything else is `external` and read-only. A Console document with no path is
always external and read-only.

When the TUI is connected to a remote server, its config paths generally do not
exist locally. The manager then shows a banner, lists rows as read-only, and
explains that local config editing is unavailable for a remote server. This is
the deliberate v1 behavior: local TUI, local config.

## Discovery and row model

Rows come from three sources:

1. **Declarations** in writable or external documents.
2. **Auto-discovered local plugins** under each directory entry's `plugins/`
   subdirectory.
3. **Server-only plugins** from `plugin.list` that have no matching declaration
   or discovery root (SDK, policy, or Console-delivered plugins).

Control entries are not rows. They decorate the row whose ID they match.

### Joining server entries to declarations

The server entry has `id`, `source.target` (package) or `source.path` (local),
`features`, and `state`, but no declaring file. Join in this order:

1. Exact `source.target` match against a declaration's package string.
2. Exact `source.path` match against a declaration's resolved local path.
3. Normalized package-name match (strip version, git suffix, and `@scope/`
   registry prefix only when unambiguous).
4. Cached ID for the same `source` key from a previous successful load.

A server entry can match declarations in more than one scope. Emit one row per
`(ID, scope)` pair. If several declarations resolve to the same ID and scope,
one row represents them and lists the extra sources in its detail line.

The server entry's runtime state attaches to the **highest-precedence**
declaration row. Lower-scope rows with the same ID render as
`shadowed by project` (or `shadowed by external`) and do not claim runtime
state. They remain togglable, because their config still matters when the
higher declaration is removed.

If a declaration has no ID after all four steps, the row is `not loaded` and
read-only: writing `"-<derived-name>"` could disable the wrong thing.

### ID cache

The manager keeps a small durable map in TUI storage:

```
source key (package target or absolute path) -> plugin ID
```

It is updated whenever `plugin.list` supplies a match. The cache is what lets a
disabled plugin keep its real ID and remain togglable after the server stops
listing it. The cache never overrides a live server ID; it is only a fallback.

### Unmatched controls

An exact or wildcard control with no matching task row is shown as a warning in
the footer/detail area, with its file and value. The manager does not create a
row for it and does not delete it automatically.

### Multiple declarations

One row per `(ID, scope)`. The detail line lists every declaration spec and
file. Toggling controls the ID, which necessarily affects all of them. This is
called out in the UI when more than one declaration exists.

## Effective state

For a given ID, scan every merged entry in order and track the last matching
event:

- A declaration matching the ID: `enabled = true`, reason `declaration`.
- A bare ID control matching the ID: `enabled = true`, reason `re-enable`.
- An exact `-<id>` control matching the ID: `enabled = false`, reason `exact`.
- A wildcard control matching the ID: `enabled = false`, reason `wildcard`.

Because documents arrive lowest to highest priority, later documents override
earlier ones. Within a document, array order decides.

The row's displayed state then combines this config scan with the server entry:

| Situation | Label |
| --- | --- |
| Server entry active | `on` |
| Server entry failed | `failed`, with error |
| No server entry, final config event off in global | `off (global)` |
| No server entry, final config event off in project | `off (project)` |
| No server entry, final config event off in external | `off (external)` |
| Global-only scan on, full scan off by project | `off in this project` |
| Global-only scan on, full scan off by project wildcard | `off in this project (wildcard)` |
| No server entry, final config event on | `not loaded` |
| Lower-scope row hidden by a higher declaration | `shadowed by project` / `shadowed by external` |
| Server entry with no writable declaration | `server (read-only)` |

`not loaded` is honest ambiguity: the config says on, but the server does not
list it. It can mean a policy block, a missing package, a load failure that has
not surfaced, or a reload still in flight. The manager does not claim it is off.

If the server still reports a plugin active while the config scan says off, the
row shows `on` with a `reload pending` hint. The next refresh resolves it.

## Toggle rules

The manager only edits exact `-<id>` control entries in writable documents. It
never edits declarations, options, wildcards, external documents, or other
plugins' entries.

### Target selection

- **Global off**: highest-precedence writable global document. If none exists,
  create `~/.config/opencode/opencode.jsonc`.
- **Project off**: highest-precedence writable project document. If none
  exists, ask for confirmation and create
  `<location>/.opencode/opencode.jsonc`.
- **Project override off** (for a global row): same project target.
- **On**: remove every exact `-<id>` from all writable documents in the
  relevant scope (global or project). This prevents a lower-precedence exact
  control from silently winning.
- **External target**: never write. Show which external file or Console source
  controls the state.

Appending to the highest-precedence writable document of a scope guarantees the
control beats every lower writable document in that scope. External documents
still outrank it; the UI reports that rather than pretending success.

### Actions

- **Global row, space**: toggle exact `-<id>` in the global scope.
- **Project row, space**: toggle exact `-<id>` in the project scope.
- **Global row, `p`**: toggle exact `-<id>` in the project scope as an
  override. This is "off in this project only".
- `p` is disabled when the global row is already off globally or externally,
  because turning a globally off plugin on for one project would require a
  bare-ID re-enable. That case is deliberately out of scope.
- If a wildcard still disables the plugin after an enable, the row stays `off`
  and names the wildcard. The manager does not rewrite wildcards.
- Duplicate exact entries are collapsed to none on enable.

## Config editing

- Read the file at the document path as UTF-8.
- Parse with `jsonc-parser`. If parsing reports errors, refuse the edit and show
  the error; never rewrite a broken file.
- Modify only the `plugins` array with `jsonc-parser`'s `modify`, using the
  file's detected indentation and line ending. Comments and unrelated keys are
  preserved.
- If `plugins` is missing, create it.
- Validate that the result is an array of strings and `{ package, options }`
  objects before writing.
- Write atomically: write a temporary file in the same directory, set the
  original file mode, then rename over the original.
- Keep the original file's trailing newline behavior.
- Re-read immediately before applying a change. If the file changed since the
  list was loaded, apply the change to the fresh content rather than overwriting
  someone else's edit.

There is no backup file. Atomic rename plus refusal to edit invalid JSONC is the
safety boundary. Two clients editing the same file at the same instant can still
lose a change; that limitation is documented.

## UI

- `/plugin-menu` and a palette command named "Plugin menu" open a full-screen
  plugin route.
- The route remembers the previous route (home or session) and returns there on
  Escape.
- Header: title, current location, server connection status, and whether the
  project config exists.
- A read-only banner appears for remote servers or when no writable scope is
  available.
- List grouped as `Global`, `This project`, `External`, and `Server only`.
- Row: state marker, ID, source (package target or local path), feature badges
  (`server`, `tui`, `rpc`, `gui`), and status text.
- Selected row is highlighted and shows the full path, all declaration specs,
  and any failure or wildcard reason on a detail line.
- Keys:
  - `↑`/`↓` or `j`/`k`: move.
  - `space`: toggle at the row's scope.
  - `p`: toggle "off in this project" for a global row.
  - `r`: refresh from the server and disk.
  - `esc`: close and return to the previous route.
- Footer hints mirror the keys and show the unmatched-control warning count.
- Empty state explains that no non-builtin plugins are installed.
- The visible list windows around the selection so it still works in a short
  terminal.

Toggles show an immediate toast and optimistically update the row. The manager
re-reads config immediately and asks the server for config and plugins again
after a short delay, because reload is asynchronous. A failed refresh leaves the
config-derived state in place and marks runtime state unknown.

## Loading and lifecycle

- The plugin lives in `~/.config/opencode/plugin-menu/` and is listed in
  `~/.config/opencode/cli.json` as `"./plugin-menu"`.
- It is TUI-only: no server part, no RPC, and no entry in `opencode.json(c)`.
  This keeps it out of the server plugin list, avoids duplicating the manager
  when the server reloads, and keeps the UI alive while the plugin config it
  just edited is reloaded.
- It uses `node:fs` directly. All work is local to the machine running the TUI.
- If the plugin cannot load, removing its `cli.json` entry is the escape hatch.

## Failure behavior

- Read, parse, validation, or write failure: show the error, leave the file
  untouched, and keep the previous list.
- Missing writable document: create it only for an explicit toggle, after
  confirmation for project configs.
- Unknown ID: the row is read-only.
- Wildcard control: the row can be turned off with an exact entry, but the UI
  never claims it is on while the wildcard still matches.
- External control: read-only and clearly labelled.
- Server unreachable: config-derived rows are still shown; runtime state is
  marked unknown.
- Concurrent edits: re-read before write; last atomic write wins. No lock file.

## Testing

Unit tests use Node's test runner with `tsx`, against fixture `Config.Entry[]`
and `plugin.list` responses:

- Precedence and last-event-wins with exact, wildcard, and bare controls.
- Global row with a project override -> `off in this project`.
- Global off plus project declaration -> separate rows with correct states.
- Wildcard project override -> `off in this project (wildcard)`.
- External control -> `off (external)` and read-only.
- Duplicate ID across scopes -> highest-precedence row gets runtime state,
  lower row is shadowed.
- Server entry with no declaration -> `server (read-only)`.
- Unknown declaration -> `not loaded` and read-only.
- ID cache fallback for a disabled plugin.
- Toggle off/on idempotence and duplicate removal.
- Comments, indentation, and trailing newline preserved.
- Missing `plugins` key created.
- Invalid JSONC refused with no write.
- Project override written to the expected file.
- New project config created with `$schema` and one control entry.
- Remote/unreadable paths -> read-only banner and no writes.

`tsc --noEmit` typechecks the plugin. Manual checks use a fixture project and a
temporary config directory; automated tests never toggle the user's real
`superpowers` entry.

## Constraints

- OpenCode V2 TUI APIs, verified against OpenCode 2.4.2.
- No network calls, credentials, or new services.
- No changes outside `~/.config/opencode/`, the current project's config
  directory, and the plugin's own directory.
- Do not modify this Rails repository.
- Only local files that the server reports as loaded config documents are
  edited. The manager does not invent config paths.

## Builder calls

- Use `config.get` / `plugin.list` as the authority for discovery, precedence,
  and runtime state instead of walking the filesystem.
- Use `jsonc-parser` rather than custom string surgery.
- Use a full-screen route rather than a dialog, for room and stable keyboard
  handling.
- Put the plugin outside the auto-discovered `plugins/` directory and load it
  explicitly from `cli.json`, to avoid double-loading and reload churn.
- Remote server, external documents, and TUI-only plugins are read-only or out
  of scope for v1.
- Show one row per `(ID, scope)`, with the highest-precedence declaration owning
  runtime state and lower rows explicitly shadowed.
- Keep a small durable source-key -> ID cache so disabled plugins remain
  togglable.
- Show unmatched controls as a warning, not as rows.
- Do not add bare-ID re-enables; wildcard control is reported, not rewritten.
