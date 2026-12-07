LowRefusal Usage shows your API credit, account tier, concurrent requests, and per-minute request limit in Paseo's Usage panel.

Set `LOWREFUSAL_API_KEY` in the Paseo daemon's environment. Restart the daemon after setting the key. Use a key from the [LowRefusal dashboard](https://lowrefusal.com/dashboard/keys).

When Paseo requests usage, the plugin sends the key to `https://lowrefusal.com/v1/me` to read account limits. It uses one account per daemon and does not read session content.
