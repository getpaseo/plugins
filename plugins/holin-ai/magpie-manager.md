# Magpie

A Paseo panel for managing a local [Magpie](https://usemagpie.ai/docs/start) installation. It lets you switch models, share skills and other resources, resume sessions, manage Magpie community plugins and view usage for Pi, Codex and Claude Code from the desktop or mobile app. The panel has an English and a Chinese interface; choose the language under Settings → Language.

## Before you install

The plugin does not include Magpie. Install Magpie on the machine that runs the Paseo daemon, turn on its local web service, and give the plugin the web key through the `MAGPIE_WEB_KEY` environment variable or the file `~/.config/magpie/paseo-web-key`. The setup guide in the plugin's repository (`docs/setup.md`) walks through this. The plugin talks to Magpie on `127.0.0.1:3430` and `127.0.0.1:3425` by default.

## What you can do

- **Agents:** connect or disconnect Pi, Codex and Claude Code, and choose each one's model and thinking level.
- **Providers and models:** add providers, test them, edit API keys, and pick models.
- **Profiles:** save the current agent settings and switch back later.
- **Resource library:** distribute skills, MCP servers, instructions, hooks and subagents to your agents.
- **Sessions:** browse sessions, copy a resume command, move a session to another agent, or relocate Claude Code project sessions after previewing the change. A trash page lists deleted sessions so you can restore or purge them.
- **Plugins:** see the community plugins installed in Magpie, turn them on or off, and open their pages.
- **Usage:** charts, request logs and provider balances.

## Access and actions to know about

- It runs the local `magpie` command and calls Magpie's web API with your web key. Only a fixed set of API paths is allowed, and every request stays on the local machine unless you point `MAGPIE_WEB_ORIGIN` or `MAGPIE_GATEWAY_ORIGIN` elsewhere.
- Provider API keys you enter are passed to Magpie to store.
- Some actions change or delete data in Magpie: removing providers, deleting or purging sessions, clearing the request log (a backup copy is kept next to it), and project relocation. These run only when you press the button (project relocation shows a preview first).
- **Automatic actions:** while the plugin runs, sessions that have been in Magpie's trash for more than 3 days are purged every 30 minutes. After Magpie is upgraded, a compatibility check creates missing Magpie data folders and backs up and fills in `library.json`, and, if the Magpie service is not running, starts it.
- **Software installs and updates:** the Context tools page can install `billion-context` or `context-mode` from npm into `~/.local` with scripts disabled, at versions fixed in the plugin. The Magpie page can run `magpie update` after you confirm a new version. Magpie's library page can also install RTK through Magpie.
- When you have turned on a context tool for an agent, the plugin adds a Node.js folder under `~/.local/share/paseo-magpie-manager` to that agent's `PATH` at launch.
- It keeps theme, language and recent-choice preferences in `~/.config/magpie/paseo-panel.json`.

Requires Paseo 0.15.0 or later.
