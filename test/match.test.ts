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
  })
})
