import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { document } from "./fixtures.ts"
import { buildSources } from "../src/sources.ts"
import { disablePlugin, enablePlugin } from "../src/actions.ts"
import { defaultConfigPath } from "../src/targets.ts"

function workspace() {
  const root = mkdtempSync(join(tmpdir(), "plugin-menu-actions-"))
  const globalDir = join(root, "global")
  const location = join(root, "project")
  mkdirSync(globalDir, { recursive: true })
  mkdirSync(location, { recursive: true })
  return { root, globalDir, location }
}

function writeConfig(path: string, plugins: string[]): string {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify({ plugins }, null, 2) + "\n")
  return path
}

function readPlugins(path: string): string[] {
  return (JSON.parse(readFileSync(path, "utf8")) as { plugins: string[] }).plugins
}

test("disable writes to the highest-precedence writable project document", async () => {
  const { globalDir, location } = workspace()
  const direct = writeConfig(join(location, "opencode.jsonc"), [])
  const nested = writeConfig(join(location, ".opencode", "opencode.jsonc"), [])
  const sources = buildSources(
    [document(direct, []), document(nested, [])],
    { globalDir, location, exists: existsSync },
  )

  const result = await disablePlugin({ id: "acme", scope: "project", sources, location, globalDir })
  assert.equal(result.ok, true)
  assert.deepEqual(readPlugins(direct), [])
  assert.deepEqual(readPlugins(nested), ["-acme"])
})

test("disable creates a missing project config only after confirmation", async () => {
  const { globalDir, location } = workspace()
  const sources = buildSources([], { globalDir, location, exists: existsSync })

  const cancelled = await disablePlugin({
    id: "acme",
    scope: "project",
    sources,
    location,
    globalDir,
    confirmCreate: async () => false,
  })
  assert.equal(cancelled.ok, false)
  assert.equal(existsSync(defaultConfigPath("project", location, globalDir)), false)

  const created = await disablePlugin({
    id: "acme",
    scope: "project",
    sources,
    location,
    globalDir,
    confirmCreate: async () => true,
  })
  assert.equal(created.ok, true)
  assert.deepEqual(readPlugins(defaultConfigPath("project", location, globalDir)), ["-acme"])
})

test("disable refuses when only external config exists", async () => {
  const { globalDir, location } = workspace()
  const external = writeConfig(join(globalDir, "..", "system", "opencode.json"), [])
  const sources = buildSources([document(external, [])], {
    globalDir,
    location,
    exists: existsSync,
  })

  const result = await disablePlugin({ id: "acme", scope: "project", sources, location, globalDir })
  assert.equal(result.ok, false)
})

test("enable removes exact controls from every writable document in scope", async () => {
  const { globalDir, location } = workspace()
  const direct = writeConfig(join(location, "opencode.jsonc"), ["-acme"])
  const nested = writeConfig(join(location, ".opencode", "opencode.jsonc"), ["-acme", "keep"])
  const sources = buildSources(
    [document(direct, ["-acme"]), document(nested, ["-acme", "keep"])],
    { globalDir, location, exists: existsSync },
  )

  const result = await enablePlugin({ id: "acme", scope: "project", sources })
  assert.equal(result.ok, true)
  assert.deepEqual(readPlugins(direct), [])
  assert.deepEqual(readPlugins(nested), ["keep"])
})

test("enable leaves wildcard controls alone", async () => {
  const { globalDir, location } = workspace()
  const file = writeConfig(join(location, ".opencode", "opencode.jsonc"), ["-acme", "-acme*"])
  const sources = buildSources([document(file, ["-acme", "-acme*"])], {
    globalDir,
    location,
    exists: existsSync,
  })

  const result = await enablePlugin({ id: "acme", scope: "project", sources })
  assert.equal(result.ok, true)
  assert.deepEqual(readPlugins(file), ["-acme*"])
})

test("disable global creates the global jsonc file", async () => {
  const { globalDir, location } = workspace()
  const sources = buildSources([], { globalDir, location, exists: existsSync })
  const result = await disablePlugin({ id: "acme", scope: "global", sources, location, globalDir })
  assert.equal(result.ok, true)
  assert.deepEqual(readPlugins(join(globalDir, "opencode.jsonc")), ["-acme"])
})
