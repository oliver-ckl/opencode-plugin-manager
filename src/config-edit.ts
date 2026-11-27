import {
  applyEdits,
  findNodeAtLocation,
  modify,
  parse,
  parseTree,
  type FormattingOptions,
  type Node,
  type ParseError,
} from "jsonc-parser"
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"

export function addControl(filePath: string, id: string): void {
  const text = readFileSync(filePath, "utf8")
  parseOrThrow(text)
  const formattingOptions = formattingFor(text)
  const pluginsNode = pluginsNodeOrThrow(text)

  if (pluginsNode?.type === "array") {
    const exists = (pluginsNode.children ?? []).some(
      (child) => child.type === "string" && child.value === `-${id}`,
    )
    if (exists) return

    const edits = modify(text, ["plugins", -1], `-${id}`, {
      formattingOptions,
      isArrayInsertion: true,
    })
    writeAtomic(filePath, keepTrailingNewline(text, applyEdits(text, edits), formattingOptions))
    return
  }

  if (pluginsNode) throw new Error("plugins must be an array")

  const edits = modify(text, ["plugins"], [`-${id}`], { formattingOptions })
  writeAtomic(filePath, keepTrailingNewline(text, applyEdits(text, edits), formattingOptions))
}

export function removeControl(filePath: string, id: string): boolean {
  const original = readFileSync(filePath, "utf8")
  const formattingOptions = formattingFor(original)
  let text = original
  let removed = false

  while (true) {
    const pluginsNode = pluginsNodeOrThrow(text)
    if (!pluginsNode || pluginsNode.type !== "array") break

    const children = pluginsNode.children ?? []
    const index = children.findIndex(
      (child) => child.type === "string" && child.value === `-${id}`,
    )
    if (index === -1) break

    const edits = modify(text, ["plugins", index], undefined, { formattingOptions })
    text = keepTrailingNewline(original, applyEdits(text, edits), formattingOptions)
    removed = true
  }

  if (removed) {
    parseOrThrow(text)
    writeAtomic(filePath, text)
  }
  return removed
}

export function createConfig(filePath: string, id: string): void {
  if (existsSync(filePath)) throw new Error(`${filePath} already exists`)
  const content = `${JSON.stringify(
    {
      $schema: "https://opencode.ai/config.json",
      plugins: [`-${id}`],
    },
    null,
    2,
  )}\n`
  mkdirSync(dirname(filePath), { recursive: true })
  writeAtomic(filePath, content)
}

function parseOrThrow(text: string): unknown {
  const errors: ParseError[] = []
  const value = parse(text, errors, { allowTrailingComma: true, disallowComments: false })
  if (errors.length > 0) {
    const error = errors[0]
    throw new Error(`Invalid JSONC at offset ${error.offset}: ${error.error}`)
  }
  return value
}

function pluginsNodeOrThrow(text: string): Node | undefined {
  const errors: ParseError[] = []
  const root = parseTree(text, errors, { allowTrailingComma: true, disallowComments: false })
  if (errors.length > 0 || !root) {
    const error = errors[0]
    throw new Error(
      error ? `Invalid JSONC at offset ${error.offset}: ${error.error}` : "Empty config document",
    )
  }
  return findNodeAtLocation(root, ["plugins"])
}

function formattingFor(text: string): FormattingOptions {
  const eol = text.includes("\r\n") ? "\r\n" : "\n"
  const match = text.match(/(?:\r?\n)([ \t]+)\S/)
  if (!match) return { insertSpaces: true, tabSize: 2, eol }
  const indent = match[1]
  return indent.startsWith("\t")
    ? { insertSpaces: false, tabSize: 1, eol }
    : { insertSpaces: true, tabSize: indent.length, eol }
}

function keepTrailingNewline(
  original: string,
  next: string,
  formattingOptions: FormattingOptions,
): string {
  if (original.endsWith("\n") && !next.endsWith("\n")) {
    return next + (formattingOptions.eol ?? "\n")
  }
  return next
}

function writeAtomic(filePath: string, content: string): void {
  const mode = existsSync(filePath) ? statSync(filePath).mode & 0o777 : 0o644
  const temp = join(dirname(filePath), `.${basename(filePath)}.${process.pid}.${Date.now()}.tmp`)

  try {
    writeFileSync(temp, content, { mode })
    renameSync(temp, filePath)
  } catch (error) {
    try {
      unlinkSync(temp)
    } catch {
      // Best effort cleanup; the original error is the useful one.
    }
    throw error
  }
}
