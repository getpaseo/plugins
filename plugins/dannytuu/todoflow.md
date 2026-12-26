Track a task across several agent conversations in the Paseo sidebar. Link conversations to a task card, check progress and jump back into a conversation. Archived conversations stay linked and stop syncing.

Manual tracking works without an AI account. TodoFlow stores tasks on the daemon host and reads linked conversation history. It uses Git to identify projects.

For AI summaries, reuse a signed-in Paseo provider or configure a custom model endpoint. Sync can send conversation excerpts and project context to that provider or endpoint. Automatic sync is on by default once a model is configured. Public endpoints receive conversation and task content by default. Local or private endpoints may also receive directory names, Git status, recent commits and README excerpts. Choose **Manual with review** to inspect each request before sending it. **Manual one-click** sends it as soon as you select AI sync.

Enter custom API keys in TodoFlow settings. Keys saved through settings use Windows DPAPI on Windows and a private, unencrypted file on Unix.
