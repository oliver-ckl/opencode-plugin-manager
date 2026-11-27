import { globalConfigPath, projectConfigPath } from "./paths.ts"
import type { DocumentSource, Source } from "./sources.ts"

export function writableDocuments(
  sources: readonly Source[],
  scope: "global" | "project",
): DocumentSource[] {
  return sources
    .filter(
      (source): source is DocumentSource =>
        source.kind === "document" && source.scope === scope && source.writable,
    )
    .sort((left, right) => right.priority - left.priority)
}

export function defaultConfigPath(
  scope: "global" | "project",
  location: string,
  globalDir: string,
): string {
  return scope === "global"
    ? globalConfigPath(globalDir)
    : projectConfigPath(location)
}
