Forge Desk brings issues, pull requests, code review, and milestones into a Paseo workspace tab or the Explorer. Browse changes by file or commit, leave inline feedback, and check CI before merging. The interface is in Simplified Chinese.

Requires Paseo 0.16 or later. Add a GitHub.com, Forgejo, or Gitea connection in the plugin settings. Use a token with access to the repositories and actions you need. For GitHub.com, you can also use GitHub CLI credentials on the daemon host. Forge Desk detects matching Git remotes in the workspace or lets you search the connected account's repositories.

The daemon stores tokens entered in settings in a local configuration file with owner-only permissions. You can also reference a token from the daemon environment. Forge Desk sends repository requests, comments, reviews, and attachments to the selected service using that connection.

Git is used to detect workspace remotes and to clean up an eligible GitHub source branch if you select that option during merge. On the web, choose a local image to attach. On iOS and Android, select a visible file in the daemon workspace. GitHub image uploads depend on the credentials accepted by its attachment service.
