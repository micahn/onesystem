# T-1901 pre-review card

Ticket: Make predict self-explanatory to agents: tool description, input schemas, error text, and a short guide (issue #22)

## Base

- Base branch `master`, base sha `0e5c291d9c638a7ebbbbdcd653e25048a9299ab9` (same as `git merge-base HEAD master`).
- HEAD `f9681a7472bf936629bae9158afd40307e3e5eb0` on branch `t1901-make-predict-self-explanatory-to-agents`.
- `git merge-tree --write-tree master HEAD` -> `dd7da9a77e743bc32958d87e12e9728d2b4b06e2`, exit 0, no conflict.
- With the green source changes before this card: `git merge-tree --write-tree master "$(git stash create)"` -> `908a4ce6da9e3d22b3ba2593dc62fd4587589bf6`, exit 0, no conflict. Re-run after writing this card -> exit 0, no conflict.

## Tree

- Working-tree status before submit (`git status --short`): 5 modified files: `src/models.ts`, `src/http.ts`, `src/backend/systemone-serve.ts`, `wiki/reference/mcp-tools.md`, and this card `.jarvis/review-card.md`. The frozen red tests `test/http.test.ts`, `test/systemone-serve.test.ts`, `test/predict-guide.test.ts` are committed, not modified. `jarvis task submit` commits these files, leaving the green tree clean.
- Commits ahead of base: `git rev-list --count master..HEAD` = 1 at HEAD (red `f9681a7472bf936629bae9158afd40307e3e5eb0`); 2 after submit commits the green implementation.
- Branch diffstat against `master` excluding this card: `git diff --stat master -- . ':!.jarvis/review-card.md'` -> 7 files changed, 379 insertions(+), 33 deletions(-): `src/backend/systemone-serve.ts`, `src/http.ts`, `src/models.ts`, `test/http.test.ts`, `test/predict-guide.test.ts`, `test/systemone-serve.test.ts`, `wiki/reference/mcp-tools.md`.
- Gate on the merged tree: `jarvis task check T-1901` (wraps `jarvis gate --quick --base master`) -> exit 0, log `/home/micah/.local/state/jarvis/checks/T-1901-a1.log`: `$ tsc --noEmit` clean, `491 pass`, `0 fail`, `Ran 491 tests across 33 files. [30.17s]`, then `8 pass`, `0 fail`, `Ran 8 tests across 1 file. [995.00ms]`.

## Criteria

| Criterion | Where | Command and output |
| --- | --- | --- |
| 1. Description states the result is a JSON string to parse, names choice, noul and score with their criteria shapes (choice and noul object, score ordered array), and shows one compact example | `src/models.ts:151` (`PREDICT_DESCRIPTION`, shapes at `:154`-`:156`, example at `:157`); served by `src/http.ts:222` | `bun test test/http.test.ts -t "predict catalog guide"` -> `4 pass`, `17 filtered out`, `0 fail`, `57 expect() calls` |
| 2. Advertise the full input schema in `models.ts` `toolSchemas` for each model | `src/models.ts:106` (`QUESTION_SCHEMA`), `:136` (`predictSchema`), `:183` (laya), `:200` (julia), `:228` (rizzo) | `bun test test/http.test.ts -t "the input schema describes questions as a map"` -> `1 pass`, `20 filtered out`, `0 fail`, `27 expect() calls` |
| 3. Validation errors name the expected shape in plain words | `src/backend/systemone-serve.ts:33` (`validateQuestions`), `:37`, `:44`, `:49`, `:55`, `:61`, `:284` (`state`), `:286` (call) | `bun test test/systemone-serve.test.ts -t "predict argument shape errors"` -> `7 pass`, `15 filtered out`, `0 fail`, `38 expect() calls` |
| 4. Short first-call quickstart in the repo docs or wiki for agents | `wiki/reference/mcp-tools.md:103` (`## Predict quickstart`), example at `:115` | `bun test test/predict-guide.test.ts` -> `1 pass`, `0 fail`, `2 expect() calls` |
| 5. `/catalog` starts no model | `src/http.ts:207` (catalog reads declared schemas only); test `test/http.test.ts:290` checks `fake.calls` is empty | `bun test test/http.test.ts -t "a backend with no matching ModelSpec is served, and calls nothing"` -> `1 pass`, `20 filtered out`, `0 fail`, `2 expect() calls` |
| 6. Tests pin the catalog text and the quickstart | Red commit `f9681a7472bf936629bae9158afd40307e3e5eb0`: `test/http.test.ts:300` (`predict catalog guide`), `test/systemone-serve.test.ts:136` (`predict argument shape errors`), `test/predict-guide.test.ts:32` (`predict quickstart guide`) | `git show --stat --oneline HEAD` -> `f9681a7 T-1901: red check`, 3 files changed, 243 insertions(+), 3 deletions(-); `jarvis task check T-1901` -> `491 pass`, `0 fail` |

## Claims

- Base sha `0e5c291d9c638a7ebbbbdcd653e25048a9299ab9`: `git rev-parse master` and `git merge-base HEAD master`.
- Clean merge tree `dd7da9a77e743bc32958d87e12e9728d2b4b06e2`: `git merge-tree --write-tree master HEAD` (exit 0). Working-tree merge tree `908a4ce6da9e3d22b3ba2593dc62fd4587589bf6`: `git merge-tree --write-tree master "$(git stash create)"` (exit 0 before this card write; re-run after card write exits 0).
- Commits ahead of base 1 at HEAD: `git rev-list --count master..HEAD`.
- Branch total excluding the card 7 files changed, 379 insertions, 33 deletions: `git diff --stat master -- . ':!.jarvis/review-card.md'`.
- 491 tests pass, 0 fail across 33 files and 8 pass, 0 fail in the second run, with `tsc --noEmit` clean: `jarvis task check T-1901`, log `/home/micah/.local/state/jarvis/checks/T-1901-a1.log`.
- 4 predict catalog guide tests pass, 0 fail: `bun test test/http.test.ts -t "predict catalog guide"` -> `4 pass`, `17 filtered out`, `0 fail`, `57 expect() calls`.
- 1 JSON string description test passes: `bun test test/http.test.ts -t "the description states the result is a JSON string to parse"` -> `1 pass`, `20 filtered out`, `0 fail`, `6 expect() calls`.
- 1 schema test passes, 0 fail: `bun test test/http.test.ts -t "the input schema describes questions as a map"` -> `1 pass`, `20 filtered out`, `0 fail`, `27 expect() calls`.
- 7 argument shape error tests pass, 0 fail: `bun test test/systemone-serve.test.ts -t "predict argument shape errors"` -> `7 pass`, `15 filtered out`, `0 fail`, `38 expect() calls`.
- 1 quickstart guide test passes, 0 fail: `bun test test/predict-guide.test.ts` -> `1 pass`, `0 fail`, `2 expect() calls`.
- 1 catalog no-call test passes, 0 fail: `bun test test/http.test.ts -t "a backend with no matching ModelSpec is served, and calls nothing"` -> `1 pass`, `20 filtered out`, `0 fail`, `2 expect() calls`.
- Red commit changed 3 test files with 243 insertions, 3 deletions: `git show --stat --oneline HEAD` -> `f9681a7 T-1901: red check`.
- Typecheck passes: `bun run typecheck` (`tsc --noEmit`) -> exit 0.
- Docs: `wiki/reference/mcp-tools.md:103` adds the predict quickstart; the vault page `~/Vault/onesystem/reference/mcp-tools.md` records the same surface in commit `87039f7`.
