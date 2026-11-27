import { homedir } from "node:os"
import { isAbsolute, join, relative, resolve, sep } from "node:path"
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
  if (isWithin(globalDir, path)) return "global"
  if (isWithin(location, path)) return "project"
  return "external"
}

export function isWritablePath(
  path: string,
  scope: Scope,
  exists: (path: string) => boolean,
): boolean {
  if (scope === "external" || scope === "server") return false
  return exists(path)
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
