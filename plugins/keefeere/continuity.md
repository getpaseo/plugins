Continuity keeps a task going when its agent stops on a quota or rate-limit error. It moves the work to the next entry in a fallback chain. When that entry is another model of the same provider, it switches the model inside the same chat and asks the agent to continue. When it is another provider, it creates a new agent in the same workspace and gives it a copy of the recent conversation. Each chat gets a card for every switch, and a workspace panel links the chats in the chain. Paseo 0.16.0 or later is required on both the daemon and the app.

## Setup

Open the plugin's page in Settings and set the fallback chain. The default is Codex then Claude, and each entry can name a model, mode, and thinking level. You can add several entries for one provider with different models. Automatic failover needs at least two entries, and each fallback provider must be configured and ready in Paseo.

## Switching models in the same chat

Entries for the agent's own provider are tried first. A model that failed is skipped for a cooldown. The in-place switch has limits:

- A Paseo app must be open and connected to the host, because only the app can change a running agent's model. Without one, or when the provider refuses the model, the task continues in a new agent instead.
- The conversation must fit the next model's context window. A larger conversation continues in a new agent with a condensed handoff. You can set the largest conversation to switch in place for providers that do not report a context window.
- Compact ahead of time is off by default. When turned on, it sends `/compact` to the agent after a turn that leaves the conversation above that limit.
- Turn off Switch the model in the same chat to always get a new agent. A switch to another provider always creates a new agent, because the plugin cannot change the provider of an existing one.

## When it switches

- Quota exhaustion and rate limits trigger a switch by default. Provider overload is off until you turn it on.
- Canceled turns are ignored, and subagents are ignored unless you enable them in settings.
- Settings cover the cooldown for a failed provider, limits that stop a chain from switching repeatedly, and a title badge for the new chat.
- `/continuity` and the Command Center action start a switch by hand.
- A composer pill shows remaining quota for the current provider and warns when it runs low. It offers Compact & move to another provider in the chain, and nothing changes unless you use it.

## What is sent where

The next provider receives the original task, your latest request, the latest task list, and a bounded copy of the recent conversation and tool activity. Common credential patterns are replaced with `[REDACTED]`, but pattern matching cannot catch every secret, so treat the transcript as leaving the failed provider's session.

Optionally, you can name a separate summary provider and model. It receives the conversation first and writes a condensed summary that goes ahead of a recent excerpt limited to 15,000 characters. If the summary fails, the plain conversation is used.

Compact & move, and manual switches that request it, can write the handoff to `.paseo/continuity/` in the project instead. The folder ignores itself in git and the plugin does not delete the files.

The plugin makes no network requests of its own. It runs in the Paseo daemon and can read agent timelines, send messages to agents, and create agents in their workspaces.

*This plugin entry was imported from [paseo.cafe](https://paseo.cafe/plugins/paseo-continuity).*
