Follow live captions in chat, ask your agent about the discussion and stop the meeting to request a timestamped summary. Cancel keeps confirmed captions without requesting a summary.

## Before recording

Use the computer where the meeting takes place. You need Git, npm and Node.js 22.16 or later. Setup downloads native helpers from GitHub and checks their release hashes.

- Apple Silicon requires macOS 14.2 or later. Gatekeeper may block the unnotarized beta.
- Linux desktop support is in beta for x64 and ARM64. You need glibc 2.39 or later, PulseAudio or compatible PipeWire, pactl, parec and Zenity.

Open **Meeting Notes** in the chat toolbar. Choose Cohere or Cohere Nano and download the model from Hugging Face for local transcription. Get permission from participants before recording. Approve capture on the host computer. You can include system audio alongside the microphone.

## Where the data goes

The plugin keeps Markdown transcripts in the meeting-notes folder under your Paseo home directory. Connected clients can read captions. Questions and summaries can send transcript text to your agent’s model provider.

Experimental Claude Voice reads Claude Code credentials from the host keychain or credentials file and sends audio to Anthropic when you choose **Record and Send**. Use local transcription unless you have permission to use those credentials with this integration.
