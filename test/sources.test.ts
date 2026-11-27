import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, chmodSync, existsSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { directory, document } from "./fixtures.ts"
import { buildSources, parsePluginEntries, scanLocalPlugins } from "../src/sources.ts"
import { isWritableFile } from "../src/paths.ts"

const globalDir = "/home/me/.config/opencode"
const location = "/home/me/proj"
const globalPath = `${globalDir}/opencode.jsonc`
const projectPath = `${location}/.opencode/opencode.jsonc`

test("documents and directories keep server order and scope", () => {
  const sources = buildSources(
    [document(globalPath, ["superpowers"]), document(projectPath, ["-superpowers"]), directory(`${location}/.opencode`)],
    { globalDir, location, exists: () => true },
  )
  assert.deepEqual(
    sources.map((source) => [source.kind, source.scope]),
    [
      ["document", "global"],
      ["document", "project"],
      ["directory", "project"],
    ],
  )
})

test("console documents are external and unwritable", () => {
  const [source] = buildSources([document(undefined, ["pstack"])], {
    globalDir,
    location,
    exists: () => true,
  })
  assert.equal(source.scope, "external")
  assert.equal(source.kind === "document" && source.writable, false)
})

test("declarations and controls are separated", () => {
  const sources = buildSources(
    [
      document(globalPath, [
        "superpowers@git+https://example.com/superpowers.git",
        "-superpowers",
        "*",
        "-opencode.provider.*",
        { package: "@acme/plugin", options: { strict: true } },
      ]),
    ],
    { globalDir, location, exists: () => true },
  )
  const { declarations, controls } = parsePluginEntries(sources, new Set(["superpowers"]))
  assert.equal(declarations.length, 2)
  assert.deepEqual(
    controls.map((control) => control.kind),
    ["exact-off", "wildcard-off", "wildcard-off"],
  )
})

test("a bare known id after its declaration is a re-enable", () => {
  const sources = buildSources([document(globalPath, ["acme", "-acme", "acme"])], {
    globalDir,
    location,
    exists: () => true,
  })
  const { declarations, controls } = parsePluginEntries(sources, new Set(["acme"]))
  assert.equal(declarations.length, 1)
  assert.deepEqual(
    controls.map((control) => [control.value, control.kind]),
    [
      ["-acme", "exact-off"],
      ["acme", "bare-on"],
    ],
  )
})

test("relative local declarations resolve against the config directory", () => {
  const sources = buildSources([document(`${location}/opencode.jsonc`, ["./plugins/acme"])], {
    globalDir,
    location,
    exists: () => true,
  })
  const { declarations } = parsePluginEntries(sources, new Set())
  assert.equal(declarations[0].resolvedPath, `${location}/plugins/acme`)
})

test("local plugin files and package dirs are discovered", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "plugin-menu-"))
  const pluginsDir = join(tempDir, "plugins")
  mkdirSync(pluginsDir)
  writeFileSync(join(pluginsDir, "a.ts"), "")
  writeFileSync(join(pluginsDir, "b.js"), "")
  mkdirSync(join(pluginsDir, "c"))
  writeFileSync(join(pluginsDir, "c", "package.json"), "{}")
  mkdirSync(join(pluginsDir, "d"))
  writeFileSync(join(pluginsDir, "d", "readme.md"), "")

  const sources = buildSources([directory(tempDir)], {
    globalDir,
    location: tempDir,
    exists: () => true,
  })
  const found = scanLocalPlugins(sources)
  assert.deepEqual(
    found.map((plugin) => basename(plugin.path)).sort(),
    ["a.ts", "b.js", "c"],
  )
})

test("read-only config files are not writable when an access check is provided", (t) => {
  const tempDir = mkdtempSync(join(tmpdir(), "plugin-menu-readonly-"))
  const file = join(tempDir, "opencode.jsonc")
  writeFileSync(file, "{}")
  chmodSync(file, 0o400)
  t.after(() => chmodSync(file, 0o600))

  const sources = buildSources([document(file, [])], {
    globalDir,
    location: tempDir,
    exists: existsSync,
    writable: isWritableFile,
  })
  const source = sources[0]
  assert.equal(source.kind === "document" && source.writable, false)
})
