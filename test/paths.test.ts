import { test } from "node:test"
import assert from "node:assert/strict"
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  canonicalPath,
  classifyPath,
  displayPath,
  globalConfigDir,
  globalConfigPath,
  isWritableFile,
  isWritablePath,
  projectConfigPath,
} from "../src/paths.ts"

const globalDir = "/home/me/.config/opencode"
const location = "/home/me/proj"

test("classifies global, project, and external paths", () => {
  assert.equal(classifyPath(`${globalDir}/opencode.jsonc`, globalDir, location), "global")
  assert.equal(classifyPath(`${location}/.opencode/opencode.jsonc`, globalDir, location), "project")
  assert.equal(
    classifyPath("/Library/Application Support/opencode/opencode.json", globalDir, location),
    "external",
  )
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

test("isWritableFile rejects directories and read-only files", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "plugin-menu-paths-"))
  const file = join(dir, "opencode.jsonc")
  writeFileSync(file, "{}")
  t.after(() => chmodSync(file, 0o600))

  assert.equal(isWritableFile(file), true)
  assert.equal(isWritableFile(dir), false)

  chmodSync(file, 0o400)
  assert.equal(isWritableFile(file), false)
})

test("canonicalPath follows a symlinked ancestor", () => {
  const root = mkdtempSync(join(tmpdir(), "plugin-menu-paths-"))
  const location = join(root, "project")
  const outside = join(root, "outside")
  mkdirSync(location)
  mkdirSync(outside)
  symlinkSync(outside, join(location, ".opencode"), "dir")

  assert.equal(
    canonicalPath(join(location, ".opencode", "opencode.jsonc")),
    join(realpathSync(outside), "opencode.jsonc"),
  )
  assert.equal(
    classifyPath(join(location, ".opencode", "opencode.jsonc"), join(root, "global"), location),
    "external",
  )
})
