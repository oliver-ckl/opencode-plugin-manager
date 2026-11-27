import type { PluginInfo } from "@opencode/client"
import type { Declaration, DocumentSource } from "./sources.ts"

export type Scope = "global" | "project" | "external" | "server"

export type RowStatus =
  | {
      kind: "on"
      reloadPending: boolean
      pending?: {
        scope: Scope
        reason: "exact" | "wildcard"
        pattern?: string
      }
    }
  | { kind: "failed"; error: string }
  | { kind: "off"; scope: Scope; reason: "exact" | "wildcard"; source?: DocumentSource; pattern?: string }
  | { kind: "off-in-project"; reason: "exact" | "wildcard"; source?: DocumentSource; pattern?: string }
  | { kind: "shadowed"; by: Scope }
  | { kind: "not-loaded" }
  | { kind: "server-only" }

export interface PluginRow {
  id: string
  scope: Scope
  declarations: Declaration[]
  localPath?: string
  server?: PluginInfo
  status: RowStatus
  features: string[]
  configEnabled: boolean
  globalConfigEnabled: boolean
  projectOverride: boolean
  canToggleScope: boolean
  canToggleProject: boolean
  detail: string
}
