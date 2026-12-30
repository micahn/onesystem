# T-1901 pre-review card

Ticket: Make predict self-explanatory to agents: tool description, input schemas, error text, and a short guide (issue #22)

## Base

- Base branch `master`, base sha `0e5c291d9c638a7ebbbbdcd653e25048a9299ab9` (same as `git merge-base HEAD master`).
- HEAD `8cf2d8d395a1144ab203e8fb6ecc39b6c9fb2bcd` on branch `t1901-make-predict-self-explanatory-to-agents`.
- `git merge-tree --write-tree master HEAD` -> `a9b7d8f6e7a23c27813166d59f873abfaff62e66`, exit 0, no conflict.
- With the second-round green fixes before this card: `git merge-tree --write-tree master "$(git stash create)"` -> `99c7b2837a42223f348373091077ffbeaccb7700`, exit 0, no conflict. Re-run after writing this card -> exit 0, no conflict.

## Tree

- Working-tree status before submit (`git status --short`): 7 modified files: `src/backend/systemone-serve.ts`, `src/models.ts`, `test/http.test.ts`, `test/predict-guide.test.ts`, `test/systemone-serve.test.ts`, `wiki/reference/mcp-tools.md`, and this card `.jarvis/review-card.md`. `src/http.ts` is unchanged since the first green. The frozen red-test changes are covered by the recorded test-change event `jarvis task event T-1901 test-change --files test/http.test.ts,test/systemone-serve.test.ts,test/predict-guide.test.ts --reason "Review finding: noul criteria is optional (wiki/reference/compatibility.md:77); restore master's noul-without-criteria readiness test, relax the schema/catalog assertions, and pin the optional wording in the quickstart."` `jarvis task submit` commits these files, leaving the green tree clean.
- Commits ahead of base: `git rev-list --count master..HEAD` = 2 at HEAD (red `f9681a7472bf936629bae9158afd40307e3e5eb0`, first green `8cf2d8d395a1144ab203e8fb6ecc39b6c9fb2bcd`); 3 after submit commits the second-round green fix.
- Branch diffstat against `master` excluding this card: `git diff --stat master -- . ':!.jarvis/review-card.md'` -> 7 files changed, 410 insertions(+), 31 deletions(-): `src/backend/systemone-serve.ts`, `src/http.ts`, `src/models.ts`, `test/http.test.ts`, `test/predict-guide.test.ts`, `test/systemone-serve.test.ts`, `wiki/reference/mcp-tools.md`.
- Gate on the merged tree: `jarvis task check T-1901` (wraps `jarvis gate --quick --base master`) -> exit 0, log `/home/micah/.local/state/jarvis/checks/T-1901-a2.log`: `$ tsc --noEmit` clean, `493 pass`, `0 fail`, `Ran 493 tests across 33 files. [33.71s]`, then `8 pass`, `0 fail`, `Ran 8 tests across 1 file. [1.69s]`.

## Criteria

| Criterion | Where | Command and output |
| --- | --- | --- |
| 1. Description states the result is a JSON string to parse, names choice, noul and score with their criteria shapes, shows one compact example, and matches optional noul criteria | `src/models.ts:151` (`PREDICT_DESCRIPTION`, shapes and optional noul at `:153`-`:156`, example at `:157`); served by `src/http.ts:222` | `bun test test/http.test.ts -t "predict catalog guide"` -> `5 pass`, `17 filtered out`, `0 fail`, `63 expect() calls`; `bun test test/http.test.ts -t "the description says noul criteria is optional"` -> `1 pass`, `21 filtered out`, `0 fail`, `3 expect() calls` |
| 2. Advertise the full input schema in `models.ts` `toolSchemas` for each model | `src/models.ts:106` (`QUESTION_SCHEMA`), `:108` (`required: ["type"]`), `:114` (choice required object, noul optional object, score ordered array), `:136` (`predictSchema`), `:183` (laya), `:200` (julia), `:228` (rizzo) | `bun test test/http.test.ts -t "the input schema describes questions as a map"` -> `1 pass`, `21 filtered out`, `0 fail`, `30 expect() calls` |
| 3. Validation errors name the expected shape in plain words; noul criteria may be absent and its error says optional | `src/backend/systemone-serve.ts:33` (`validateQuestions`), `:37`, `:49`, `:55`, `:62` (choice), `:68` (noul optional), `:291` (`state`), `:293` (call) | `bun test test/systemone-serve.test.ts -t "predict argument shape errors"` -> `7 pass`, `15 filtered out`, `0 fail`, `38 expect() calls`; `bun test test/systemone-serve.test.ts -t "the model name from config is what gets sent"` -> `1 pass`, `21 filtered out`, `0 fail`, `1 expect() call` (noul without criteria accepted and forwarded) |
| 4. Short first-call quickstart in the repo docs or wiki for agents, matching optional noul criteria | `wiki/reference/mcp-tools.md:103` (`## Predict quickstart`), criteria requirements at `:106`-`:111`, example at `:116` | `bun test test/predict-guide.test.ts` -> `2 pass`, `0 fail`, `5 expect() calls` |
| 5. `/catalog` starts no model | `src/http.ts:205` (catalog reads declared schemas only); test `test/http.test.ts:290` checks `fake.calls` is empty | `bun test test/http.test.ts -t "a backend with no matching ModelSpec is served, and calls nothing"` -> `1 pass`, `21 filtered out`, `0 fail`, `2 expect() calls` |
| 6. Tests pin the catalog text, noul optional shape, and the quickstart | Red commit `f9681a7472bf936629bae9158afd40307e3e5eb0`: `test/http.test.ts:300` (`predict catalog guide`), `test/systemone-serve.test.ts:133` (`predict argument shape errors`), `test/predict-guide.test.ts:32` (`predict quickstart guide`); second-round tests at `test/http.test.ts:342`, `test/systemone-serve.test.ts:78`, `test/predict-guide.test.ts:51`; test-change event recorded at `2026-12-30T13:59:53-05:00` | `jarvis task show T-1901` -> test-change event names the three test files with the review reason; `git diff --stat master -- test/` -> 3 files changed, 266 insertions(+), 1 deletion(-); `jarvis task check T-1901` -> `493 pass`, `0 fail` |

## Claims

- Base sha `0e5c291d9c638a7ebbbbdcd653e25048a9299ab9`: `git rev-parse master` and `git merge-base HEAD master`.
- Clean merge tree `a9b7d8f6e7a23c27813166d59f873abfaff62e66`: `git merge-tree --write-tree master HEAD` (exit 0). Working-tree merge tree `99c7b2837a42223f348373091077ffbeaccb7700`: `git merge-tree --write-tree master "$(git stash create)"` (exit 0 before this card write; re-run after card write exits 0).
- Commits ahead of base 2 at HEAD: `git rev-list --count master..HEAD`.
- Branch total excluding the card 7 files changed, 410 insertions, 31 deletions: `git diff --stat master -- . ':!.jarvis/review-card.md'`.
- 493 tests pass, 0 fail across 33 files and 8 pass, 0 fail in the second run, with `tsc --noEmit` clean: `jarvis task check T-1901`, log `/home/micah/.local/state/jarvis/checks/T-1901-a2.log`.
- 5 predict catalog guide tests pass, 0 fail: `bun test test/http.test.ts -t "predict catalog guide"` -> `5 pass`, `17 filtered out`, `0 fail`, `63 expect() calls`.
- 1 noul-optional description test passes, 0 fail: `bun test test/http.test.ts -t "the description says noul criteria is optional"` -> `1 pass`, `21 filtered out`, `0 fail`, `3 expect() calls`.
- 1 schema test passes, 0 fail: `bun test test/http.test.ts -t "the input schema describes questions as a map"` -> `1 pass`, `21 filtered out`, `0 fail`, `30 expect() calls`.
- 7 argument shape error tests pass, 0 fail: `bun test test/systemone-serve.test.ts -t "predict argument shape errors"` -> `7 pass`, `15 filtered out`, `0 fail`, `38 expect() calls`.
- 1 noul-without-criteria readiness test passes, 0 fail: `bun test test/systemone-serve.test.ts -t "the model name from config is what gets sent"` -> `1 pass`, `21 filtered out`, `0 fail`, `1 expect() call`.
- 2 quickstart guide tests pass, 0 fail: `bun test test/predict-guide.test.ts` -> `2 pass`, `0 fail`, `5 expect() calls`.
- 1 catalog no-call test passes, 0 fail: `bun test test/http.test.ts -t "a backend with no matching ModelSpec is served, and calls nothing"` -> `1 pass`, `21 filtered out`, `0 fail`, `2 expect() calls`.
- Test files changed 266 insertions, 1 deletion against master: `git diff --stat master -- test/` -> 3 files changed.
- Typecheck passes: `bun run typecheck` (`tsc --noEmit`) -> exit 0.
- Docs: `wiki/reference/mcp-tools.md:103` adds the predict quickstart with optional noul criteria; the vault page `~/Vault/onesystem/reference/mcp-tools.md` records the surface and optional noul criteria in commits `87039f7` and `1b47a2321011275dac2c6bac361ba75cfbb538dc`.
