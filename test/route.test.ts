import { test } from "node:test"
import assert from "node:assert/strict"
import { copyRoute } from "../src/route.ts"

test("copyRoute is isolated from later router mutation", () => {
  const current = { type: "home" } as { type: string; name?: string; id?: string }
  const saved = copyRoute(current)

  current.type = "plugin"
  current.name = "plugin-menu"
  current.id = "plugin-menu.tui"

  assert.deepEqual(saved, { type: "home" })
})
