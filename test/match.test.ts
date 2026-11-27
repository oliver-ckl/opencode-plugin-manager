import { test } from "node:test"
import assert from "node:assert/strict"
import type { PluginInfo } from "@opencode/client"
import { declaration } from "./fixtures.ts"
import { normalizePackageSpec, resolveDeclarationIds } from "../src/match.ts"
import { mergeCachedIds } from "../src/cache.ts"
import { serverPlugin } from "./fixtures.ts"
test("normalizes package specs", () => {
  assert.equal(
    normalizePackageSpec("superpowers@git+https://github.com/obra/superpowers.git"),
    "superpowers",
  )
  assert.equal(normalizePackageSpec("@acme/plugin@1.2.3"), "@acme/plugin")
  assert.equal(normalizePackageSpec("opencode-acme-plugin"), "opencode-acme-plugin")
})

test("matches declarations by target, path, normalized name, then cache", () => {
  const remote = declaration({ spec: "superpowers@git+https://example.com/superpowers.git" })
  resolveDeclarationIds([remote], [serverPlugin("superpowers", remote.spec)], {})
  assert.equal(remote.id, "superpowers")

  const local = declaration({ spec: "/p/plugins/acme", kind: "local", resolvedPath: "/p/plugins/acme" })
  const localServer = {
    id: "acme",
    source: { type: "local", path: "/p/plugins/acme" },
    features: { server: true },
    state: { status: "active" },
  } as PluginInfo
  resolveDeclarationIds([local], [localServer], {})
  assert.equal(local.id, "acme")

  const cached = declaration({ spec: "unknown-package@1" })
  resolveDeclarationIds([cached], [], { "package:unknown-package@1": "unknown" })
  assert.equal(cached.id, "unknown")
})

test("live server IDs win over cached IDs", () => {
  assert.deepEqual(mergeCachedIds({ "package:acme@1": "old" }, [serverPlugin("new", "acme@1")]), {
    "package:acme@1": "new",
    "package:acme": "new",
  })
})

test("ambiguous normalized package targets do not match", () => {
  const remote = declaration({ spec: "acme@3" })
  resolveDeclarationIds(
    [remote],
    [serverPlugin("one", "acme@1"), serverPlugin("two", "acme@2")],
    {},
  )
  assert.equal(remote.id, undefined)
})

test("package declarations do not match local basenames", () => {
  const remote = declaration({ spec: "glyphimon" })
  const localServer = {
    id: "glyphimon",
    source: { type: "local", path: "/p/plugins/glyphimon" },
    features: { server: true },
    state: { status: "active" },
  } as PluginInfo
  resolveDeclarationIds([remote], [localServer], {})
  assert.equal(remote.id, undefined)
})

test("local declarations do not match package names", () => {
  const local = declaration({
    spec: "/p/plugins/glyphimon",
    kind: "local",
    resolvedPath: "/p/plugins/glyphimon",
  })
  resolveDeclarationIds([local], [serverPlugin("glyphimon", "glyphimon")], {})
  assert.equal(local.id, undefined)
})

test("normalized cache survives when the server target differs", () => {
  const cached = mergeCachedIds({}, [serverPlugin("acme", "acme@1")])
  assert.equal(cached["package:acme@1"], "acme")
  assert.equal(cached["package:acme"], "acme")

  const remote = declaration({ spec: "acme@2" })
  resolveDeclarationIds([remote], [], cached)
  assert.equal(remote.id, "acme")
})
