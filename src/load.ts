import type { ConfigEntry, PluginInfo } from "@opencode/client"

export interface LoadPluginDataInput {
  getConfigs: () => Promise<ConfigEntry[]>
  getPlugins: () => Promise<{ data: PluginInfo[] }>
}

export interface PluginData {
  configs: ConfigEntry[]
  serverPlugins: PluginInfo[]
  runtimeError?: string
}

export async function loadPluginData(input: LoadPluginDataInput): Promise<PluginData> {
  const configs = await input.getConfigs()
  try {
    const result = await input.getPlugins()
    return { configs, serverPlugins: result.data }
  } catch (error) {
    return {
      configs,
      serverPlugins: [],
      runtimeError: error instanceof Error ? error.message : String(error),
    }
  }
}
