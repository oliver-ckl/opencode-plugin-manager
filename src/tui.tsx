import { Plugin } from "@opencode/plugin/tui"
import { PluginMenu } from "./ui/plugin-menu.tsx"

export default Plugin.define({
  id: "plugin-menu.tui",
  setup(context) {
    let visible = false

    const open = () => {
      if (visible) return
      visible = true
      context.ui.dialog.set({ size: "large", centered: true })
      context.ui.dialog.show(
        () => <PluginMenu />,
        () => {
          visible = false
        },
      )
    }

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "plugin-menu.open",
          title: "Plugin menu",
          group: "Plugins",
          palette: true,
          slash: { name: "plugin-menu" },
          run: open,
        },
      ],
    }))
  },
})
