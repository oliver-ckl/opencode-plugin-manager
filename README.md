# Plugin Menu

A local OpenCode TUI plugin that lists installed plugins and toggles them on or
off globally, or just for the current project, without editing config files by
hand.

The immediate use case is A/B testing plugin bundles that register conflicting
skills, but the same control works for any non-builtin plugin.

See [docs/design.md](docs/design.md) for the full design.

## What it does

- `/plugin-menu` opens a lightweight dialog.
- Each row shows the plugin ID, scope, source, feature badges, and effective
  state.
- `space` toggles the plugin at the scope where it is installed.
- `p` turns a globally installed plugin off for the current project only.
- `r` refreshes from the OpenCode server and disk.
- `esc` closes the dialog.

The manager writes exact control entries such as `-superpowers` into the
`plugins` array. It never edits declarations, options, wildcards, or other
plugins' entries. Enabling removes exact controls; wildcards are displayed but
never rewritten.

## Install

The plugin lives at `~/.config/opencode/plugin-menu/` and is loaded explicitly
from `~/.config/opencode/cli.json`:

```json
{
  "plugins": ["./plugin-menu"]
}
```

It is TUI-only: no server part, no RPC, and no entry in `opencode.json(c)`.
That keeps the menu alive while the plugin config it just edited reloads.

## Scope and read-only behavior

- `Global` rows live under `~/.config/opencode`.
- `This project` rows live under the current location's config tree or its
  `.opencode/plugins` directory.
- `External` rows come from system, Console, or well-known config and are
  read-only.
- `Server only` rows have no local declaration and are read-only.
- A remote server, or a location that does not exist locally, makes the menu
  read-only.

The manager asks before creating a missing `<location>/.opencode/opencode.jsonc`
for a project override.

## Safety

- Only files the OpenCode server reports as loaded config documents are edited.
- JSONC comments, indentation, and trailing newlines are preserved.
- Invalid JSONC is refused and left untouched.
- Writes are atomic: a temporary file in the same directory replaces the
  original.
- No network calls, credentials, or new services.

## Limitations

- No install, uninstall, update, or version pinning. Use
  `opencode plugin add/remove/update` for that.
- Built-in plugins and TUI-only plugins in `cli.json` are not listed.
- Wildcard controls are not editable.
- A plugin that is off globally cannot be turned on for one project; that would
  require a bare-ID re-enable, which the manager deliberately does not write.
- Two clients editing the same config at the same instant can still lose a
  change. Atomic writes prevent corruption, not lost updates.
- Only exact `-id` controls are written. If a wildcard still disables a plugin
  after enabling, the row stays off and names the wildcard.
