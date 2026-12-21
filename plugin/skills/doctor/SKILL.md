---
description: Check that Pairdraw can run on this machine (Node, Chrome, draw.io download, daemon) and explain any problem. Use when the user runs /pairdraw:doctor, or when a Pairdraw tool fails to start or times out.
---

# Pairdraw doctor

1. Run `pairdraw doctor` with the Bash tool and read the output. Each line starts with `[ok]`, `[info]` or `[FAIL]`.
2. Explain the result in plain words, one short line per check. Do not paste the raw output.
3. For every `[FAIL]`, say the fix:
   - Node too old: install Node 22 or newer from https://nodejs.org, then restart Claude Code.
   - `playwright-core` missing: Claude Code installs it when it installs the plugin and needs `npm` on PATH. Run `claude plugin uninstall pairdraw@pairdraw` and `claude plugin install pairdraw@pairdraw` again.
   - Chrome missing: install Google Chrome from https://www.google.com/chrome/. Pairdraw uses the installed Chrome and does not download a browser.
   - A `last daemon start: error` line: it has the reason. A failed draw.io download is usually the network; retrying the diagram call tries again.
4. `[info] draw.io ... is not downloaded yet` is normal before the first diagram call. The first call downloads about 55 MB, once, and waits for it. Tell the user that this is expected.
5. If every check is `[ok]` and a tool still fails, ask for the error text and check `~/.pairdraw/run/daemon.log`.

Do not edit any file and do not stop a running daemon.
