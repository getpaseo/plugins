Commands adds slash commands to the agent composer for controlling the current agent: switch its model, mode, thinking effort, or a provider feature, apply a saved agent profile, rename the tab or workspace, cancel the running turn, resend the latest prompt, and insert another agent's ID into the prompt. Applying a profile refuses a profile for a different provider than the agent's. Individual commands can be turned off in settings. The plugin requires Paseo 0.16.0 or newer.

`/model`, `/effort` and `/mode` change the agent through Paseo's composer. For profiles, features, rename and cancel, the plugin's server side connects to the local Paseo daemon and sends the same requests the app uses. If the daemon requires a password, set `PASEO_PASSWORD` in the daemon's environment, and a command fails with a message naming the address if the daemon cannot be reached.

`/agent` lists the other agents in the same workspace that are not archived, background or internal, read from Paseo's agent list. Picking one, or passing its title or ID, inserts `paseo agent id: <id>` into the current prompt without sending it.

*This plugin entry was imported from [paseo.cafe](https://paseo.cafe/plugins/commands).*
