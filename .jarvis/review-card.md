# T-1899 pre-review card

Ticket: Daemon memory control: per-backend idle window, backend unload, and idempotent start (issue #23)

## Base

- Base branch `master`, base sha `20ce854acba431f2d23e2d1d8091f5ae623506ef` (same as `git merge-base HEAD master`).
- `git merge-tree --write-tree master HEAD` -> `fd1a7cdd2737f8409ac30d0d32e20fd902b06093`, exit 0, no conflict.
- With the green review-fix worktree changes: `WIP=$(git stash create); git merge-tree --write-tree master "$WIP"` -> `412eaaf5671bb63f2e34394f7fe409c3a4bf0e47`, exit 0, no conflict.

## Tree

- Status: the working tree holds the four review-fix files plus this card. `git diff --stat -- src test` -> 4 files changed, 75 insertions(+), 3 deletions(-): `src/config.ts`, `src/http.ts`, `src/supervisor.ts`, `test/memory-control.test.ts`.
- Commits ahead of base: `git rev-list --count master..HEAD` = 2 at HEAD (red `64105f75b65fc39f48a4c4017effd964e14b8654`, green `cfe052c`); 3 after the parent commits these review-fix changes as the new green commit.
- Branch total excluding this card: `git diff --stat master -- . ':!.jarvis/review-card.md'` -> 8 files changed, 488 insertions(+), 14 deletions(-).
- Gate on the merged tree: `jarvis task check T-1899` (wraps `jarvis gate --quick --base master`) -> exit 0, log `/home/micah/.local/state/jarvis/checks/T-1899-a2.log`: `$ tsc --noEmit` clean, `469 pass`, `0 fail`, `Ran 469 tests across 32 files`, then `8 pass`, `0 fail`, `Ran 8 tests across 1 file`.

## Criteria

| Criterion | Where | Command and output |
| --- | --- | --- |
| Per-backend `idleShutdownSecs` override is validated; absent stays undefined so the global window applies | `src/backend/spec.ts:24`, `src/config.ts:82`, `src/config.ts:150` (also `:170`, `:216`) | `bun test test/memory-control.test.ts -t "per-backend idleShutdownSecs"` -> `5 pass`, `6 filtered out`, `0 fail` |
| The sweep validates `idleSweepSecs` against every backend override as well as the global window | `src/config.ts:265`, `src/config.ts:273`, `test/memory-control.test.ts:132` | `bun test test/memory-control.test.ts -t "backend override below idleSweepSecs"` -> `1 pass`, `10 filtered out`, `0 fail` |
| Supervisor sweep reaps each backend after its own window, not the global one | `src/supervisor.ts:136` | `bun test test/memory-control.test.ts -t "sweep reaps a backend after its own window"` -> `1 pass`, `10 filtered out`, `0 fail` (also covered by the 5 pass above) |
| Release one backend on demand without stopping the daemon or other backends (HTTP endpoint) | `src/http.ts:283`, `src/http.ts:300`, `src/supervisor.ts:200` | `bun test test/memory-control.test.ts -t "releasing one backend"` -> `5 pass`, `6 filtered out`, `0 fail` |
| Releasing the last warm local backend keeps the daemon up after idle sweeps (review finding 1) | `src/supervisor.ts:200`, `src/supervisor.ts:202`, `src/http.ts:300`, `test/memory-control.test.ts:226` | `bun test test/memory-control.test.ts -t "releasing the only warm"` -> `1 pass`, `10 filtered out`, `0 fail` |
| Release one backend from the CLI: `onesystem release <backend>` | `src/cli.ts:118`, `src/cli.ts:530` | same `"releasing one backend"` command -> 5 pass, including `onesystem release <backend> unloads that backend without stopping the daemon` |
| `onesystem start` treats an already-serving daemon as success and leaves no LockBusy error in daemon.log | `src/cli.ts:51`, `src/cli.ts:60`, `src/cli.ts:547`, `src/daemon.ts:60`, `src/daemon.ts:110` | `bun test test/memory-control.test.ts -t "concurrent start"` -> `1 pass`, `10 filtered out`, `0 fail`; `bun test test/daemon-race.test.ts` -> `8 pass`, `0 fail` |
| README documents the per-backend idle window, single-backend release, and idempotent start | `README.md:67`, `README.md:69`, `README.md:149`, `README.md:152`, `README.md:179`, `README.md:180`, `README.md:200` | `grep -n "already serves\|release <backend>\|idleShutdownSecs" README.md` -> lists lines 67, 69, 128, 149, 152, 179, 200 (and 180 from the idleSweepSecs row) |
| Lazy loading stays: only a call loads a model | `src/supervisor.ts:169`, `test/lazy.test.ts` | `bun test test/lazy.test.ts` -> `5 pass`, `0 fail` |

## Claims

- Base sha `20ce854acba431f2d23e2d1d8091f5ae623506ef`: `git rev-parse master` and `git merge-base HEAD master`.
- Clean merge tree `fd1a7cdd2737f8409ac30d0d32e20fd902b06093`: `git merge-tree --write-tree master HEAD`. Working-tree merge tree `412eaaf5671bb63f2e34394f7fe409c3a4bf0e47`: `git merge-tree --write-tree master "$(git stash create)"`.
- Review-fix delta 4 files changed, 75 insertions, 3 deletions: `git diff --stat -- src test`.
- Branch total excluding the card 8 files changed, 488 insertions, 14 deletions: `git diff --stat master -- . ':!.jarvis/review-card.md'`.
- 469 tests pass, 0 fail across 32 files and 8 pass, 0 fail in the second check run, with `tsc --noEmit` clean: `jarvis task check T-1899`, log `/home/micah/.local/state/jarvis/checks/T-1899-a2.log`.
- 11 focused memory-control tests pass: `bun test test/memory-control.test.ts` -> `11 pass`, `0 fail`, `34 expect() calls`.
- 5 per-backend window tests pass: `bun test test/memory-control.test.ts -t "per-backend idleShutdownSecs"` -> `5 pass`, `6 filtered out`, `0 fail`.
- 1 one-backend release test passes: `bun test test/memory-control.test.ts -t "releasing the only warm"` -> `1 pass`, `10 filtered out`, `0 fail`.
- 1 per-backend sweep validation test passes: `bun test test/memory-control.test.ts -t "backend override below idleSweepSecs"` -> `1 pass`, `10 filtered out`, `0 fail`.
- 5 release tests pass: `bun test test/memory-control.test.ts -t "releasing one backend"` -> `5 pass`, `6 filtered out`, `0 fail`.
- 8 daemon-race tests pass: `bun test test/daemon-race.test.ts` -> `8 pass`, `0 fail`.
- 5 lazy tests pass: `bun test test/lazy.test.ts` -> `5 pass`, `0 fail`.
- Typecheck passes: `bun run typecheck` (`tsc --noEmit`) -> exit 0.
