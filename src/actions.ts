import { existsSync } from "node:fs"
import { addControl, createConfig, removeControl } from "./config-edit.ts"
import type { Source } from "./sources.ts"
import { defaultConfigPath, writableDocuments } from "./targets.ts"

export type ToggleResult =
  | { ok: true; file: string }
  | { ok: false; error: string }

export interface DisableInput {
  id: string
  scope: "global" | "project"
  sources: readonly Source[]
  location: string
  globalDir: string
  confirmCreate?: () => Promise<boolean>
}

export interface EnableInput {
  id: string
  scope: "global" | "project"
  sources: readonly Source[]
}

export async function disablePlugin(input: DisableInput): Promise<ToggleResult> {
  try {
    const documents = writableDocuments(input.sources, input.scope)
    const existing = documents.find((document) => document.path && existsSync(document.path))

    if (existing?.path) {
      addControl(existing.path, input.id)
      return { ok: true, file: existing.path }
    }

    if (input.scope === "project") {
      if (!input.confirmCreate) {
        return { ok: false, error: "No writable project config was found." }
      }
      const confirmed = await input.confirmCreate()
      if (!confirmed) return { ok: false, error: "Cancelled." }
    }

    const file = defaultConfigPath(input.scope, input.location, input.globalDir)
    if (existsSync(file)) {
      addControl(file, input.id)
    } else {
      createConfig(file, input.id)
    }
    return { ok: true, file }
  } catch (error) {
    return { ok: false, error: messageFor(error) }
  }
}

export async function enablePlugin(
  input: EnableInput,
): Promise<{ ok: true; files: string[] } | { ok: false; error: string }> {
  try {
    const documents = writableDocuments(input.sources, input.scope)
    if (documents.length === 0) {
      return { ok: false, error: "No writable config was found." }
    }

    const files: string[] = []
    for (const document of documents) {
      if (document.path && removeControl(document.path, input.id)) {
        files.push(document.path)
      }
    }
    return { ok: true, files }
  } catch (error) {
    return { ok: false, error: messageFor(error) }
  }
}

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
