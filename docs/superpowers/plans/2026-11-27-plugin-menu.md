# Plugin Menu Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local OpenCode TUI plugin that lists installed plugins and toggles them on/off globally or per project without editing config by hand.

**Architecture:** A TUI-only TypeScript plugin loaded from `~/.config/opencode/cli.json`. It reads the loaded config documents and runtime plugin state from the connected OpenCode server (`config.get` and `plugin.list`), computes effective per-scope state, and edits only the `plugins` arrays of writable documents with JSONC-preserving atomic writes. A full-screen route renders the list; a slash/palette command opens it.

**Tech Stack:** TypeScript, SolidJS via `@opentui/solid`, `@opencode/plugin/tui`, `jsonc-parser`, Node test runner with `tsx`, pnpm.

**Spec:** `docs/design.md`

## Global Constraints

- Plugin lives in `~/.config/opencode/plugin-menu/`; no server part, no RPC, no network.
- Only local documents returned by the server's `config.get` may be edited.
- `external` scope, Console documents without a path, and remote/unreadable paths are read-only.
- Only exact `-<id>` control entries are written. Never edit declarations, options, wildcards, or other plugins.
- JSONC only. Refuse to edit a file that does not parse.
- Preserve comments, formatting, and trailing newlines; write atomically.
- One row per `(ID, scope)`. The highest-precedence declaration owns runtime state; lower rows are labelled shadowed.
- Toggling a global plugin "off in this project" writes an exact control to a project document only.
- OpenCode V2 APIs, verified against OpenCode 2.4.2.
- Do not modify the Rails repository at `/Users/olivercheng/Desktop/spacious-rails`.

## Review Focus

1. A config file with comments or trailing commas must survive add/remove unchanged except for the intended entry.
2. A plugin disabled by a wildcard must not be reported as enabled after the user removes an exact control.
3. Remote, Console, system, or unreadable config paths must never be written.
4. The same ID declared globally and in the project must produce two rows with the correct effective state and each toggle must edit the right scope.
5. Creating a missing project config must require confirmation and must not happen on cancel.

---

## File Structure

```
~/.config/opencode/plugin-menu/
├── package.json                 # deps, test and typecheck scripts
├── tsconfig.json                # strict, noEmit, @opentui/solid JSX
├── .gitignore                   # node_modules, logs
├── README.md                    # install, usage, limitations
├── docs/design.md               # approved spec (exists)
├── docs/superpowers/plans/2026-11-27-plugin-menu.md
├── src/types.ts                 # Scope, Source, Declaration, Control, PluginRow, RowStatus
├── src/paths.ts                 # global dir, path classification, display path
├── src/sources.ts               # ConfigEntry[] -> Source[], declarations, controls, local plugins
├── src/match.ts                 # declaration -> server plugin ID, package normalization
├── src/cache.ts                 # source-key -> ID cache merge
├── src/state.ts                 # ordered events, effective config state
├── src/rows.ts                  # join sources + runtime state into rows
├── src/targets.ts               # writable documents, default config paths
├── src/config-edit.ts           # JSONC add/remove/create + atomic write
├── src/actions.ts               # enable/disable orchestration + confirm
├── src/window.ts                # visible slice around selection
├── src/tui.tsx                  # plugin entry, command, route
├── src/ui/plugin-menu.tsx       # full-screen list and keys
└── test/
    ├── fixtures.ts              # ConfigEntry and PluginInfo builders
    ├── paths.test.ts
    ├── sources.test.ts
    ├── match.test.ts
    ├── state.test.ts
    ├── rows.test.ts
    ├── config-edit.test.ts
    ├── actions.test.ts
    └── window.test.ts
```

---

### Task 1: Scaffold, path rules, and first test cycle

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`, `README.md`
- Create: `src/types.ts`, `src/paths.ts`
- Test: `test/paths.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type Scope = "global" | "project" | "external" | "server"`
  - `globalConfigDir(env?: NodeJS.ProcessEnv, home?: string): string`
  - `classifyPath(path: string, globalDir: string, location: string): Scope`
  - `isWritablePath(path: string, scope: Scope, exists: (path: string) => boolean): boolean`
  - `projectConfigPath(location: string): string`
  - `globalConfigPath(globalDir: string): string`
  - `displayPath(path: string, home?: string): string`

- [ ] **Step 1: Create the project scaffold**

`package.json`:

```json
{
  "name": "opencode-plugin-menu",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@11.7.0",
  "scripts": {
    "test": "tsx --test test/*.test.ts",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@opencode/plugin": "^2.3.2",
    "jsonc-parser": "^3.3.1"
  },
  "peerDependencies": {
    "@opentui/core": ">=0.9.2",
    "@opentui/solid": ">=0.9.2",
    "solid-js": ">=1.9.0"
  },
  "devDependencies": {
    "@opencode/client": "^2.3.2",
    "@opentui/core": "^0.9.2",
    "@opentui/solid": "^0.9.2",
    "@types/node": "^24.0.0",
    "solid-js": "^1.9.0",
    "tsx": "^4.20.0",
    "typescript": "^5.9.0"
  }
}
```

`tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "preserve",
    "jsxImportSource": "@opentui/solid",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "allowImportingTsExtensions": true,
    "types": ["node"]
  },
  "include": ["src", "test"]
}
```

`.gitignore`: `node_modules`, `*.log`.

`README.md`: one paragraph describing the plugin and linking `docs/design.md`.

- [ ] **Step 2: Write the failing path tests**

`test/paths.test.ts`:

```ts
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  classifyPath,
  displayPath,
  globalConfigDir,
  globalConfigPath,
  isWritablePath,
  projectConfigPath,
} from "../src/paths.ts"

const globalDir = "/home/me/.config/opencode"
const location = "/home/me/proj"

test("classifies global, project, and external paths", () => {
  assert.equal(classifyPath(`${globalDir}/opencode.jsonc`, globalDir, location), "global")
  assert.equal(classifyPath(`${location}/.opencode/opencode.jsonc`, globalDir, location), "project")
  assert.equal(classifyPath("/Library/Application Support/opencode/opencode.json", globalDir, location), "external")
})

test("only existing non-external paths are writable", () => {
  assert.equal(isWritablePath(`${location}/opencode.jsonc`, "project", () => true), true)
  assert.equal(isWritablePath(`${location}/opencode.jsonc`, "project", () => false), false)
  assert.equal(isWritablePath("/etc/opencode/opencode.json", "external", () => true), false)
})

test("global dir honours XDG_CONFIG_HOME and home fallback", () => {
  assert.equal(globalConfigDir({ XDG_CONFIG_HOME: "/x" }, "/home/me"), "/x/opencode")
  assert.equal(globalConfigDir({}, "/home/me"), "/home/me/.config/opencode")
})

test("default config paths are deterministic", () => {
  assert.equal(globalConfigPath(globalDir), `${globalDir}/opencode.jsonc`)
  assert.equal(projectConfigPath(location), `${location}/.opencode/opencode.jsonc`)
})

test("displayPath abbreviates home", () => {
  assert.equal(displayPath("/home/me/proj/file", "/home/me"), "~/proj/file")
})
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `pnpm test`
Expected: FAIL because `../src/paths.ts` does not exist.

- [ ] **Step 4: Implement `src/types.ts` and `src/paths.ts`**

Use `node:path` `join`, `relative`, `isAbsolute` and `node:os` `homedir`. `classifyPath` returns `global` when the path is inside `globalDir`, `project` when inside `location`, and `external` otherwise. `isWritablePath` returns false for `external`/`server`, otherwise delegates to `exists`. Normalize paths with `resolve` before comparing.

- [ ] **Step 5: Install dependencies and run the checks**

Run: `pnpm install`
Run: `pnpm test`
Expected: all path tests PASS.
Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 6: Initialize git and commit**

```bash
git init
git add package.json pnpm-lock.yaml tsconfig.json .gitignore README.md src/types.ts src/paths.ts test/paths.test.ts docs/design.md docs/superpowers/plans/2026-11-27-plugin-menu.md
git commit -m "chore: scaffold plugin menu and path rules"
```

---

### Task 2: Config sources, declarations, controls, and local plugin discovery

**Files:**
- Create: `src/sources.ts`
- Test: `test/fixtures.ts`, `test/sources.test.ts`

**Interfaces:**
- Consumes: `Scope` from `src/types.ts`, `classifyPath`/`isWritablePath` from `src/paths.ts`.
- Produces:
  - `interface DocumentSource { kind: "document"; path?: string; scope: Scope; writable: boolean; entries: PluginEntry[]; priority: number }`
  - `interface DirectorySource { kind: "directory"; path: string; scope: Scope; priority: number }`
  - `type Source = DocumentSource | DirectorySource`
  - `interface Declaration { spec: string; raw: PluginEntry; source: DocumentSource; index: number; kind: "package" | "local"; scope: Scope; writable: boolean; resolvedPath?: string; id?: string }`
  - `interface Control { value: string; kind: "exact-off" | "wildcard-off" | "bare-on"; source: DocumentSource; index: number; pattern: string }`
  - `interface LocalPlugin { path: string; scope: Scope; priority: number; id?: string }`
  - `buildSources(entries: readonly ConfigEntry[], ctx: { globalDir: string; location: string; exists: (path: string) => boolean }): Source[]`
  - `parsePluginEntries(sources: readonly Source[], knownIds: ReadonlySet<string>): { declarations: Declaration[]; controls: Control[] }`
  - `scanLocalPlugins(sources: readonly Source[]): LocalPlugin[]`

- [ ] **Step 1: Write fixtures and failing source tests**

`test/fixtures.ts` exports:

```ts
export function document(path: string | undefined, plugins: Array<string | { package: string; options?: Record<string, unknown> }> = []): ConfigEntry
export function directory(path: string): ConfigEntry
export function serverPlugin(id: string, target: string, status?: "active" | "failed"): PluginInfo
```

`test/sources.test.ts` asserts:

```ts
test("documents and directories keep server order and scope", () => {
  const sources = buildSources([
    document("/home/me/.config/opencode/opencode.jsonc", ["superpowers"]),
    document("/home/me/proj/.opencode/opencode.jsonc", ["-superpowers"]),
    directory("/home/me/proj/.opencode"),
  ], { globalDir, location, exists: () => true })
  assert.deepEqual(sources.map((s) => [s.kind, s.scope]), [
    ["document", "global"],
    ["document", "project"],
    ["directory", "project"],
  ])
})

test("console documents are external and unwritable", () => {
  const [source] = buildSources([document(undefined, ["pstack"])], { ... })
  assert.equal(source.scope, "external")
  assert.equal(source.kind === "document" && source.writable, false)
})

test("declarations and controls are separated", () => {
  const sources = buildSources([document(globalPath, [
    "superpowers@git+https://example.com/superpowers.git",
    "-superpowers",
    "*",
    "-opencode.provider.*",
    { package: "@acme/plugin", options: { strict: true } },
  ])], { ... })
  const { declarations, controls } = parsePluginEntries(sources, new Set(["superpowers"]))
  assert.equal(declarations.length, 2)
  assert.deepEqual(controls.map((c) => c.kind), ["exact-off", "wildcard-off", "wildcard-off"])
})

test("a bare known id after its declaration is a re-enable", () => {
  const sources = buildSources([document(globalPath, ["acme", "-acme", "acme"])], { ... })
  const { declarations, controls } = parsePluginEntries(sources, new Set(["acme"]))
  assert.equal(declarations.length, 1)
  assert.deepEqual(controls.map((c) => [c.value, c.kind]), [["-acme", "exact-off"], ["acme", "bare-on"]])
})

test("relative local declarations resolve against the config directory", () => {
  const sources = buildSources([document("/home/me/proj/opencode.jsonc", ["./plugins/acme"])], { ... })
  const { declarations } = parsePluginEntries(sources, new Set())
  assert.equal(declarations[0].resolvedPath, "/home/me/proj/plugins/acme")
})

test("local plugin files and package dirs are discovered", () => {
  // mkdtemp under os.tmpdir; create plugins/a.ts, plugins/b.js, plugins/c/package.json, plugins/d/readme.md
  const found = scanLocalPlugins([directory(tempDir)])
  assert.deepEqual(found.map((p) => basename(p.path)).sort(), ["a.ts", "b.js", "c"])
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test test/sources.test.ts`
Expected: FAIL because `buildSources` is not defined.

- [ ] **Step 3: Implement `src/sources.ts`**

Rules:
- Document `entries` = `info.plugins ?? []`.
- One ordered pass. A string starting with `-` is a control. A string containing `*` (and not path-like) is a control. A path-like string (`./`, `../`, `/`, `~/`, `file://`) or an object is a declaration. Every other string is a declaration unless it matches `knownIds` and its normalized form already appeared in an earlier declaration, in which case it is a `bare-on` control.
- Local declarations get `resolvedPath`: strip `file://`, resolve relative paths against the directory of `source.path`, leave absolute paths as-is. Documents without a path cannot resolve relative paths.
- `scanLocalPlugins` lists immediate children of `<directory>/plugins`; `.ts`/`.js` files count, directories with `package.json` count. Missing directory is not an error.
- `priority` is the entry's index in `config.get`.

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm test test/sources.test.ts`
Expected: PASS.
Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/types.ts src/sources.ts test/fixtures.ts test/sources.test.ts
git commit -m "feat: discover config sources and plugin entries"
```

---

### Task 3: Resolve declaration IDs and keep an ID cache

**Files:**
- Create: `src/match.ts`, `src/cache.ts`
- Test: `test/match.test.ts`

**Interfaces:**
- Consumes: `Declaration` from `src/sources.ts`, `PluginInfo` from `@opencode/client`.
- Produces:
  - `normalizePackageSpec(spec: string): string`
  - `sourceKey(declaration: Declaration): string`
  - `resolveDeclarationIds(declarations: Declaration[], serverPlugins: readonly PluginInfo[], cachedIds: Readonly<Record<string, string>>): void`
  - `mergeCachedIds(cached: Readonly<Record<string, string>>, serverPlugins: readonly PluginInfo[]): Record<string, string>`

- [ ] **Step 1: Write failing matching tests**

```ts
test("normalizes package specs", () => {
  assert.equal(normalizePackageSpec("superpowers@git+https://github.com/obra/superpowers.git"), "superpowers")
  assert.equal(normalizePackageSpec("@acme/plugin@1.2.3"), "@acme/plugin")
  assert.equal(normalizePackageSpec("opencode-acme-plugin"), "opencode-acme-plugin")
})

test("matches declarations by target, path, normalized name, then cache", () => {
  const decl = declaration({ spec: "superpowers@git+https://example.com/superpowers.git", scope: "global" })
  resolveDeclarationIds([decl], [serverPlugin("superpowers", decl.spec)], {})
  assert.equal(decl.id, "superpowers")

  const local = declaration({ spec: "/p/plugins/acme", kind: "local" })
  resolveDeclarationIds([local], [{ id: "acme", source: { type: "local", path: "/p/plugins/acme" }, features: { server: true }, state: { status: "active" } }], {})
  assert.equal(local.id, "acme")

  const cached = declaration({ spec: "unknown-package@1", scope: "global" })
  resolveDeclarationIds([cached], [], { [`package:unknown-package@1`]: "unknown" })
  assert.equal(cached.id, "unknown")
})

test("live server IDs win over cached IDs", () => {
  assert.deepEqual(mergeCachedIds({ "package:acme@1": "old" }, [serverPlugin("new", "acme@1")]), { "package:acme@1": "new" })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test test/match.test.ts`
Expected: FAIL because `normalizePackageSpec` is not defined.

- [ ] **Step 3: Implement `src/match.ts` and `src/cache.ts`**

`normalizePackageSpec` strips npm versions, git suffixes, and `github:` prefixes. Keep scoped names intact. `sourceKey` is `package:<spec>` or `path:<resolvedPath>` (falling back to `spec` only when no path can be resolved). `resolveDeclarationIds` mutates declarations in place only when it finds a match. `mergeCachedIds` copies the cache and overwrites with live `source.target`/`source.path` -> `id` entries.

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm test test/match.test.ts`
Expected: PASS.
Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/match.ts src/cache.ts test/match.test.ts
git commit -m "feat: resolve plugin ids and cache source matches"
```

---

### Task 4: Effective config-state scan

**Files:**
- Create: `src/state.ts`
- Test: `test/state.test.ts`

**Interfaces:**
- Consumes: `Declaration`, `Control`, `DocumentSource` from `src/sources.ts`.
- Produces:
  - `interface StateEvent { id: string; kind: "declaration" | "exact-off" | "wildcard-off" | "bare-on"; scope: Scope; priority: number; index: number; source?: DocumentSource; pattern?: string }`
  - `buildStateEvents(declarations: readonly Declaration[], controls: readonly Control[], localPlugins: readonly LocalPlugin[]): StateEvent[]`
  - `scanState(id: string, events: readonly StateEvent[]): { enabled: boolean; reason: "declaration" | "re-enable" | "exact" | "wildcard"; scope: Scope; source?: DocumentSource; pattern?: string }`
  - `scanGlobalState(id: string, events: readonly StateEvent[]): ReturnType<typeof scanState>`

- [ ] **Step 1: Write failing state tests**

Add helpers to `test/fixtures.ts`:

```ts
export function declarationAt(priority: number, spec: string, scope: Scope = "global"): Declaration
export function controlAt(priority: number, scope: Scope, value: string): Control
```

```ts
test("later documents and later array entries win", () => {
  const events = buildStateEvents([declarationAt(0, "acme")], [controlAt(1, "project", "-acme"), controlAt(2, "project", "acme")])
  assert.equal(scanState("acme", events).enabled, true)
})

test("exact and wildcard controls disable", () => {
  assert.equal(scanState("acme", buildStateEvents([declarationAt(0, "acme")], [controlAt(1, "global", "-acme")])).reason, "exact")
  assert.equal(scanState("acme", buildStateEvents([declarationAt(0, "acme")], [controlAt(1, "global", "*")])).reason, "wildcard")
  assert.equal(scanState("opencode.provider.openai", buildStateEvents([declarationAt(0, "opencode.provider.openai")], [controlAt(1, "global", "-opencode.provider.*")])).enabled, false)
})

test("global scan ignores project controls", () => {
  const events = buildStateEvents([declarationAt(0, "acme")], [controlAt(1, "project", "-acme")])
  assert.equal(scanState("acme", events).enabled, false)
  assert.equal(scanGlobalState("acme", events).enabled, true)
})

test("local plugin discovery acts as a declaration at priority zero", () => {
  const events = buildStateEvents([], [controlAt(1, "global", "-acme")], [{ path: "/p/acme", scope: "global", priority: 0, id: "acme" }])
  assert.equal(scanState("acme", events).enabled, false)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test test/state.test.ts`
Expected: FAIL because `buildStateEvents` is not defined.

- [ ] **Step 3: Implement `src/state.ts`**

Sort events by `priority`, then `index`. Local plugin events use `priority` and `index = -1`. A control's event ID is its value without the leading `-` for off controls, or the value itself for `bare-on`. `scanState` returns the last matching event. Wildcard matching is whole-value: `*` matches zero or more characters, `?` matches one; a pattern ending in `.*` matches the prefix. `scanGlobalState` filters out events whose `scope` is `project`.

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm test test/state.test.ts`
Expected: PASS.
Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/state.ts test/state.test.ts
git commit -m "feat: compute effective plugin config state"
```

---

### Task 5: Join runtime state into plugin rows

**Files:**
- Create: `src/rows.ts`
- Test: `test/rows.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 2–4, plus `PluginInfo`.
- Produces:
  - `type RowStatus` and `interface PluginRow` in `src/types.ts`
  - `buildRows(input: { configs: readonly ConfigEntry[]; serverPlugins: readonly PluginInfo[]; cachedIds: Readonly<Record<string, string>>; globalDir: string; location: string; exists: (path: string) => boolean }): { rows: PluginRow[]; sources: Source[]; unmatchedControls: Control[] }`

`PluginRow` must include `id`, `scope`, `declarations`, `localPath?`, `server?`, `status`, `features`, `configEnabled`, `globalConfigEnabled`, `projectOverride`, `canToggleScope`, `canToggleProject`, and `detail`.

```ts
export type RowStatus =
  | { kind: "on"; reloadPending: boolean }
  | { kind: "failed"; error: string }
  | { kind: "off"; scope: Scope; reason: "exact" | "wildcard"; source?: DocumentSource; pattern?: string }
  | { kind: "off-in-project"; reason: "exact" | "wildcard"; source?: DocumentSource; pattern?: string }
  | { kind: "shadowed"; by: Scope }
  | { kind: "not-loaded" }
  | { kind: "server-only" }
```

- [ ] **Step 1: Write failing row tests**

Use this table as the source of assertions. Each row is one `test(...)`.

| Fixture | Expected |
| --- | --- |
| server active, global declaration | one row, `status.kind === "on"`, `scope === "global"`, `configEnabled === true` |
| server failed with error `"boom"` | `status.kind === "failed"`, `status.error === "boom"` |
| global `-acme` | `status.kind === "off"`, `status.scope === "global"`, reason `exact` |
| project `-acme` | `status.kind === "off"`, `status.scope === "project"`, reason `exact` |
| global declaration + project `-acme` | one row, `status.kind === "off-in-project"`, reason `exact`, `projectOverride === true` |
| global declaration + project `-acme*` wildcard | `status.kind === "off-in-project"`, reason `wildcard`, `status.pattern === "acme*"` |
| system document `-acme` | `status.kind === "off"`, `status.scope === "external"`, `canToggleScope === false` |
| global + project declarations, server active | two rows; project row `status.kind === "on"`, global row `status.kind === "shadowed"` and `status.by === "project"` |
| server plugin with no declaration | one row, `scope === "server"`, `status.kind === "server-only"`, `canToggleScope === false` |
| declaration with no ID | one row, `status.kind === "not-loaded"`, `canToggleScope === false` |
| local plugin plus cached ID | one row with that ID, `configEnabled === true`, `canToggleScope === true` |
| exact control with no matching row | `unmatchedControls.length === 1`, no row for it |

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test test/rows.test.ts`
Expected: FAIL because `buildRows` is not defined.

- [ ] **Step 3: Implement `src/rows.ts`**

Algorithm:
1. Build sources, parse declarations/controls, scan local plugins.
2. Merge cached IDs with server IDs.
3. Resolve declaration IDs and local plugin IDs.
4. Build state events and scan full/global state per ID.
5. Determine the highest-precedence declaration row per ID. Attach the server entry there; mark lower rows `shadowed`.
6. Build statuses using the spec's table. A server entry with no declaration/local match becomes `server` scope, read-only.
7. An exact control whose ID matches no row goes into `unmatchedControls`.
8. A global row is `off-in-project` when `scanGlobalState` is enabled and full state is disabled by a project source.
9. `configEnabled` is the scan for the row's own scope (global scan for a global row, full scan for a project row). `globalConfigEnabled` is always the global scan. `canToggleScope` is true for global/project rows with an ID. `canToggleProject` is true for a non-shadowed global row whose global state is enabled.

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm test test/rows.test.ts`
Expected: PASS.
Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/rows.ts src/types.ts test/rows.test.ts
git commit -m "feat: build plugin rows from config and runtime state"
```

---

### Task 6: JSONC editing with comments preserved

**Files:**
- Create: `src/config-edit.ts`
- Test: `test/config-edit.test.ts`

**Interfaces:**
- Consumes: `jsonc-parser`.
- Produces:
  - `addControl(filePath: string, id: string): void`
  - `removeControl(filePath: string, id: string): boolean`
  - `createConfig(filePath: string, id: string): void`

- [ ] **Step 1: Write failing config-edit tests**

```ts
const before = `{
  // keep this comment
  "plugins": [
    "superpowers@git+https://example.com/superpowers.git" // keep pin
  ],
  "model": "anthropic/claude-sonnet-5-5"
}
`

test("addControl preserves comments and adds one exact entry", () => {
  const file = tempFile(before)
  addControl(file, "superpowers")
  const after = readFileSync(file, "utf8")
  assert.match(after, /keep this comment/)
  assert.match(after, /keep pin/)
  assert.deepEqual(JSON.parse(after).plugins, [
    "superpowers@git+https://example.com/superpowers.git",
    "-superpowers",
  ])
})

test("addControl is idempotent", () => { /* call twice, one -acme */ })
test("removeControl removes every exact entry and preserves comments", () => { /* -acme twice -> gone, comment remains */ })
test("missing plugins key is created", () => { /* { "model": "x" } -> plugins: ["-acme"] */ })
test("invalid JSONC is refused and the file is unchanged", () => { /* assert.throws; content unchanged */ })
test("createConfig writes schema and one control, and refuses to overwrite", () => { /* ... */ })
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test test/config-edit.test.ts`
Expected: FAIL because `addControl` is not defined.

- [ ] **Step 3: Implement `src/config-edit.ts`**

Use `parse` with `{ allowTrailingComma: true, disallowComments: false }` and treat any parse error as fatal. Use `parseTree` + `findNodeAtLocation` to find the `plugins` array. `modify` only returns edits; apply them with `applyEdits(text, edits)`.

- Add: `applyEdits(text, modify(text, ["plugins", -1], id, { formattingOptions, isArrayInsertion: true }))`.
- Remove: collect string child indices whose value is exactly `-<id>`, then for each index from highest to lowest, re-parse the current text and apply `modify(current, ["plugins", index], undefined, { formattingOptions })`. Re-parsing between removals keeps indices valid.
- Preserve the file mode and trailing newline. Write to `.<name>.<pid>.tmp` in the same directory, `renameSync` over the target, and unlink the temp on failure.

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm test test/config-edit.test.ts`
Expected: PASS.
Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/config-edit.ts test/config-edit.test.ts
git commit -m "feat: edit plugin controls in jsonc safely"
```

---

### Task 7: Toggle targets and actions

**Files:**
- Create: `src/targets.ts`, `src/actions.ts`
- Test: `test/actions.test.ts`

**Interfaces:**
- Consumes: `Source` from `src/sources.ts`, `addControl`/`removeControl`/`createConfig` from `src/config-edit.ts`.
- Produces:
  - `writableDocuments(sources: readonly Source[], scope: "global" | "project"): DocumentSource[]` (highest priority first)
  - `defaultConfigPath(scope: "global" | "project", location: string, globalDir: string): string`
  - `disablePlugin(input: { id: string; scope: "global" | "project"; sources: readonly Source[]; location: string; globalDir: string; confirmCreate?: () => Promise<boolean> }): Promise<{ ok: true; file: string } | { ok: false; error: string }>`
  - `enablePlugin(input: { id: string; scope: "global" | "project"; sources: readonly Source[] }): Promise<{ ok: true; files: string[] } | { ok: false; error: string }>`

- [ ] **Step 1: Write failing action tests**

```ts
test("disable writes to the highest-precedence writable project document", async () => { /* two project docs, control lands in the higher one */ })
test("disable creates a missing project config only after confirmation", async () => { /* confirm true -> file exists with $schema and -acme; confirm false -> no file */ })
test("disable refuses external-only scope", async () => { /* no writable doc, confirm undefined -> error */ })
test("enable removes exact controls from every writable document in scope", async () => { /* two docs, both cleaned */ })
test("enable leaves wildcard controls alone", async () => { /* wildcard remains, result ok; row scan still off */ })
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test test/actions.test.ts`
Expected: FAIL because `disablePlugin` is not defined.

- [ ] **Step 3: Implement `src/targets.ts` and `src/actions.ts`**

`writableDocuments` filters documents by scope and `writable`, sorted by descending `priority`. `disablePlugin` picks the first; if none, calls `confirmCreate` (project only) and creates `defaultConfigPath`. Global creation does not require confirmation. `enablePlugin` calls `removeControl` on every writable document in the scope and reports whether anything changed; if no writable document exists, return an error. Both return structured results, never throw to the UI.

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm test test/actions.test.ts`
Expected: PASS.
Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/targets.ts src/actions.ts test/actions.test.ts
git commit -m "feat: toggle plugin controls with confirmation"
```

---

### Task 8: TUI entry, route, and read-only list

**Files:**
- Create: `src/window.ts`, `src/tui.tsx`, `src/ui/plugin-menu.tsx`
- Modify: `package.json` (add `"exports": { "./tui": "./src/tui.tsx" }`)
- Test: `test/window.test.ts`

**Interfaces:**
- Consumes: `buildRows`, `displayPath`, `usePlugin`, `@opencode/plugin/tui`.
- Produces:
  - `visibleWindow<T>(items: readonly T[], selected: number, max: number): { items: T[]; offset: number }`
  - TUI plugin ID `plugin-menu.tui`
  - slash command `plugin-menu`, palette title "Plugin menu"
  - route name `plugin-menu`

- [ ] **Step 1: Write the failing window test**

```ts
test("window keeps the selection visible", () => {
  assert.deepEqual(visibleWindow([0,1,2,3,4,5,6,7,8,9], 7, 4), { items: [5,6,7,8], offset: 5 })
  assert.deepEqual(visibleWindow([0,1,2], 1, 4), { items: [0,1,2], offset: 0 })
  assert.deepEqual(visibleWindow([], 0, 4), { items: [], offset: 0 })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test test/window.test.ts`
Expected: FAIL because `visibleWindow` is not defined.

- [ ] **Step 3: Implement `src/window.ts`**

Return a slice of at most `max` items containing `selected`, clamped to the array bounds, plus the offset.

- [ ] **Step 4: Implement the TUI shell**

Add `"exports": { "./tui": "./src/tui.tsx" }` to `package.json`.

`src/tui.tsx`:

```ts
import { Plugin } from "@opencode/plugin/tui"
import { PluginMenu } from "./ui/plugin-menu.tsx"

export default Plugin.define({
  id: "plugin-menu.tui",
  setup(context) {
    let previous = context.ui.router.current()
    const open = () => {
      const current = context.ui.router.current()
      if (current.type === "plugin" && current.name === "plugin-menu") return
      previous = current
      context.ui.dialog.clear()
      context.ui.router.navigate({ type: "plugin", name: "plugin-menu" })
    }
    const close = () => context.ui.router.navigate(previous)
    context.keymap.layer(() => ({
      mode: "global",
      commands: [{
        id: "plugin-menu.open",
        title: "Plugin menu",
        group: "Plugins",
        palette: true,
        slash: { name: "plugin-menu" },
        run: open,
      }],
    }))
    return context.ui.router.register({
      name: "plugin-menu",
      render: () => <PluginMenu onClose={close} />,
    })
  },
})
```

`src/ui/plugin-menu.tsx`:
- Use `usePlugin()`.
- On mount, call `context.client.config.get({ location: context.location ?? undefined })` (returns `ConfigEntry[]`) and `context.client.plugin.list({ location: context.location ?? undefined })` (returns `{ data: PluginInfo[] }`).
- Build rows with `buildRows`, `globalConfigDir()`, `location = context.location?.directory ?? process.cwd()`, `existsSync`.
- Render header, read-only banner when `!existsSync(location)`, groups (`Global`, `This project`, `External`, `Server only`), rows, detail line, footer.
- State markers: `●` on, `○` off, `!` failed, `?` not loaded, `-` shadowed/server-only.
- Keyboard layer: `up,k`, `down,j`, `r`, `escape`.
- Use `visibleWindow` over flattened display items with `selected`.
- No writes yet; space/p show a toast "Toggle wiring comes next" in this task.
- Catch load errors and show them in the body; `context.ui.toast.show` on refresh failure.

- [ ] **Step 5: Run tests and typecheck**

Run: `pnpm test test/window.test.ts`
Expected: PASS.
Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add package.json src/window.ts src/tui.tsx src/ui/plugin-menu.tsx test/window.test.ts
git commit -m "feat: open a read-only plugin menu route"
```

---

### Task 9: Wire space and project override actions

**Files:**
- Modify: `src/ui/plugin-menu.tsx`

**Interfaces:**
- Consumes: `disablePlugin`/`enablePlugin` from `src/actions.ts`, `PluginRow` from `src/types.ts`.
- Produces: working `space` and `p` behavior on the route.

- [ ] **Step 1: Add the action handlers**

In the component:
- `toggle(row)`:
  - If `row.scope !== "global" && row.scope !== "project"` or `!row.canToggleScope`, toast "This plugin is read-only here." and return.
  - If `row.configEnabled`, call `disablePlugin({ id, scope: row.scope, sources, location, globalDir, confirmCreate })`.
  - Else call `enablePlugin({ id, scope: row.scope, sources })`.
  - This covers `on`, `failed`, and `not-loaded` rows without relying on runtime status.
- `toggleProject(row)`:
  - If `!row.canToggleProject`, toast the reason and return.
  - If `row.projectOverride`, call `enablePlugin({ id, scope: "project", sources })`.
  - Else call `disablePlugin({ id, scope: "project", sources, location, globalDir, confirmCreate })`.
- `confirmCreate` uses `context.ui.dialog.confirm` with the exact file path from `defaultConfigPath("project", location, globalDir)`.
- On `{ ok: false }`, show an error toast and keep the list.
- On success, call `refresh()`, then choose the toast from the refreshed row status: `on` -> `"<id> on"`, `off` with a wildcard -> `"<id> still off (<pattern>)"`, `off` with an external source -> `"<id> is controlled by <path>"`, otherwise the action label (`"<id> off"` or `"<id> off in this project"`). Schedule a second `refresh()` after 750 ms with a cleared timer on cleanup.

- [ ] **Step 2: Bind keys**

Add `space` -> `toggle(selectedRow())` and `p` -> `toggleProject(selectedRow())` to the keyboard layer. Footer text:

`↑↓ move · space toggle · p off in project · r refresh · esc close`

- [ ] **Step 3: Typecheck**

Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 4: Run the full unit suite**

Run: `pnpm test`
Expected: all tests PASS. No test toggles the real `superpowers` entry.

- [ ] **Step 5: Commit**

```bash
git add src/ui/plugin-menu.tsx
git commit -m "feat: toggle plugins and project overrides from the menu"
```

---

### Task 10: Install, document, and verify loading

**Files:**
- Modify: `~/.config/opencode/cli.json`
- Modify: `README.md`

**Interfaces:**
- Consumes: the built plugin from Tasks 1–9.
- Produces: a loadable `/plugin-menu` command in the TUI.

- [ ] **Step 1: Add the plugin to cli.json**

Read `~/.config/opencode/cli.json`, append `"./plugin-menu"` to its `plugins` array (create the array if absent), and preserve the existing settings and formatting. Do not remove any existing entry.

Expected shape:

```jsonc
{
  "$schema": "https://opencode.ai/v2/cli.json",
  "plugins": ["./plugin-menu"],
  "diffs": { "wrap": "word" }
}
```

- [ ] **Step 2: Write the README**

Cover:
- What the menu does and what it does not do.
- Install path and `cli.json` entry.
- `/plugin-menu`, space, `p`, `r`, escape.
- Scope meanings and read-only cases.
- Safety: exact controls only, JSONC preserved, atomic write, no uninstall.
- Limitations: remote server read-only, TUI-only plugins excluded, no wildcard editing, no bare-ID re-enable, no lock file.

- [ ] **Step 3: Run the full verification**

Run: `pnpm test`
Expected: all tests PASS.
Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 4: Verify the TUI loads the plugin**

Restart or reload the TUI so `cli.json` is read. Then check the OpenCode log for plugin load errors:

```bash
tail -n 200 ~/.local/share/opencode/log/opencode.log | grep -i "plugin-menu"
```

Expected: no load-failure or stack-trace lines for `plugin-menu`. If the command is visible in `/`, open it with `/plugin-menu` and confirm the list renders. Record the exact evidence in the task notes. If the TUI cannot be driven non-interactively, state that the interactive check was skipped and the log check is the only evidence.

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "docs: install and use plugin menu"
```

Then commit the `cli.json` change only if the user's global config is under version control; otherwise leave it as a local setup change and mention it in the summary.

---

## Self-Review

- **Spec coverage:** Goals (list, scope tags, toggle, project override, JSONC, live reload, no install) map to Tasks 2–9. Non-goals are enforced by read-only scope/actions. Data sources map to Tasks 8–9. State table maps to Task 5. Toggle rules map to Task 7. Editing map to Task 6. UI map to Tasks 8–9. Loading map to Tasks 1 and 10. Failure behavior maps to Tasks 5–7 and 9. Testing maps to every task.
- **Step scan:** Each step names one action and one check. No "handle edge cases" steps.
- **Type consistency:** `Scope`, `Source`, `Declaration`, `Control`, `PluginRow`, `RowStatus`, `buildRows`, `disablePlugin`, and `enablePlugin` are defined once and referenced consistently.
- **Review focus:** Comments/trailing commas -> Task 6; wildcard -> Tasks 4, 5, 7; remote/external -> Tasks 5, 7; duplicate scopes -> Task 5; confirmation -> Task 7.
