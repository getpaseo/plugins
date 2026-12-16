MCP Proxy keeps your Model Context Protocol (MCP) connections open on the Paseo daemon and shares their tools with every agent. Connect an MCP once, then choose what each project can use instead of configuring it in every agent.

## What you can do

- **Overview** lists every MCP with its scope (global or project), connection health and tool count. The sidebar badge counts MCPs that need sign-in.
- **MCPs** adds, edits, pauses and disables servers. Project settings can override or hide a global server and can disable individual tools.
- **Activity** shows the last 100 connection events. Arguments, results and credentials are left out.
- **Agent instructions** (up to 500 characters per MCP) tell agents when to use a connection. New interactive sessions receive them once.
- **Disconnect** stops a connection on this daemon without removing its saved credentials.

MCPs can use Streamable HTTP, legacy SSE or a local command (stdio). Authentication can be none, an API key sent as a header or environment variable, or browser sign-in with OAuth.

## Setup

Open **MCP Proxy** from the sidebar or the Command Center and choose **Add MCP**. Global settings live in `config.json` under the plugin's folder in the Paseo home, and project settings live in `.paseo/plugins/mcp-proxy/config.json` in the project. The UI and the files use the same format. Servers can read keys from daemon environment variables or `.env` files.

## Data and permissions

- Local stdio MCPs run as commands on the daemon host with the daemon's access. A project's definition runs only after you review and approve it for that project path; changing the definition needs a new approval, but changes to the executable's contents do not.
- The plugin connects to the MCP and OAuth endpoints you configure. OAuth sign-in opens a loopback listener on `127.0.0.1` for up to five minutes to receive the callback.
- API keys, OAuth tokens, manual OAuth client secrets and approvals are stored unencrypted in a private file (mode 0600) in the plugin's data directory on the daemon host. Keep secrets out of URLs and command arguments, and use HTTPS for remote servers.
- Only the environment variables a definition names are passed to its server.
- Tools from connected MCPs are available to your agents, so connect only servers you trust.
