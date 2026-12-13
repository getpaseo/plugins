Slash Commands turns Markdown files into reusable prompts that you run by typing `/name` in the Paseo composer. Commands appear in autocomplete next to your agent's own skills.

Each command is a Markdown file in `~/.config/paseo-commands/` on the daemon host, and the file name becomes the command name. You can also create, edit, duplicate, rename and delete commands in Settings, under Plugins, then Slash Commands. Settings can add two example commands, `/ponytail-review` and `/ponytail-audit`, and does not overwrite existing files.

Templates support `$ARGUMENTS` for everything typed after the command, and `$1`, `$2` and so on for single words or quoted phrases. A command can also carry an agent preset in its file header (provider, model, mode and thinking level). When you pick that command in a new agent, Paseo applies the preset before it fills in the prompt. Existing agents keep their current settings unless you choose to apply the preset.

Existing OpenCode command files can be copied into the folder. The plugin ignores OpenCode's agent and model headers and rejects templates that contain shell blocks.

Data access: the plugin reads and writes only the command files in that folder on the daemon host, and it makes no network requests. Commands belong to the user of the daemon host, so each host has its own set.

Limits: commands are not run when a message has attachments, and in a new agent or workspace you must click the wand to expand a typed command before sending. Paseo clears the composer before it runs a command and does not restore the text if the command fails.
