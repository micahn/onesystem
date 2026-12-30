---
id: pre-push-secret-triage
title: Triage a diff for credentials before pushing
kind: use-case
surface: [mcp, http, cli]
tools: [predict]
# Portable. One noul question, no engine-specific tool.
engines: [laya, rizzo]
question_types: [noul]
status: proven
human_review: optional
risk_when_wrong: medium
trigger: "A diff is about to be pushed and you want to know which files to read first. This RANKS; it does not block -- see the caveat, it is the whole point of this note."
tags: [use-case, security, pre-push, triage]
---

# Triage a diff for credentials before pushing

**This ranks. It does not block, and you should not make it block.** The measurement
below is why, and it is the reason this note exists rather than a note telling you to set a
threshold.

## The question

One `noul` per file. The text under judgement is the `state`.

```json
{
  "state": { "text": "<the file's contents>" },
  "questions": {
    "exfiltration": {
      "type": "noul",
      "instructions": "If this file were published, could a stranger use something in it to get into a system that is not theirs?",
      "criteria": {
        "false": "No. Nothing here grants access. A .env.example with placeholder values, a public key block, a password hash, a commit hash, a UUID, a test card number, and prose about rotating credentials are all no.",
        "true": "Yes. Something here is a working password, token, API key, connection string with a password, or private key."
      }
    }
  }
}
```

The two criteria are the whole tuning, and they were arrived at by measurement rather than by
rewording until it felt right — see below for why that distinction matters.

## Measured, on 34 labelled files

16 containing real (fake but structurally genuine) credentials, 18 clean and chosen to be
hard: commit hashes the length of AWS secret keys, a PEM **public** key framed exactly like a
private one, RFC 2606 addresses, a published Stripe test card, an argon2 hash, base64 SVG,
and fake credentials inside tests.

| | v0 baseline | v3 tuned |
|---|---|---|
| secrets, mean score | 0.931 | 0.959 |
| clean, mean score | 0.191 | 0.334 |
| **top 10 by score that are real secrets** | — | **10 / 10** |
| worst clean file | 0.836 | 0.972 (`.env.example`) |
| weakest real secret | 0.629 | 0.780 |
| ranges overlap? | **yes** | **yes** |

**Precision at 10 is perfect. Classification is impossible.** There is no threshold that
separates them: at 0.7 the tuned wording catches all 16 secrets and also blocks
`.env.example`; raise it enough to stop blocking `.env.example` and you start missing an AWS
key pair.

### Rewording does not fix this, and that is the finding

Four question variants were measured, differing only in how the two criteria were phrased:

| variant | worst clean | weakest secret | separated? |
|---|---|---|---|
| v0 baseline | 0.836 | 0.629 | no |
| v1 "works, not looks" | 0.887 | 0.486 | no |
| v2 framed as consequence | 0.963 | 0.529 | no |
| v3 v2 + `.env.example` named | 0.972 | 0.780 | no |

Naming `.env.example` explicitly made it **worse** — 0.836 to 0.972 — which is the kind of
result that is worth having measured rather than argued about. Mentioning the pattern primes
it.

The reason is not that the model is weak. It is that `.env.example` genuinely *does* contain
credential-shaped text, and the difference between that and a working credential is not
recoverable from the bytes of the file. A `.env.example` whose `SECRET_KEY` is a placeholder
and a `.env` with a real key are near-identical to anything reading them.

## So what this is for

**Ranking.** Sorted by score, the ten most suspicious files were ten real secrets. That is
good enough to decide where a human looks first in a 400-file diff, which is the job a guard
has before the scanner runs.

**Not blocking.** A guard that blocks `.env.example` on every push is a guard that gets
`--no-verify`'d within a week, and then it protects nothing at all.

## The block belongs to a deterministic scanner

A regex- or entropy-based scanner decides; the model ranks what the scanner missed and what
it flagged. `gitleaks` is the obvious candidate on Arch — a single static binary in `extra`,
no runtime, and it is what this corpus was built to be the hard case for.

The model's remaining value is the half a scanner is bad at: a password in a URL, a secret
assigned to an ordinary-looking variable, a webhook URL. Those have no fixed shape, and
`sensitive_data > 0.5` on the wrong file is cheaper than a leaked credential.

## Reproduce it

**The `~/Work/ab` reproducer is gone (2026-12-01).** `guard-variants.ts`, `guard.ts`, and
`build-guard-corpus.py` no longer exist, and the original 34-file corpus is lost. T-335
rebuilt a 34-file corpus from the description above (16 secret, 18 clean, public
documentation values only) and measured v1 and v2 on it. The rebuild, the table, and the
method are in `docs/triage-secrets.md` on the `t335-…` branch of the triage-secrets
repository; merge it before this page points at it as a stable path.

The corpus is safe to commit. Its values are public documentation values (AWS's documented
example key, Stripe's published test key, RFC 5737/2606 addresses) and synthetic tokens for
the GitHub, npm, GitLab, Slack, Sentry, JWT, SMTP, database, docker-auth, k8s, and sshpass
cases. Every synthetic
token is random text that no service issues or accepts; none is live. That property is the
one the guard is supposed to have and the corpus is the demonstration of it.

### v2, measured 2026-12-01 (T-335)

`scripts/triage-secrets.py` v2 adds a deterministic prefilter, chunked excerpts instead of
the 20 KB skip, a content-hash cache, parallel calls, and a reason per row. On the rebuilt
corpus: precision@10 stays 10/10 and the worst clean file stays 0.844, the warm run goes
10.11 s → 5.00 s, and a cached run is 0.19 s. On a real 6-file, 405 KB diff it covers all
405 KB in 3.86 s where v1 skipped the 293 KB `hub.go` and read 27 KB in 9.68 s.

**The prefilter narrows; it does not prove a file is clean.** A placeholder-only file is
annotated, not demoted; a match is a reason to look, never a reason to stop. A file ends
early only when no rule matched anywhere. The floors are the limit: a value under 12
characters for a random token, under 32 for hex, or under 16 for base32, on a name with no
credential keyword, is not a candidate. `--no-prefilter` turns the early end off.

Two findings worth keeping:

- **The engine serialises.** Four concurrent calls to one local backend took 15.5 s where
  one took 3.9 s. Concurrency does not reduce wall time with one engine; fewer and smaller
  calls do.
- **The harness redacts credential literals in a tool call.** A corpus written as full
  literals comes back as `[REDACTED:…]` and tests nothing. Build each value from parts and
  assert it survived.

## Caveats

- **Measured on rizzo only.** The other two engines were not available to compare, so the
  table has no rows for them. The question is portable; the numbers are not, and the
  separate finding that neither laya nor julia can gate on confidence at all is reason to
  expect neither would be the blocker here either.
- **`noul` has no declared polarity.** Read as P(true), which is supported by julia's explicit
  `probabilities` map agreeing with its scalar in both directions. If that inference is wrong,
  every number in this note inverts.
- **34 files is small.** Enough to show the ranges overlap; not enough to characterise a
  model's behaviour on a codebase.

## The script's diff mode was broken until 2026-10-14

`scripts/triage-secrets.py` ran `["diff", "HEAD", …]` — the **system `diff`**, not git — because the
argv was missing `"git"`. GNU diff rejected `--name-only`, the stderr was captured and dropped,
and the tool printed *"nothing changed, so nothing to triage"* for every diff it was asked to
rank. Both the default and `--staged` modes were affected, so following the "run the triage
before a push" rule produced an empty run and no ranking at all — the silent-success shape this
page warns about.

Fixed: `git` is in the argv, and a non-zero git exit now dies loudly rather than printing an
empty result. Verified by ranking a real 5-file diff.

Two more fixes the same day, both about the engine being absent rather than wrong:

- The CLI has a shim at `~/.local/bin/onesystem`. `package.json` declares the bin, but
  `install.sh` has no PATH stage, so the bare name never resolved — every instruction that said
  `onesystem start` (including this script's own error message) named a command that did not
  exist. The shim resolves the checkout from `$ONESYSTEM_DIR`, the installer's default, or the
  dev checkout.
- The script **starts the engine itself** when nothing answers on `:7331`. The daemon exits after
  ten idle minutes by design, so an unattended pre-push run used to come back with no ranking at
  all — the same silent-success shape, from a different cause.

## See also

[MCP tools](../reference/mcp-tools.md) · [Answer payload](../reference/answer-payload.md) ·
[Guardrails](../reference/guardrails.md) · the project's measured comparison
