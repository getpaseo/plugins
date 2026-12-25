Herald speaks one sentence aloud when an agent needs you, and lists everything waiting in the **Herald** screen, opened from the sidebar. It announces questions, plan approvals, tool permission requests, finished turns and errors, and also leaves the sentence as a card in the agent's conversation so you can replay it.

Use **Cmd+F** or **Ctrl+F** in Herald to find text in cards. Press Enter to step through matches or Escape to close the search.

The sidebar badge counts waiting agents. Finished turns appear only when Herald recorded them; questions, permissions and errors can still appear when Herald did not see the original event. Press the badge for a quick list, then choose an agent to open Herald at its card.

For each event a short-lived helper agent writes the sentence with a model you choose (Claude Haiku 4.5 by default). The helper session is deleted once the sentence is written, which you can turn off.

What is sent: for a finished turn, the helper receives your last message and what the agent said after it. For a question or permission request, it receives the question and choices or the command. This text goes to the provider of the model you chose, using your own provider credentials. The prompt can be edited.

Setup and limits:

- Paseo 0.16.0 or newer on the daemon and the device running the app.
- The `paseo` command on the daemon's `PATH`. Herald uses it only to delete helper sessions, and without it they accumulate.
- Speech plays on the device running the app. The desktop app speaks on its own, and a browser tab speaks after you press **Test voice** once. Phones cannot speak from a plugin, but Herald can vibrate. The default voice comes from the `say` command on a Mac daemon. On any daemon you can instead choose local Kokoro speech: install [`kokoro-cli`](https://pypi.org/project/kokoro-cli/) and run `kokoro setup` once to download its voice model (about 121 MB). Herald runs `kokoro` only after you choose it, and Kokoro may download missing models the first time it runs. Without either, Herald uses the browser's voice.

Settings let you switch speech on or off per device, pick the voice and speed, choose which kinds of event are announced, and set the summary model and prompt. Agents started by another agent are off by default, so you hear the parent's announcement rather than two.

*This plugin entry was imported from [paseo.cafe](https://paseo.cafe/plugins/herald).*

With multiple hosts connected, Herald combines their waiting lists. Each card opens the agent on its original host. Install Herald on each host where you want summaries and speech replay.
