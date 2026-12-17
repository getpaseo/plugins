# Kubernetes Sandbox

Kubernetes Sandbox runs the agents, terminals and commands of Paseo workspaces you opt in inside Kubernetes pods. The Paseo daemon keeps the workspace and its file views. Each pod mounts the same worktree at the same path, so agents see the files you see.

Choose a sandbox profile under **New workspace → Execution**. The pod is created on first use and shared by the workspace's agents and terminals. Archiving the workspace, turning off its opt-in, or pressing **Stop sandbox** deletes the pod, and an idle timeout reclaims unused ones. The **Kubernetes Sandbox** screen lists pods and workspaces, lets you forward pod ports to the daemon host, and manages profile mounts and worktree setup.

## Setup

- An administrator must install the Gateway and backend controllers with Helm (Kubernetes 1.34 or later, shared storage for worktrees and Git data, and an HTTPS/HTTP2 endpoint the daemon can reach). The plugin does nothing useful without them. Follow the setup guide in the project repository.
- On the daemon host you need Paseo 0.18.0 or later and Node.js. In **Kubernetes Sandbox → Gateway**, enter the Gateway URL, the absolute path of a token file, and a CA file if the Gateway uses a private CA.

## Data access

- Talks to the Gateway you configure over HTTPS using the token from your token file. It makes no other network requests of its own.
- Mirrors the daemon's provider login files (such as Claude and Codex credentials) into a folder under the daemon home so sandboxes can use them read-only. Refresh tokens are removed, so a sandbox can use the current access token but cannot rotate yours.
- Reads the worktree and Git metadata to check checkouts before a sandbox starts, and can run a worktree setup command that you or your administrator configured.
- Installing the plugin runs `npm ci --ignore-scripts` from a committed lockfile and builds a small launcher script.

## Limits

Requires an administrator-run cluster. Agents in sandboxes reach Paseo's tools through the daemon's private MCP endpoint, which your administrator must expose.
