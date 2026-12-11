---
description: Check that Diagent can run on this machine (Node, Chrome, draw.io download, daemon) and explain any problem. Use when the user runs /diagent:doctor, or when a Diagent tool fails to start or times out.
---

# Diagent doctor

1. Run `diagent doctor` with the Bash tool and read the output. Each line starts with `[ok]`, `[info]` or `[FAIL]`.
2. Explain the result in plain words, one short line per check. Do not paste the raw output.
3. For every `[FAIL]`, say the fix:
   - Node too old: install Node 22 or newer from https://nodejs.org, then restart Claude Code.
   - `playwright-core` missing: Claude Code installs it when it installs the plugin and needs `npm` on PATH. Run `claude plugin uninstall diagent@diagent` and `claude plugin install diagent@diagent` again.
   - Chrome missing: install Google Chrome from https://www.google.com/chrome/. Diagent uses the installed Chrome and does not download a browser.
   - A `last daemon start: error` line: it has the reason. A failed draw.io download is usually the network; retrying the diagram call tries again.
4. `[info] draw.io ... is not downloaded yet` is normal before the first diagram call. The first call downloads about 55 MB, once, and waits for it. Tell the user that this is expected.
5. If every check is `[ok]` and a tool still fails, ask for the error text and check `~/.diagent/run/daemon.log`.

Do not edit any file and do not stop a running daemon.
