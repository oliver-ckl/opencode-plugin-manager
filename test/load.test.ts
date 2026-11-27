import { test } from "node:test"
import assert from "node:assert/strict"
import { document, serverPlugin } from "./fixtures.ts"
import { loadPluginData } from "../src/load.ts"

test("config rows survive a plugin list failure", async () => {
  const configs = [document("/home/me/.config/opencode/opencode.jsonc", ["acme"])]
  const result = await loadPluginData({
    getConfigs: async () => configs,
    getPlugins: async () => {
      throw new Error("boom")
    },
  })
  assert.deepEqual(result.configs, configs)
  assert.deepEqual(result.serverPlugins, [])
  assert.equal(result.runtimeError, "boom")
})

test("plugin data is returned when both calls succeed", async () => {
  const configs = [document("/home/me/.config/opencode/opencode.jsonc", ["acme"])]
  const plugins = [serverPlugin("acme", "acme")]
  const result = await loadPluginData({
    getConfigs: async () => configs,
    getPlugins: async () => ({ data: plugins }),
  })
  assert.deepEqual(result.configs, configs)
  assert.deepEqual(result.serverPlugins, plugins)
  assert.equal(result.runtimeError, undefined)
})
