import { test } from "node:test"
import assert from "node:assert/strict"
import { isLocalServer } from "../src/server.ts"

test("localhost urls are local", () => {
  assert.equal(isLocalServer({ urls: ["http://localhost:4096"] }, "my-mac"), true)
  assert.equal(isLocalServer({ urls: ["http://127.0.0.1:4096"] }, "my-mac"), true)
  assert.equal(isLocalServer({ urls: ["http://[::1]:4096"] }, "my-mac"), true)
})

test("a matching server hostname is local", () => {
  assert.equal(isLocalServer({ hostname: "my-mac", urls: [] }, "my-mac"), true)
})

test("a remote host or unknown identity is not local", () => {
  assert.equal(isLocalServer({ urls: ["http://remote.example:4096"] }, "my-mac"), false)
  assert.equal(isLocalServer({ urls: [] }, "my-mac"), false)
})
