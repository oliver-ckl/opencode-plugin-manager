import { Plugin } from "@opencode/plugin/tui"
import { PluginMenu } from "./ui/plugin-menu.tsx"

export default Plugin.define({
  id: "plugin-menu.tui",
  setup(context) {
    let previous = context.ui.router.current()

    const open = () => {
      const current = context.ui.router.current()
      if (current.type === "plugin" && current.name === "plugin-menu") return
      previous = current
      context.ui.dialog.clear()
      context.ui.router.navigate({ type: "plugin", name: "plugin-menu" })
    }

    const close = () => context.ui.router.navigate(previous)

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

    return context.ui.router.register({
      name: "plugin-menu",
      render: () => <PluginMenu onClose={close} />,
    })
  },
})
