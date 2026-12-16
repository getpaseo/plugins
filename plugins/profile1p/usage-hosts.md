# All Hosts Usage

Shows the usage of every connected Paseo host in one dialog, so you can see how much of each model account's limit is used and what balance is left without switching hosts.

- **One dialog for all hosts.** Usage is grouped by host, then by model account, with quota windows, balances and other readings listed underneath. Open it from the summary at the bottom of the sidebar.
- **Pinned sidebar summary.** The sidebar summary shows each host's main limit by default, as a progress bar with a percentage and a short period label such as `5h` or `wk`. Pin or unpin any reading to choose what appears there.
- **Collapse and reorder.** Collapse a host, and drag hosts or model accounts to put them in the order you want.

## Data and limits

- Usage comes from the usage information each of your hosts already reports to Paseo. The plugin makes no network requests of its own.
- Pins and ordering are stored only on the current device and hold identifiers, not account names, emails or credentials.
- Refreshes every 5 minutes while Paseo is visible (every minute while a source reports an error) and stops in the background. An offline host keeps its last readings and is marked offline.
- Interface languages: English and Simplified Chinese.
- Requires Paseo 0.21.3 or later.
