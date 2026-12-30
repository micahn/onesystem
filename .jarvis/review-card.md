# T-1899 pre-review card

Ticket: Daemon memory control: per-backend idle window, backend unload, and idempotent start (issue #23)

## Base

- Base branch `master`, base sha `20ce854acba431f2d23e2d1d8091f5ae623506ef` (same as `git merge-base HEAD master`).
- `git merge-tree --write-tree master HEAD` -> `3632142ada38eec1d13cecaf40d0556e7a0c987d`, exit 0, no conflict.
- With the green worktree changes: `WIP=$(git stash create); git merge-tree --write-tree master "$WIP"` -> `a55a9e395d39d7c13685656c04ce7a037988e5a8`, exit 0, no conflict.

## Tree

- Status: the working tree holds only the seven intended files plus this card. `git diff --stat` -> 7 files changed, 101 insertions(+), 12 deletions(-). After the parent commits them as the green commit, `git status --short` is clean.
- Commits ahead of base: `git rev-list --count master..HEAD` = 1 before the green commit (red `64105f75b65fc39f48a4c4017effd964e14b8654`); 2 after the parent commits green.
- Gate on the merged tree: `jarvis task check T-1899` (wraps `jarvis gate --quick --base master`) -> exit 0. Log `/home/micah/.local/state/jarvis/checks/T-1899-a1.log`: `467 pass`, `0 fail`, `Ran 467 tests across 32 files`, then `8 pass`, `0 fail`, `Ran 8 tests across 1 file`; `tsc --noEmit` exit 0.

## Criteria

| Criterion | Where | Command and output |
| --- | --- | --- |
| Per-backend `idleShutdownSecs` override is validated; absent stays undefined so the global window applies | `src/backend/spec.ts:25`, `src/config.ts:81`, `src/config.ts:149` (also `:169`, `:215`) | `bun test test/memory-control.test.ts -t "per-backend idleShutdownSecs"` -> `4 pass`, `5 filtered out`, `0 fail` |
| Supervisor sweep reaps each backend after its own window, not the global one | `src/supervisor.ts:136` | same command -> 4 pass, including `the sweep reaps a backend after its own window, not the global one` and `the sweep leaves alone a backend whose override outlasts the global window` |
| Release one backend on demand without stopping the daemon or other backends (HTTP endpoint) | `src/http.ts:280` | `bun test test/memory-control.test.ts -t "releasing one backend"` -> `4 pass`, `5 filtered out`, `0 fail` |
| Release one backend from the CLI: `onesystem release <backend>` | `src/cli.ts:109`, `src/cli.ts:530` | same command -> 4 pass, including `onesystem release <backend> unloads that backend without stopping the daemon` |
| `onesystem start` treats an already-serving daemon as success and leaves no LockBusy error in daemon.log | `src/cli.ts:51`, `src/cli.ts:60`, `src/daemon.ts:60`, `src/cli.ts:547` | `bun test test/memory-control.test.ts -t "concurrent start"` -> `1 pass`, `8 filtered out`, `0 fail`; `bun test test/daemon-race.test.ts` -> `8 pass`, `0 fail` |
| README documents the per-backend idle window, single-backend release, and idempotent start | `README.md:67`, `README.md:69`, `README.md:149`, `README.md:152`, `README.md:179`, `README.md:200` | `grep -n "already serves\|release <backend>\|idleShutdownSecs" README.md` -> lists lines 67, 69, 128, 149, 152, 179, 200 |
| Lazy loading stays: only a call loads a model | `src/supervisor.ts:160`, `test/lazy.test.ts` | `bun test test/lazy.test.ts` -> `5 pass`, `0 fail` |

## Claims

- Base sha `20ce854acba431f2d23e2d1d8091f5ae623506ef`: `git rev-parse master` and `git merge-base HEAD master`.
- Clean merge tree `3632142ada38eec1d13cecaf40d0556e7a0c987d`: `git merge-tree --write-tree master HEAD`. Working-tree merge tree `a55a9e395d39d7c13685656c04ce7a037988e5a8`: `git merge-tree --write-tree master "$(git stash create)"`.
- 7 files changed, 101 insertions, 12 deletions: `git diff --stat`.
- 467 tests pass, 0 fail across 32 files and 8 pass, 0 fail in the second check run: `jarvis task check T-1899`, log `/home/micah/.local/state/jarvis/checks/T-1899-a1.log`.
- 9 focused memory-control tests pass: `bun test test/memory-control.test.ts` -> `9 pass`, `0 fail`.
- 8 daemon-race tests pass: `bun test test/daemon-race.test.ts` -> `8 pass`, `0 fail`.
- 5 lazy tests pass: `bun test test/lazy.test.ts` -> `5 pass`, `0 fail`.
- Typecheck passes: `bun run typecheck` (`tsc --noEmit`) -> exit 0.
