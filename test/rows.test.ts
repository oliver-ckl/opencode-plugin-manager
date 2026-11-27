import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PluginInfo } from "@opencode/client"
import { directory, document, serverPlugin } from "./fixtures.ts"
import { buildRows } from "../src/rows.ts"

const globalDir = "/home/me/.config/opencode"
const location = "/home/me/proj"
const globalPath = `${globalDir}/opencode.jsonc`
const projectPath = `${location}/.opencode/opencode.jsonc`
const cachedAcme = { "package:acme": "acme" }

function rows(
  configs: ReturnType<typeof document>[],
  serverPlugins: PluginInfo[] = [],
  cachedIds: Record<string, string> = cachedAcme,
) {
  return buildRows({
    configs,
    serverPlugins,
    cachedIds,
    globalDir,
    location,
    exists: () => true,
  })
}

test("active plugin is on", () => {
  const result = rows([document(globalPath, ["acme"])], [serverPlugin("acme", "acme")])
  assert.equal(result.rows.length, 1)
  assert.equal(result.rows[0].status.kind, "on")
  assert.equal(result.rows[0].scope, "global")
  assert.equal(result.rows[0].configEnabled, true)
})

test("failed plugin shows its error", () => {
  const result = rows([document(globalPath, ["acme"])], [serverPlugin("acme", "acme", "failed")])
  assert.equal(result.rows[0].status.kind, "failed")
  assert.equal(result.rows[0].status.kind === "failed" && result.rows[0].status.error, "boom")
})

test("global control gives off global", () => {
  const result = rows([document(globalPath, ["acme", "-acme"])])
  assert.equal(result.rows[0].status.kind, "off")
  assert.equal(result.rows[0].status.kind === "off" && result.rows[0].status.scope, "global")
  assert.equal(result.rows[0].status.kind === "off" && result.rows[0].status.reason, "exact")
})

test("project control gives off project", () => {
  const result = rows([document(projectPath, ["acme", "-acme"])])
  assert.equal(result.rows[0].status.kind, "off")
  assert.equal(result.rows[0].status.kind === "off" && result.rows[0].status.scope, "project")
})

test("global declaration plus project control gives off in project", () => {
  const result = rows([document(globalPath, ["acme"]), document(projectPath, ["-acme"])])
  assert.equal(result.rows.length, 1)
  assert.equal(result.rows[0].status.kind, "off-in-project")
  assert.equal(result.rows[0].projectOverride, true)
})

test("wildcard project control gives off in project wildcard", () => {
  const result = rows([document(globalPath, ["acme"]), document(projectPath, ["-acme*"])])
  assert.equal(result.rows[0].status.kind, "off-in-project")
  assert.equal(
    result.rows[0].status.kind === "off-in-project" && result.rows[0].status.reason,
    "wildcard",
  )
  assert.equal(
    result.rows[0].status.kind === "off-in-project" && result.rows[0].status.pattern,
    "acme*",
  )
})

test("external control gives off external and is read-only", () => {
  const externalPath = "/Library/Application Support/opencode/opencode.json"
  const result = rows([document(externalPath, ["acme", "-acme"])])
  assert.equal(result.rows[0].status.kind, "off")
  assert.equal(result.rows[0].status.kind === "off" && result.rows[0].status.scope, "external")
  assert.equal(result.rows[0].canToggleScope, false)
})

test("same id in global and project yields two rows with higher row runtime state", () => {
  const result = rows(
    [document(globalPath, ["acme"]), document(projectPath, ["acme"])],
    [serverPlugin("acme", "acme")],
  )
  assert.equal(result.rows.length, 2)
  const project = result.rows.find((row) => row.scope === "project")
  const global = result.rows.find((row) => row.scope === "global")
  assert.equal(project?.status.kind, "on")
  assert.equal(global?.status.kind, "shadowed")
  assert.equal(global?.status.kind === "shadowed" && global.status.by, "project")
})

test("server plugin with no declaration is server-only", () => {
  const result = rows([], [serverPlugin("acme", "acme")])
  assert.equal(result.rows[0].scope, "server")
  assert.equal(result.rows[0].status.kind, "server-only")
  assert.equal(result.rows[0].canToggleScope, false)
})

test("unknown declaration is not-loaded and not togglable", () => {
  const result = rows([document(globalPath, ["unknown-package@1"])], [], {})
  assert.equal(result.rows[0].status.kind, "not-loaded")
  assert.equal(result.rows[0].canToggleScope, false)
})

test("local plugin with cached id is togglable", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "plugin-menu-rows-"))
  mkdirSync(join(tempDir, "plugins"))
  const pluginPath = join(tempDir, "plugins", "acme.ts")
  writeFileSync(pluginPath, "")
  const result = buildRows({
    configs: [directory(tempDir)],
    serverPlugins: [],
    cachedIds: { [`path:${pluginPath}`]: "acme" },
    globalDir,
    location: tempDir,
    exists: () => true,
  })
  assert.equal(result.rows[0].id, "acme")
  assert.equal(result.rows[0].configEnabled, true)
  assert.equal(result.rows[0].canToggleScope, true)
})

test("unmatched exact control is reported, not a row", () => {
  const result = rows([document(globalPath, ["acme", "-other"])])
  assert.equal(result.rows.length, 1)
  assert.equal(result.unmatchedControls.length, 1)
  assert.equal(result.unmatchedControls[0].value, "-other")
  assert.equal(result.unmatchedControls[0].source.path, globalPath)
})

test("unmatched wildcard control is reported with its pattern and file", () => {
  const result = rows([document(globalPath, ["acme", "-other*"])])
  assert.equal(result.unmatchedControls.length, 1)
  assert.equal(result.unmatchedControls[0].pattern, "other*")
  assert.equal(result.unmatchedControls[0].source.path, globalPath)
})

test("an active server with config off reports reload pending", () => {
  const exact = rows([document(globalPath, ["acme", "-acme"])], [serverPlugin("acme", "acme")])
  assert.equal(exact.rows[0].status.kind, "on")
  assert.equal(exact.rows[0].status.kind === "on" && exact.rows[0].status.reloadPending, true)
  assert.equal(
    exact.rows[0].status.kind === "on" && exact.rows[0].status.pending?.reason,
    "exact",
  )

  const wildcard = rows([document(globalPath, ["acme", "-acme*"])], [serverPlugin("acme", "acme")])
  assert.equal(
    wildcard.rows[0].status.kind === "on" && wildcard.rows[0].status.pending?.reason,
    "wildcard",
  )
  assert.equal(
    wildcard.rows[0].status.kind === "on" && wildcard.rows[0].status.pending?.pattern,
    "acme*",
  )
})

test("an active server with a project override reports project pending", () => {
  const result = rows(
    [document(globalPath, ["acme"]), document(projectPath, ["-acme"])],
    [serverPlugin("acme", "acme")],
  )
  assert.equal(result.rows[0].status.kind, "on")
  assert.equal(
    result.rows[0].status.kind === "on" && result.rows[0].status.pending?.scope,
    "project",
  )
})

test("a document control disables an auto-discovered local plugin", () => {
  const root = mkdtempSync(join(tmpdir(), "plugin-menu-local-"))
  const globalRoot = join(root, "global")
  const projectRoot = join(root, "project")
  mkdirSync(join(globalRoot, "plugins"), { recursive: true })
  mkdirSync(projectRoot, { recursive: true })
  const pluginPath = join(globalRoot, "plugins", "skill-usage.ts")
  writeFileSync(pluginPath, "")
  const cached = { [`path:${pluginPath}`]: "skill-usage" }
  const configs = [
    document(join(globalRoot, "opencode.jsonc"), ["-skill-usage"]),
    directory(globalRoot),
  ]

  const result = buildRows({
    configs,
    serverPlugins: [],
    cachedIds: cached,
    globalDir: globalRoot,
    location: projectRoot,
    exists: () => true,
  })

  const row = result.rows.find((entry) => entry.id === "skill-usage")
  assert.equal(row?.status.kind, "off")
  assert.equal(row?.status.kind === "off" && row.status.scope, "global")
  assert.equal(row?.configEnabled, false)
  assert.equal(row?.canToggleScope, true)
})

test("removing the control re-enables an auto-discovered local plugin", () => {
  const root = mkdtempSync(join(tmpdir(), "plugin-menu-local-"))
  const globalRoot = join(root, "global")
  const projectRoot = join(root, "project")
  mkdirSync(join(globalRoot, "plugins"), { recursive: true })
  mkdirSync(projectRoot, { recursive: true })
  const pluginPath = join(globalRoot, "plugins", "skill-usage.ts")
  writeFileSync(pluginPath, "")
  const cached = { [`path:${pluginPath}`]: "skill-usage" }

  const result = buildRows({
    configs: [document(join(globalRoot, "opencode.jsonc"), []), directory(globalRoot)],
    serverPlugins: [],
    cachedIds: cached,
    globalDir: globalRoot,
    location: projectRoot,
    exists: () => true,
  })

  const row = result.rows.find((entry) => entry.id === "skill-usage")
  assert.equal(row?.status.kind, "not-loaded")
  assert.equal(row?.configEnabled, true)
})
