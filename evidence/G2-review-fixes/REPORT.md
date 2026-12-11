# G2 review fixes

Commits: `27e219b` (engine: findings 1, 3, 4), `32894a4` (daemon: findings 2, 6, 7), `8524170` and `d3757ca` (mcp client: finding 5), plus this report.

"Before" output for the daemon tests is in `daemon-before.txt` (new tests run against the unfixed code: 10 failed | 16 passed).

| # | Finding | Failing test before | Fix | After |
|---|---|---|---|---|
| 1 | Engine static server | `engine-g2.test.ts` "a malformed URL gets 400..." (`GET /%` threw URIError, uncaught exception; test timed out after 60 s), "a foreign Host header is refused", "only serves files under the webapp root, and only GET or HEAD" | `decodeURIComponent` in try/catch (400); Host must be `127.0.0.1:<port>` or `localhost:<port>` (403); GET/HEAD only (405); path must stay under the drawio webapp root (404); read stream errors destroy the response. Bridge is injected, never served. Default bind: `createEngine` passes `port: 0`, server listens on `127.0.0.1` (test "binds 127.0.0.1 on a free port", passed before and after, so it was already correct; note `new Engine()` alone defaults to 4801). | pass |
| 2 | Lock before Chrome | `lifecycle.test.ts` "two daemons started at once create only one engine" (created 2) | `DaemonOptions.engine` may be a factory, called after `acquireLock`. `main.ts` passes `loadEngine`. A throwing factory releases the lock (test). | pass (created = 1) |
| 3 | Page leak on failed open | `engine-g2.test.ts` "a failed open leaves no page behind" (context page count grew) | `open()` closes the new page on any failure; the page map is only set on success. | pass |
| 4 | Shared screenshot page | "concurrent screenshots of different files each render their own diagram" (a 400x40 and a 40x300 diagram; PNG sizes mixed up) | One render page per call, closed in `finally`; `renderPage` field removed. | pass (5 rounds of 2 concurrent shots, each PNG matches its own size) |
| 5 | MCP client | `client.test.ts`: no answer hung until test timeout; non-JSON line crashed the parser; `lockHolderAlive` did not exist; closed socket gave "connection closed" instead of a not-writable error | Per-call timeout (default 60 s, `DIAGENT_RPC_TIMEOUT_MS`) with message `daemon call <method> timed out after <ms> ms`, pending entry removed, late answers ignored; bad JSON line logged to stderr and skipped; `!socket.writable` and write callback errors reject; lock check parses `<pid> <start time>` and compares ps `lstart` like the daemon (bare pid still trusted while alive). | pass (13 tests) |
| 6 | Token in query string | `transport.test.ts` "the token in the query string is refused" (HTTP gave 200) | Removed the `?token=` branch in `authorized`: only the Authorization header or the `/open` cookie. The existing WebSocket test used `?token=` for its success case; it now sends the token as an Authorization header (its 401 and 403 assertions are unchanged). | pass |
| 7 | Engine closed on exit | `lifecycle.test.ts` "close closes the engine" (engine.close never called) and "fatal error" (no handler: process stayed up) | `EngineApi.close?()`; `Daemon.close()` closes the engine (once); also on failed HTTP listen. `main.ts`: SIGINT/SIGTERM, `uncaughtException` and `unhandledRejection` call `d.close()` then exit. `createEngine` closes the engine if `start()` fails after Chrome launched. | pass |

Notes on finding 7: real-process tests (spawn `main.ts` with the real engine, find Chrome by descendant pids of the daemon, check they are dead) for SIGTERM and idle shutdown already passed before the fix. Playwright installs its own exit hooks that kill the browser, so those paths were not leaking in practice; the engine is now closed explicitly anyway. The fatal-error test uses a test hook, `DIAGENT_TEST_FATAL_MS`, in `main.ts` that throws after a delay.

## Final suite output

```
packages/spec    Test Files 1 passed (1)   Tests 20 passed (20)
packages/bridge  Test Files 2 passed (2)   Tests 38 passed (38)
packages/mcp     Test Files 2 passed (2)   Tests 13 passed (13)
plugin           Test Files 1 passed (1)   Tests 108 passed (108)
apps/web (DIAGENT_WEB_PORT=4822)  Test Files 3 passed (3)   Tests 44 passed (44)
apps/daemon run 1  Test Files 6 passed (6)   Tests 42 passed (42)
apps/daemon run 2  Test Files 6 passed (6)   Tests 42 passed (42)
apps/daemon run 3  Test Files 6 passed (6)   Tests 42 passed (42)
pnpm typecheck   clean (tsc --noEmit, no output)
node evidence/E2E/e2e.ts   ran to the end: patch ok, get_diagram, screenshot image/png, "file on disk has cache label: true"
```

## Not fixed or open

- The MCP client does not retry or reconnect a call that timed out; the daemon may still apply it. Out of scope.
- `lockHolderAlive` is duplicated in `packages/mcp/src/client.ts` and `apps/daemon/src/daemon.ts` (mcp has no dependency on the daemon). Could share later.
