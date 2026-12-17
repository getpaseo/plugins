在 Paseo 的用量面板查看 LowRefusal 的 API 余额、账户等级、并发请求数和每分钟请求上限。

请在 Paseo 守护进程的环境中设置 `LOWREFUSAL_API_KEY`，然后重启守护进程。您可以在 [LowRefusal 控制台](https://lowrefusal.com/dashboard/keys)创建密钥。

Paseo 查询用量时，插件会将密钥发送至 `https://lowrefusal.com/v1/me`，以读取账户限额。每个守护进程使用一个账户。插件不读取会话内容。
