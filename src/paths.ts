import { constants, accessSync, existsSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import type { Scope } from "./types.ts"

export function globalConfigDir(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): string {
  const base = env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.length > 0
    ? env.XDG_CONFIG_HOME
    : join(home, ".config")
  return join(base, "opencode")
}

export function isWithin(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child))
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))
}

export function classifyPath(path: string, globalDir: string, location: string): Scope {
  const target = canonicalPath(path)
  if (isWithin(canonicalPath(globalDir), target)) return "global"
  if (isWithin(canonicalPath(location), target)) return "project"
  return "external"
}

export function isWritablePath(
  path: string,
  scope: Scope,
  writable: (path: string) => boolean,
): boolean {
  if (scope === "external" || scope === "server") return false
  return writable(path)
}

export function isWritableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, constants.W_OK)
    return true
  } catch {
    return false
  }
}

export function canonicalPath(path: string): string {
  const resolved = resolve(path)
  let existing = resolved
  const suffix: string[] = []

  while (!existsSync(existing)) {
    const parent = dirname(existing)
    if (parent === existing) return resolved
    suffix.unshift(basename(existing))
    existing = parent
  }

  try {
    return join(realpathSync(existing), ...suffix)
  } catch {
    return resolved
  }
}

export function projectConfigPath(location: string): string {
  return join(location, ".opencode", "opencode.jsonc")
}

export function globalConfigPath(globalDir: string): string {
  return join(globalDir, "opencode.jsonc")
}

export function displayPath(path: string, home: string = homedir()): string {
  const normalizedHome = resolve(home)
  const normalizedPath = resolve(path)
  if (normalizedPath === normalizedHome) return "~"
  if (normalizedPath.startsWith(normalizedHome + sep)) {
    return `~${normalizedPath.slice(normalizedHome.length)}`
  }
  return path
}
