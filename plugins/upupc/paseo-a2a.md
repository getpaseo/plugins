Paseo A2A lets other agents and tools use the agents on your Paseo daemon through the Agent2Agent (A2A) protocol. It serves an Agent Card and accepts tasks over JSON-RPC, HTTP+JSON and server-sent events. Each task runs as a normal Paseo agent session, so you can follow it in the app.

## Setup

Open the plugin's settings page, choose a workspace directory, provider, model and permission mode, then turn on **Enable listener** and save. The listener starts disabled and, once enabled, listens on `127.0.0.1` at port 18765. Create a device token for each client in the settings page. Clients send it as `Authorization: Bearer <token>`. A token is shown once when it is created, and rotating or revoking it takes effect on the next request.

To accept connections from other machines, set the bind address to `0.0.0.0`, set the client access URL to your HTTPS address, and upload a PEM file with a certificate and private key or generate a self-signed one. Generating a certificate needs OpenSSL on the Paseo host.

## What it can access

Any client with a valid token can start tasks that run agents in the configured workspace under the permission mode you selected. Codex uses Default Permissions unless you choose Full Access. Keep tokens private and revoke ones you no longer use.

The plugin connects to the local Paseo daemon with the daemon password file and keeps its settings, token digests and session mappings in a SQLite file under the Paseo home directory. It can call the `paseo` command to import sessions from an older A2A service, and migration from that service is a separate command in the repository.
