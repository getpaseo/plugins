Redrob Code is an AI coding agent from Redrob. This plugin adds it as an agent provider in Paseo, so you can pick **Redrob Code** when you start an agent and use it in Paseo's chats, worktrees and browser tabs. Model usage is billed to your Redrob console workspace.

## Setup

1. Install [Redrob Code](https://github.com/redrob-labs/redrob-code/releases/latest) on the machine that runs the Paseo daemon. On macOS, open the `.dmg` and move **Redrob Code** to Applications. On Windows, run the `-setup.exe` installer.
2. Sign in to your Redrob console workspace. A browser opens; approve the code in the console.

   ```bash
   # macOS
   "/Applications/Redrob Code.app/Contents/MacOS/redrob" providers login --provider redrob --method "Connect Redrob"
   ```

   ```powershell
   # Windows
   & "$env:LOCALAPPDATA\Redrob\bin\redrob.exe" providers login --provider redrob --method "Connect Redrob"
   ```

3. Start an agent and choose **Redrob Code**. The modes are `build` and `plan`.

## How it works

The plugin starts `redrob acp` on the daemon machine and talks to it over the Agent Client Protocol. It looks for `redrob` in `~/.redrob/bin`, then in the macOS app (`/Applications` or `~/Applications`) or the Windows install folder (`%LOCALAPPDATA%\Redrob\bin`), and then on `PATH`. This lets Paseo find it when launched from the Dock or Start menu.

## Data and access

Your prompts, files the agent reads and tool results go to Redrob Code, which calls models through the Redrob console. The plugin itself makes no network requests and has no client interface.

Paseo's browser tools are off by default and work only in the desktop app. When you turn them on in **Settings → Host → Tools & prompts → Browser**, Redrob Code receives them as MCP tools.

Requires Paseo 0.19.0 or later.
