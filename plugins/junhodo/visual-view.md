Visual View lets agents answer with diagrams, charts and small interactive apps that render live in the chat. It renders three kinds of code block in agent answers:

- `mermaid`: diagrams in Paseo's colors. Hovering or tapping a flowchart node highlights its connections.
- `vega-lite`: charts with hover tooltips and any sliders, dropdowns or checkboxes the chart binds to its parameters.
- `view`: a small Preact component for calculators, simulators and scenario switchers.

The rest of the answer renders as usual. A Source button on each view shows the code the agent wrote, and a diagram that fails to parse shows its source and the error.

## Agent instructions

By default the plugin adds about 700 tokens of instructions to every interactive agent session on the host, so agents know when and how to use these blocks. The instructions are sent to the agent's model provider with the rest of the system prompt. You can turn them off in the plugin settings, and rendering keeps working. Agents over ACP do not receive system instructions, so they draw only when asked, and Codex needs version 0.121 or later to receive them.

On every start the plugin writes a longer template guide to `visual-view/interactive.md` in the Paseo home directory. The instructions point agents to that file. It is the only file the plugin writes.

## Where views run

Each view runs in a sandboxed frame with scripts allowed and no access to Paseo or its storage. The `view` code and Vega-Lite expressions in a block are written by the agent and run inside that frame. The sandbox does not restrict network requests from the frame, so treat a view like any other agent-written code you choose to look at. Vega, Vega-Lite, vega-embed, Preact, htm and Mermaid are bundled with the plugin, so nothing is downloaded to render a view.

Views run in the desktop and web apps, and on iOS and Android with Paseo app 0.20 or later. Older phone apps show the source. Agents also state the key numbers in plain text so the answer still reads there.
