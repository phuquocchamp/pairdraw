# F5: Diagent branding in the tab editor, daemon lock robustness

## Files changed
- apps/web/src/server.ts: rewrites drawio's index.html head and splash, serves the brand kit from `assets/brand` under `/brand/` (read at runtime, nothing copied), `/favicon.ico`, manifest, `/about.html`, `/NOTICE.txt`, `/licenses/drawio-LICENSE` (= vendor/drawio/LICENSE). Port from `DIAGENT_WEB_PORT` (default 4803).
- apps/web/src/brand.js (new, appended to PreConfig.js): app name, logo, About action, drops drawio.com and GitHub links, replaces the product name in UI strings, neutralizes the "?" help icons.
- apps/web/src/diagent-config.js: added `diagentOnLoad` hook.
- apps/web/src/brand/{brand.css,about.html,manifest.json} (new). Placeholder mark deleted.
- apps/web/test/brand.test.ts (new, 6 tests); helpers.ts, editor.test.ts, keys.test.ts: port taken from `DIAGENT_WEB_PORT`.
- NOTICE (repo root).
- apps/daemon/src/daemon.ts: lock holds `<pid> <ps lstart>`; a live pid with another start time is stale. A bare pid (old lock) is still trusted while alive. Start time is computed before the lock file is created, otherwise a half-written empty lock reads as stale (this broke the six-daemon race test on the first try).
- apps/daemon/test/transport.test.ts: new test "reused pid" (lock names the test runner's own live pid with start time 1970; new daemon takes over, rewrites the lock, a second daemon is refused).

## Brand mapping (assets/brand/README.md)
App icon 24 px mark: `svg/mark.svg`, `svg/mark-white.svg` under `.geDarkMode`, transparent tile (orange tile removed), 32x36 box gives clear space. Favicon: `favicon.ico`, `png/icon-32.png`, `png/icon-192.png`, apple-touch `png/apple-touch-icon.png`. Manifest: icon-192, icon-512, icon-maskable-512. Splash: mark.svg. About: `logo-horizontal.svg` / `-white` (prefers-color-scheme). Tests compare served bytes with the files in assets/brand.

## Tests (real output in web-vitest-output.txt and daemon-vitest-output.txt)
```
apps/web   (DIAGENT_WEB_PORT=4814): Test Files 3 passed (3), Tests 44 passed (44)   # 38 existing + 6 new
apps/daemon: Test Files 2 passed (2), Tests 20 passed | 1 skipped (21)             # incl. new reused-pid test
tsc --strict over apps/web src/server.ts + test/*.ts: clean
```
Daemon: engine.test.ts "round trip" failed once mid-run (engine.ts, not my files) and passed on the next runs.

## Not rebrandable without touching core
- Confluence/Google-admin-only strings still contain `DRAWIOCONFIG`, `drawio-` group prefix, `ac.draw.io`; unreachable in this offline, local-only editor (visible text elsewhere is replaced).
- The `.drawio` file extension and `application/vnd.jgraph.mxfile` type are format identifiers, kept.
- `Help > Keyboard Shortcuts` sheet, dialogs not opened by the tests (Export, Confluence, Google, plugin dialogs) are covered only by the resource-string rewrite, not by DOM tests. Menus File/Edit/View/Arrange/Extras/Help (top level), shortcuts and Properties dialogs are asserted clean.
- Brand work is done at runtime, so `vendor/drawio/src/main/webapp/index.html`, `images/`, `js/app.min.js` still contain drawio branding on disk; only the served response is rewritten.
- Other drawio entry pages (`open.html`, `export3.html`, etc.) are not rebranded.

## Screenshots (1440x900)
brand-editor.png, brand-about.png, lock-tests.png
