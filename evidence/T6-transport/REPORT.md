# T6 transport report

## Files
- apps/daemon/src/engine-api.ts: `EngineApi` interface + `FakeEngine` (in-memory, L0.dangling-edge error issue)
- apps/daemon/src/daemon.ts: `startDaemon()` (Unix socket 0600, pid lockfile, per-file serial queue, sessions, idle shutdown, HTTP + WS with bearer token and Origin check)
- apps/daemon/src/main.ts: entry (env: DIAGENT_HOME, DIAGENT_PORT default 4806, DIAGENT_IDLE_MINUTES default 30, DIAGENT_FAKE_ENGINE=1)
- apps/daemon/src/paths.ts, src/index.ts
- packages/mcp/src/client.ts (socket client, auto-start with backoff), src/index.ts (`createMcpServer`: get_diagram, patch_diagram, check_diagram, screenshot), src/cli.ts
- Tests: apps/daemon/test/transport.test.ts, packages/mcp/test/mcp.test.ts, apps/daemon/test/helpers.ts
- Evidence: demo.ts, demo-output.txt, test-daemon.txt, test-mcp.txt, shot.mjs, 01-transport-tests.png, 02-mcp-demo.png

## Commands
```
cd apps/daemon && ../../node_modules/.bin/vitest run --reporter=verbose
cd packages/mcp && ../../node_modules/.bin/vitest run --reporter=verbose
node evidence/T6-transport/demo.ts
tsc --noEmit (strict, nodenext) over src and tests: clean, except main.ts importing ./engine.ts which the other agent owns
```

## Test output (real)
```

 RUN  v5.1.2 /Users/qtphoang/Dev/Works/Indie/diagent/apps/daemon

 ✓ test/transport.test.ts > files and modes > socket and token are 0600 11ms
 ✓ test/transport.test.ts > files and modes > a second daemon on the same home does not start 9ms
 ✓ test/transport.test.ts > stale lock recovery > restarts after kill -9 of the daemon process 749ms
 ✓ test/transport.test.ts > simultaneous start on a stale lock > exactly one of six daemons survives 1604ms
 ✓ test/transport.test.ts > per-file serial queue > same file applies in order, different files overlap 106ms
 ✓ test/transport.test.ts > session.status > reports touched files and issues per session 9ms
 ✓ test/transport.test.ts > session.status > rejects invalid patches 14ms
 ✓ test/transport.test.ts > HTTP and WebSocket > no token -> 401 34ms
 ✓ test/transport.test.ts > HTTP and WebSocket > foreign Origin -> 403, even with a valid token 10ms
 ✓ test/transport.test.ts > HTTP and WebSocket > valid token and own Origin -> 200, rpc works 14ms
 ✓ test/transport.test.ts > HTTP and WebSocket > WebSocket: rejected without token or with foreign Origin, works otherwise 11ms
 ✓ test/transport.test.ts > idle shutdown > closes and removes socket and lock after idleMs 156ms

 Test Files  1 passed (1)
      Tests  12 passed (12)
   Start at  23:00:01
   Duration  3.16s (tests 92%, import 6%, transform 1%)


 RUN  v5.1.2 /Users/qtphoang/Dev/Works/Indie/diagent/packages/mcp

 ✓ test/mcp.test.ts > diagent mcp > two clients started at once share ONE daemon 1259ms
 ✓ test/mcp.test.ts > diagent mcp > dangling edge returns the L0 error issue 3234ms
 ✓ test/mcp.test.ts > diagent mcp > rejects invalid input via zod 389ms
 ✓ test/mcp.test.ts > diagent mcp > screenshot returns image content 497ms
 ✓ test/mcp.test.ts > diagent mcp > recovers from a killed daemon (kill -9, stale lock) by respawning 1584ms

 Test Files  1 passed (1)
      Tests  5 passed (5)
   Start at  23:00:05
   Duration  7.82s (tests 94%, import 6%)

```

## Demo transcript (real)
```
$ start two MCP clients at once (node packages/mcp/src/cli.ts, DIAGENT_HOME=<tmp>)
tools: get_diagram, patch_diagram, check_diagram, screenshot
daemon processes for this home: 1 (pid 56356)
lockfile pid: 56356

[client A] patch_diagram /demo.drawio: addNode a, addNode b, addEdge e1 a->b
{
  "ok": true,
  "applied": 3,
  "issues": []
}

[client B] get_diagram /demo.drawio (sees client A's write via the same daemon)
nodes=a,b edges=e1

[client B] patch_diagram: addEdge e2 a -> missing-node (dangling)
isError=false
{
  "ok": true,
  "applied": 1,
  "issues": [
    {
      "rule": "L0.dangling-edge",
      "severity": "error",
      "ids": [
        "e2",
        "missing-node"
      ],
      "message": "edge e2 references missing id missing-node",
      "hint": "add node missing-node or remove edge e2"
    }
  ]
}

daemon processes after all calls: 1
```

## Requirements
| Requirement | Result |
|---|---|
| EngineApi + FakeEngine, L0 error on dangling edge | pass |
| Unix socket at DIAGENT_HOME/run/daemon.sock, mode 0600 | pass (daemon + mcp tests) |
| pid lockfile, one daemon only | pass (second start returns null; 6 simultaneous starts on a stale lock leave exactly 1) |
| NDJSON JSON-RPC, per-file serial queue, different files concurrent | pass (ordering test with delays inverted, maxActive > 1) |
| session.status: touched files and issues per session | pass |
| Idle shutdown (configurable) | pass (idleMs option, env DIAGENT_IDLE_MINUTES); removes socket and lock |
| HTTP + WS on 127.0.0.1, bearer token file 0600 | pass |
| No token -> 401, foreign Origin -> 403 (HTTP and WS upgrade) | pass |
| MCP tools with zod schemas from @diagent/spec, forwarded to daemon | pass; invalid op gives isError |
| screenshot returns image content | pass |
| Two MCP clients started at once end up on ONE daemon | pass (pgrep count 1, lock pid matches) |
| Stale lock recovery after kill -9 | pass (daemon-level restart, and MCP client respawn + old client reconnects) |
| Dangling edge returns L0 issue to MCP client | pass |
| Node type-stripping compatible (no enums, parameter properties) | pass (all run under node 25 directly) |

## Design notes
- Stale-lock takeover uses a mkdir mutex (`daemon.lock.takeover`). A first version without it let several daemons own the lock at once; the 6-way test and the mcp respawn test caught it.
- MCP client spawns a daemon only when the lock pid is dead, at most once per 2s, with 25ms to 500ms backoff, 15s total.
- Patch with a dangling edge returns `ok: true` plus the error issue (the patch is applied, the agent sees the issue). The contract does not say whether `ok` should be false when an L0 error exists.
- Session id comes from env DIAGENT_SESSION or CLAUDE_SESSION_ID in the MCP proxy; missing means session "default".

## Open issues
1. `main.ts` loads the real engine by `import("./engine.ts")` and calls `createEngine()`; that export name is my assumption and must match the engine agent's module (or adjust main.ts). Not exercised: tests use DIAGENT_FAKE_ENGINE=1.
2. The MCP proxy locates the daemon at `../../../apps/daemon/src/main.ts` relative to packages/mcp/src; override with DIAGENT_DAEMON_MAIN. A future `diagent` CLI package should own this.
3. Lock liveness is pid-only: pid reuse by an unrelated process after a crash would block recovery.
4. Claude session id is not passed to MCP servers by Claude Code automatically (assumed env); the plugin Stop hook must call `session.status` with the same id.
5. Daemon `close()` on idle destroys open connections; proxies reconnect on the next call, but an in-flight call at that instant would fail.
6. Root `pnpm typecheck` uses tsconfig.base.json with no `include`, so it checks nothing; I ran tsc with explicit files.
