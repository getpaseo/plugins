Defer queues a message to an agent and delivers it after a delay (up to 30 days), at a local clock time, or when the agent's provider usage window next resets. When a message is due, Defer waits for the agent to be idle. The queue lives on the daemon and survives reloads, restarts and closing the app.

Queue messages from the **Defer** button, `/defer 2h <message>`, Command Center, or the **Deferred** sidebar. On Paseo 0.16 and newer, **Defer** is a clock button in the composer toolbar; on a phone-width window and on older Paseo, it is a pill above the message box. Choose a delay, a local time with an optional `YYYY-MM-DD` date, or **Session reset**. For **Session reset**, the option shows when your provider's usage window resets and how much of it is used. Edit, push back by 10 minutes, send now, or cancel a message until delivery starts. Defer takes the text you typed in the composer. On Paseo 0.16 and newer, it empties the prompt box once the message is queued, unless you changed the box in the meantime. On older Paseo, clear the original yourself to avoid also sending it immediately; on iOS, enter the message in Defer.

Each queued message appears in its chat as a card with its send time and a live countdown. A message that could not be sent stays visible with the reason and a **Send again** option. Send now only moves the time to now; the message still waits until the agent is idle. If the plugin stops mid-send, the message is marked **Not sent** instead of being retried, so it can't arrive twice.

Workspaces with waiting or sending messages get a blue **Deferred** label until their last queued message settles. The composer button or pill shows the next send time and the number of waiting messages. In **Settings → Plugins → Defer → Display**, you can show the button or pill on every session, only while messages wait, or never, and hide the sidebar entry. Command Center and `/defer` keep working when it is hidden.

Interactive Claude and Codex sessions receive tools to list their own active deferred messages and schedule requested follow-up messages for themselves. These tools become available on the next idle session open after installing or reloading; history-only opens receive none. Set the agent label `plugin-tools/enabled` to `"false"` to opt out. A scheduled message uses the same queue and idle-delivery rules as the UI, and the agent's calls show as one-line rows in the chat.

Data and access:

- Message text, settings and queue/label/timeline journals are stored on the daemon host.
- Delivery goes through your Paseo daemon, which passes the message to its target agent and selected provider. A **Deferral details** context attachment includes the trigger, queue time, scheduled time, usage reset when applicable, actual send time and elapsed/late duration.
- Delivery normally reuses Paseo's own authenticated plugin connection. Just after a daemon restart, before Paseo has supplied that connection, a password-protected daemon is reached by reading `PASEO_PASSWORD`, `PASEO_PASSWORD_FILE` or `~/paseo-hub/secrets/daemon-password`; the plugin does not log or store the password.
- Taking a composer draft reads the live prompt on Paseo 0.16 and newer, or the app's draft storage on your device on older Paseo, only when you ask for Defer.

Requires Paseo 0.14.0 or newer. The fallback connection used just after a restart needs the daemon's own client library; on hosts that do not expose it, provider usage and delivery wait until Paseo supplies its own connection.
