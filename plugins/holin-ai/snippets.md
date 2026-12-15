Paseo Snippets is a snippet library for commands and agent prompts. Save text once, search it, fill in `{{variables}}`, then send it to an agent, paste it into the composer or write it to a terminal.

## What you can do

- Group snippets, search by name, tag or content, and sort by name, creation time or recent use.
- Write placeholders such as `{{test_file}}` or `{{area}}`. The plugin asks for the values and shows the final text before use. The last values you entered for a snippet are remembered for the current session.
- **Run** sends the snippet as a message to the selected agent, or writes it to the selected terminal and presses Enter. **Paste** only puts it into the agent's composer, or into the terminal without Enter, so you can edit it first. A menu option sends the same message to every visible agent in the workspace.
- Export the whole library as JSON and import it elsewhere. Import merges by ID and skips exact duplicates.

On phones the plugin offers a standalone library for managing snippets, filling variables and copying the result. Running and pasting happen on desktop and web.

## Data and limits

- Snippets are stored as plain text in `$PASEO_HOME/plugin-data/paseo-snippets/snippets.json` on the daemon host, shared by all workspaces on that daemon. Do not store secrets in them.
- Variables are substituted as written, without escaping. A snippet pasted into a terminal runs any line breaks it contains.
- The plugin makes no network requests. Text only leaves it when you send it to an agent or terminal.
- The interface and screenshots are in Chinese.
