Tuist Sandboxes gives each controller and Tuist account one Linux and one macOS machine. Each starts with an empty workspace. Clone your project and sign in to Codex on the remote machine. Your local repository and model credentials stay on your computer.

## Set up the controller

Use Node.js 24 and Paseo 0.23 or later. Set `TUIST_ACCOUNT_HANDLE` in the daemon environment to the account that will pay for compute. Sign in with `tuist auth login` or provide a `TUIST_TOKEN` with `account:sandboxes:write`. The plugin sends the token to Tuist or your configured `TUIST_URL`.

## Manage machines

Create or resume a sandbox from the sidebar. Setup installs Paseo and Codex through npm on the remote host when needed and pairs it over the encrypted relay. The controller stores machine and workspace identifiers locally. Anyone with daemon management access can operate these machines.

On macOS, **Simulator** boots an iPhone if necessary and runs serve-sim through npx. Keep the preview URL private because it contains access credentials.

**Pause** stops compute charges and preserves files. Closing Paseo or uninstalling the plugin leaves machines in place. Sessions last up to six hours. **Delete** permanently removes the machine and its files.
