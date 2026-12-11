# F6: flaky "exactly one of six daemons survives"

## Root cause
The flaky failure has two separate causes. Only one of them is a lock bug.

1. **Real single-owner hole (latent, now fixed)**, apps/daemon/src/daemon.ts `acquireLock` (before the fix):
   the lock was created with `openSync(path, "wx")` and filled in by a separate `writeFileSync`. A mutex holder that
   read the file between those two calls saw `""`. `lockHolderAlive("")` returns false, so it unlinked the new
   owner's lock and took the lock itself. Both processes then believed they owned it. Computing the start time
   before `openSync` (the F5 change) made this window shorter, but did not close it.
2. **Fixed 1500 ms sleep in the test (the dominant cause of the observed flake)**, apps/daemon/test/transport.test.ts:
   the test counted every process that had not exited after 1.5 s as a survivor. That count includes losers that
   are still booting. On this machine, the time from node boot to `acquireLock` alone reaches 1.76 s
   (load average 16 on 12 cores, Sophos scanning every exec, an unrelated headless Chrome at 100% CPU). The
   failure appears with both the old and the new lock code. Some failing iterations show the lock still holding the
   original stale pid at 1500 ms, so no process had even reached the takeover yet.
   The F5 lock change made this slightly worse (inference, not measured in isolation): it added about 20 to 40 ms of
   `ps` to every start. It also queued the losers behind each other's `ps` call inside the mutex, which added
   about 90 to 140 ms between the takeover and the last loser's exit. The earlier 3/3 passes may simply have run
   under lighter load.

## Evidence (scratch harness race.mjs mirrors the test with diagnostics; outputs copied here)
- Widened window (temporary `Atomics.wait(30 ms)` between `openSync` and `writeFileSync`, since removed),
  original code: `bad 10/10 doubleOwner=10`. Every iteration had 4 to 6 processes printing `diagent daemon pid=...`.
  The same delay injected just before `linkSync` in the fixed code gave `bad 0/10 doubleOwner=0`.
- The edited test, run through vitest against the original code with that widened window
  (`F6_DELAY=30`): `AssertionError: expected [ ...(2) ] to have a length of 1 but got 2`. The new
  settle-poll still catches two owners.
- Unmodified failures, original code under load (race-load.txt and compare.txt). Two shapes: (a) one owner, with
  loser exits spread from 1349 to 1914 ms, three of them after the 1500 ms check (race-load.txt iter 17);
  (b) all six alive at 1500 ms with `lock="<stale pid>"`, so nobody had taken over yet (compare.txt, orig idle
  iter 16; race-load-fixed.txt iter 28 shows the same shape with the fixed code). Neither shape had a double owner.
- Time breakdown (breakdown.mjs, temporary timing logs, since removed): boot to `acquireLock` p50 339 to 399 ms,
  p90 553 to 1177 ms, max 1758 ms. Own `ps` p50 17 ms, max 84 ms. Whole `acquireLock` p90 92 to 126 ms, max 167 ms.
- Last loser exit minus takeover, original vs fixed: idle p50 91 / p90 123 ms vs 31 / 59 ms; under the
  engine.test loop p90 137 vs 112 ms. The overall failure rate under load was noisy (orig 1/40, fixed 5/40, with load
  changing over time). The daemon.ts change is not claimed to reduce the flake rate; the test edit is what does.

## Fix
apps/daemon/src/daemon.ts, `acquireLock` only:
- The lock content is written to `<lock>.<pid>` and then `linkSync`ed into place. The link fails with EEXIST if a
  lock exists, so it is as exclusive as `wx`. A reader now sees either no lock or a complete lock. The temp file is
  removed in `finally`. The `openSync`/`closeSync` import is dropped.
- A live holder is detected before the mutex is taken, and the loser returns at once, so losers no longer queue
  behind each other's `ps` call. The mutex is still taken for the stale path, and the lock is re-read under it before
  `unlinkSync`. This is safe because returning early never leads to a takeover.
- Pid-reuse detection is unchanged (`<pid> <lstart>`, live pid with another start time is stale).

apps/daemon/test/transport.test.ts, "exactly one of six daemons survives": a real test bug. The fixed
`setTimeout(1500)` was replaced with a poll that runs until at most one child is alive, with a 10 s deadline. Then
the same `expect(...).toHaveLength(1)` runs, and the test timeout is raised to 20 s. Two owners never exit, so they
still fail, and so do zero survivors (shown above).

## Verification
- `npx vitest run test/transport.test.ts -t "exactly one of six"`: 50/50 consecutive passes (loop50.txt).
- `npx vitest run` (full daemon suite) 3 times: `Tests 20 passed | 1 skipped (21)` each time.
- `npx vitest run test/transport.test.ts -t "reused pid"`: `✓ reused pid > takes over a lock naming a live unrelated
  process with another start time 211ms`, `Tests 1 passed | 12 skipped (13)`.
- `tsc --strict --noEmit` on daemon.ts: clean. Node strip-only load of daemon.ts: ok.
- `pgrep -fl "node.*daemon/src/main.ts"`: no processes left.

## Prevention
The edited six-daemon test now checks the invariant without a timing assumption. A test that forces the empty-lock
window would need a hook in daemon.ts and was not added. The widened-window probe above (temporary
`Atomics.wait` before the link) is the manual check.
