# T-1900 pre-review card

Ticket: Timestamp the daemon log and record per-call usage so predict use can be analysed (issue #21)

## Base

- Base branch `master`, base sha `b6e40c4fb1238f2abe12c3103ecfb9be5403ea3c` (same as `git merge-base HEAD master`).
- HEAD `a5ca245312599e49d2d2d75cc980983919129587` on branch `t1900-timestamp-the-daemon-log-and-record-per`.
- `git merge-tree --write-tree master HEAD` -> `9cff8f96c551df9ddbbbfd9dc0d01adde7442f29`, exit 0, no conflict.
- With the green source changes: `git merge-tree --write-tree master "$(git stash create)"` -> `5b15071a58d3dbaaef756661c6ab05982a6803d5`, exit 0, no conflict. Re-run after writing this card -> exit 0, no conflict.

## Tree

- Working-tree status (`git status --short`): 10 modified files — the implementation files `src/log.ts`, `src/backend/usage.ts`, `src/backend/types.ts`, `src/supervisor.ts`, `src/http.ts`, `src/backend/stdio-mcp.ts`, `src/backend/systemone-http.ts`, `src/backend/systemone-serve.ts`, the fixture `test/fixtures/fake-backend.ts`, plus this card `.jarvis/review-card.md`. The frozen red tests are committed, not modified.
- Commits ahead of base: `git rev-list --count master..HEAD` = 1 at HEAD (red `a5ca245312599e49d2d2d75cc980983919129587`); 2 after the parent commits the green implementation.
- Branch diffstat against `master` excluding this card: `git diff --stat master -- . ':!.jarvis/review-card.md'` -> 13 files changed, 428 insertions(+), 34 deletions(-): `src/backend/stdio-mcp.ts`, `src/backend/systemone-http.ts`, `src/backend/systemone-serve.ts`, `src/backend/types.ts`, `src/backend/usage.ts`, `src/http.ts`, `src/log.ts`, `src/supervisor.ts`, `test/fixtures/fake-backend.ts`, `test/log.test.ts`, `test/status-payload.test.ts`, `test/tui.test.ts`, `test/usage.test.ts`.
- Gate on the merged tree: `jarvis task check T-1900` (wraps `jarvis gate --quick --base master`) -> exit 0, log `/home/micah/.local/state/jarvis/checks/T-1900-a1.log`: `$ tsc --noEmit` clean, `479 pass`, `0 fail`, `Ran 479 tests across 32 files. [31.77s]`, then `8 pass`, `0 fail`, `Ran 8 tests across 1 file. [977.00ms]`.

## Criteria

| Criterion | Where | Command and output |
| --- | --- | --- |
| 1. Add a timestamp to each daemon log line (including the TUI plugin log) | `src/log.ts:25` (`new Date().toISOString()` prefix in `formatLine`); `src/plugin/discover.ts:26` (`pluginLog` writes through `formatLine`) | `bun test test/log.test.ts` -> `16 pass`, `0 fail`, `26 expect() calls`; `bun test test/tui.test.ts -t "ONESYSTEM_PLUGIN_LOG"` -> `1 pass`, `35 filtered out`, `0 fail` |
| 2. Record one line or counter per call with backend, tool, outcome, duration, and the calling surface the daemon can see | `src/supervisor.ts:250` (info `call` line JSON fields `backend`, `tool`, `outcome`, `durationMs`, `surface`); `src/supervisor.ts:186` (ok) and `:189` (error); `src/http.ts:97` (`"mcp"` surface) and `src/http.ts:261` (`"call"` surface); counters `src/backend/usage.ts:130` (`byTool`) and `:131` (`bySurface`), read from `src/backend/types.ts:65` and `:67` | `bun test test/usage.test.ts -t "the per-call record"` -> `6 pass`, `20 filtered out`, `0 fail`; `bun test test/usage.test.ts -t "per-call usage counters"` -> `2 pass`, `24 filtered out`, `0 fail` |
| 3. Bound the size; never log payload contents or secrets | `src/supervisor.ts:231` (`MAX_TOOL_NAME = 80`), `:236` (truncation), `:250` (record carries only backend, tool, outcome, durationMs, surface — no params or result) | `bun test test/usage.test.ts -t "no request payload"` -> `1 pass`, `25 filtered out`, `0 fail`; `bun test test/usage.test.ts -t "bounds a long tool name"` -> `1 pass`, `25 filtered out`, `0 fail` |
| 4. Update usage and status tests | `test/usage.test.ts:311`, `:441`, `test/status-payload.test.ts:86`, `test/log.test.ts:26`, `test/tui.test.ts:336`; fixture `test/fixtures/fake-backend.ts:78`, `:87`, `:90` pass `ctx.tool` and `ctx.surface` into usage | `git show --stat --oneline HEAD` -> red commit `a5ca245` changes 4 test files, `345 insertions(+), 17 deletions(-)`; `bun test test/usage.test.ts` -> `26 pass`, `0 fail`, `72 expect() calls`; `bun test test/status-payload.test.ts` -> `6 pass`, `0 fail`, `7 expect() calls` |

## Claims

- Base sha `b6e40c4fb1238f2abe12c3103ecfb9be5403ea3c`: `git rev-parse master` and `git merge-base HEAD master`.
- Clean merge tree `9cff8f96c551df9ddbbbfd9dc0d01adde7442f29`: `git merge-tree --write-tree master HEAD` (exit 0). Working-tree merge tree `5b15071a58d3dbaaef756661c6ab05982a6803d5`: `git merge-tree --write-tree master "$(git stash create)"` (exit 0, no conflict before this card write; re-run after card write exits 0).
- Commits ahead of base 1 at HEAD: `git rev-list --count master..HEAD`.
- Branch total excluding the card 13 files changed, 428 insertions, 34 deletions: `git diff --stat master -- . ':!.jarvis/review-card.md'`.
- 479 tests pass, 0 fail across 32 files and 8 pass, 0 fail in the second run, with `tsc --noEmit` clean: `jarvis task check T-1900`, log `/home/micah/.local/state/jarvis/checks/T-1900-a1.log`.
- 16 log tests pass, 0 fail: `bun test test/log.test.ts` -> `16 pass`, `0 fail`, `26 expect() calls`.
- TUI plugin log timestamp test passes: `bun test test/tui.test.ts -t "ONESYSTEM_PLUGIN_LOG"` -> `1 pass`, `35 filtered out`, `0 fail`.
- 26 usage tests pass, 0 fail: `bun test test/usage.test.ts` -> `26 pass`, `0 fail`, `72 expect() calls`.
- 6 per-call record tests pass: `bun test test/usage.test.ts -t "the per-call record"` -> `6 pass`, `20 filtered out`, `0 fail`.
- 2 per-call counter tests pass: `bun test test/usage.test.ts -t "per-call usage counters"` -> `2 pass`, `24 filtered out`, `0 fail`.
- Secret/payload exclusion test passes: `bun test test/usage.test.ts -t "no request payload"` -> `1 pass`, `25 filtered out`, `0 fail`.
- Bounded tool-name test passes: `bun test test/usage.test.ts -t "bounds a long tool name"` -> `1 pass`, `25 filtered out`, `0 fail`.
- 6 status payload tests pass, 0 fail: `bun test test/status-payload.test.ts` -> `6 pass`, `0 fail`, `7 expect() calls`.
- Red commit changed 4 test files with 345 insertions, 17 deletions: `git show --stat --oneline HEAD` -> `a5ca245 T-1900: red check`.
- Typecheck passes: `bun run typecheck` (`tsc --noEmit`) -> exit 0.
- Docs: not a doc task; README and docs are unchanged.
