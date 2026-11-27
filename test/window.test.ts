import { test } from "node:test"
import assert from "node:assert/strict"
import { visibleWindow } from "../src/window.ts"

test("window keeps the selection visible", () => {
  assert.deepEqual(visibleWindow([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 7, 4), {
    items: [5, 6, 7, 8],
    offset: 5,
  })
  assert.deepEqual(visibleWindow([0, 1, 2], 1, 4), { items: [0, 1, 2], offset: 0 })
  assert.deepEqual(visibleWindow([], 0, 4), { items: [], offset: 0 })
})
