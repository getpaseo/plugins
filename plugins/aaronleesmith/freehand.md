Run Microsoft Freehand as a Paseo provider. Choose a model for a new chat, watch command output, stop a turn, and reopen chats that you started from Paseo.

Use Paseo 0.19.3 or later. Set up Freehand with ACP support on the daemon host and configure its model connection. Choose Freehand in Paseo's model picker. **Default** uses your Freehand configuration. Reopened chats use their saved model. [Freehand ACP setup](https://github.com/microsoft/FreeHand/blob/main/docs/acp.md)

Freehand receives your prompts, images, and tool results and sends them to your configured model service. It stores native sessions and runs commands with the daemon user's access without asking Paseo for approval. Paseo can pass stdio and Streamable HTTP MCP servers to Freehand. Use workspaces and MCP servers you trust.

Provider Settings can check the public `freehand-ai` package on PyPI for stable releases. If you choose **Update**, Paseo runs Freehand's updater on the daemon host. Freehand uses its existing installer to fetch and apply the update.
