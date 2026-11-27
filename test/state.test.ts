import { test } from "node:test"
import assert from "node:assert/strict"
import { controlAt, declarationAt } from "./fixtures.ts"
import { buildStateEvents, scanGlobalState, scanState } from "../src/state.ts"

test("later documents and later array entries win", () => {
  const events = buildStateEvents(
    [declarationAt(0, "acme")],
    [controlAt(1, "project", "-acme"), controlAt(2, "project", "acme")],
  )
  assert.equal(scanState("acme", events).enabled, true)
  assert.equal(scanState("acme", events).reason, "re-enable")
})

test("exact and wildcard controls disable", () => {
  const exact = buildStateEvents([declarationAt(0, "acme")], [controlAt(1, "global", "-acme")])
  assert.equal(scanState("acme", exact).enabled, false)
  assert.equal(scanState("acme", exact).reason, "exact")

  const wildcard = buildStateEvents([declarationAt(0, "acme")], [controlAt(1, "global", "*")])
  assert.equal(scanState("acme", wildcard).reason, "wildcard")

  const prefix = buildStateEvents(
    [declarationAt(0, "opencode.provider.openai")],
    [controlAt(1, "global", "-opencode.provider.*")],
  )
  assert.equal(scanState("opencode.provider.openai", prefix).enabled, false)
  assert.equal(scanState("opencode.provider.openai", prefix).pattern, "opencode.provider.*")
})

test("global scan ignores project controls", () => {
  const events = buildStateEvents([declarationAt(0, "acme")], [controlAt(1, "project", "-acme")])
  assert.equal(scanState("acme", events).enabled, false)
  assert.equal(scanGlobalState("acme", events).enabled, true)
})

test("local plugin discovery acts as a declaration at priority zero", () => {
  const events = buildStateEvents(
    [],
    [controlAt(1, "global", "-acme")],
    [{ path: "/p/acme", scope: "global", priority: 0, id: "acme" }],
  )
  assert.equal(scanState("acme", events).enabled, false)
})

test("local discovery stays below document controls at real directory priority", () => {
  const exact = buildStateEvents(
    [],
    [controlAt(1, "global", "-skill-usage")],
    [{ path: "/p/skill-usage.ts", scope: "global", priority: 3, id: "skill-usage" }],
  )
  assert.equal(scanState("skill-usage", exact).enabled, false)

  const wildcard = buildStateEvents(
    [],
    [controlAt(1, "project", "-skill-usage*")],
    [{ path: "/p/skill-usage.ts", scope: "global", priority: 3, id: "skill-usage" }],
  )
  assert.equal(scanState("skill-usage", wildcard).enabled, false)
  assert.equal(scanState("skill-usage", wildcard).reason, "wildcard")
})
