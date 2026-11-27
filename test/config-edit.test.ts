import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parse, type ParseError } from "jsonc-parser"
import { addControl, createConfig, removeControl } from "../src/config-edit.ts"

function tempFile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "plugin-menu-edit-"))
  const file = join(dir, "opencode.jsonc")
  writeFileSync(file, content)
  return file
}

function plugins(file: string): string[] {
  const errors: ParseError[] = []
  const value = parse(readFileSync(file, "utf8"), errors, {
    allowTrailingComma: true,
    disallowComments: false,
  }) as { plugins: string[] }
  assert.deepEqual(errors, [])
  return value.plugins
}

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
  assert.deepEqual(plugins(file), [
    "superpowers@git+https://example.com/superpowers.git",
    "-superpowers",
  ])
})

test("addControl is idempotent", () => {
  const file = tempFile(before)
  addControl(file, "superpowers")
  addControl(file, "superpowers")
  assert.deepEqual(plugins(file), [
    "superpowers@git+https://example.com/superpowers.git",
    "-superpowers",
  ])
})

test("removeControl removes every exact entry and preserves comments", () => {
  const file = tempFile(`{
  // keep this comment
  "plugins": ["-acme", "acme", "-acme"],
  "model": "x"
}
`)
  assert.equal(removeControl(file, "acme"), true)
  assert.deepEqual(plugins(file), ["acme"])
  assert.match(readFileSync(file, "utf8"), /keep this comment/)
})

test("missing plugins key is created", () => {
  const file = tempFile(`{\n  "model": "x"\n}\n`)
  addControl(file, "acme")
  assert.deepEqual(plugins(file), ["-acme"])
})

test("invalid JSONC is refused and the file is unchanged", () => {
  const file = tempFile(`{ "plugins": [ }\n`)
  assert.throws(() => addControl(file, "acme"))
  assert.equal(readFileSync(file, "utf8"), `{ "plugins": [ }\n`)
})

test("createConfig writes schema and one control, and refuses to overwrite", () => {
  const dir = mkdtempSync(join(tmpdir(), "plugin-menu-create-"))
  const file = join(dir, ".opencode", "opencode.jsonc")
  createConfig(file, "acme")
  assert.deepEqual(plugins(file), ["-acme"])
  assert.equal((parse(readFileSync(file, "utf8")) as { $schema: string }).$schema, "https://opencode.ai/config.json")
  assert.throws(() => createConfig(file, "other"))
})

test("trailing commas in plugins are preserved and editable", () => {
  const file = tempFile(`{
  // keep
  "plugins": [
    "acme", // pin
  ],
  "model": "x",
}
`)
  addControl(file, "acme")
  assert.deepEqual(plugins(file), ["acme", "-acme"])
  assert.match(readFileSync(file, "utf8"), /keep/)
  assert.match(readFileSync(file, "utf8"), /pin/)
})

test("removeControl handles multiple exact entries in a trailing-comma array", () => {
  const file = tempFile(`{
  "plugins": ["-acme", "-acme", "acme",],
}
`)
  assert.equal(removeControl(file, "acme"), true)
  assert.deepEqual(plugins(file), ["acme"])
})
