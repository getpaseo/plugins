GitHub Integration adds a **GitHub** screen to Paseo that lists the open pull requests, issues and discussions you are involved in, plus your GitHub Projects boards. You can read an item, approve or merge a pull request, edit labels, or send an issue or pull request to a new Paseo agent.

It needs Paseo 0.21.2 or newer and the `gh` CLI installed and authenticated on the daemon machine. The plugin runs `gh` for every query and acts as whichever GitHub account `gh` is logged in as. The Projects view also needs the `read:project` scope on that login, and the screen shows the `gh` command that adds it. You can add watched owners (organizations or users) in the settings to include their open items beyond the ones that involve you.

It reads from GitHub through `gh`, and writes to GitHub only when you act: approve, merge or edit a label. Send to chat creates a Paseo workspace and agent with a prompt template you choose.

To show images in comments, the daemon loads GitHub attachment URLs. It reads your `gh` token and sends it only to `github.com/user-attachments` and `raw.githubusercontent.com`; redirects to signed storage are fetched without it. The token is kept in memory for five minutes and never written to disk.

Board data is cached under the user's XDG state directory (mode 0600), and settings and prompt templates are stored in the Paseo home folder.
