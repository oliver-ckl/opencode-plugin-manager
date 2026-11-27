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
