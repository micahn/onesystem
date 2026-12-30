---
id: models
title: The models, and where they document themselves
kind: reference
surface: [mcp, http, cli]
tools: [predict]
engines: [julia, laya, rizzo]
question_types: [choice, score, noul]
status: reference
tags: [reference, models, upstream, links]
---

# The models, and where they document themselves

This wiki documents **onesystem**: the service, the contract, and where a decision engine
fits in a workflow. It does not document the engines. Three projects change on their own
schedules, and a paraphrase of their APIs in here would be wrong within a release.

So: what follows is the minimum you need to know to choose and to port, and a link to the
authoritative source for everything else.

## laya

**<https://huggingface.co/convaiinnovations/laya>**

The widest surface of the three, and the only engine with more than `predict`: `status`,
`route`, `decide`, `shortlist`, `preset`, and two batch variants. Non-autoregressive, so
`route` can pick a workflow from a description without a language model in the loop, and
`shortlist` does high-cardinality ranking by embedding the options and keeping the top *k*.

Needs `state` as an **object**. Runs on torch, so it wants a working accelerator — the
classic encoder is 2.9 GB; the 0.5 default (vega) is larger, see the measurement below.

Two things worth knowing that its own docs do not lead with:

- `action.act_probability` is `1.0` on every answer and is not a confidence. See
  [Guardrails](guardrails.md).
- Its `noul` confidence is `1 − noul`, so it reports P(false) under the name confidence.

Its 34-label behaviour is worth reading if you hit a warning: 34 labels measured *better*
than a hand-picked 10 on the same input. The clamp is real; it was not the cause of the bad
result it was blamed for.

**0.5 changed what "laya" means (2026-11-19).** Since 0.5.0 the default is not the encoder
above but [vega](https://github.com/NandhaKishorM/vegaml): a 14.3M decision engine over a
frozen 0.8B reader, with calibrated probabilities, conformal prediction sets, an `abstain`
flag and continuous learning. `laya.Agent("convaiinnovations/laya")` still loads the classic
encoder. The answer keeps laya's shape (`choice`, `score`, `noul`, `probabilities`,
`answer_confidence`) and adds vega's fields; `laya-mcp-server` still ships. It needs torch,
so it needs a PyTorch-supported accelerator or CPU.

**Measured 2026-12-30 (vega, laya 0.5.1, ROCm 6.4):** 49/100, 69 ms warm, 2.28 GB
VRAM, 29.4 s cold, 17.4 GB install. Its confidence does not separate right from wrong
(mean 0.66 when right, 0.62 when wrong; 23/37 in the >= 0.70 band; 2 wrong answers above
0.90), so it cannot gate an unattended call. Use it for fast, low-VRAM decisions where a
person reads the answer.

## julia

**<https://huggingface.co/SupersonicLabs/Julia-1>** (package `supersonic-julia`)

Ships a library and **no server**, so the MCP surface is a shim in the onesystem repo —
`src/shims/julia-mcp.py`. That is worth knowing before you go looking for an endpoint.

Needs `state` as a **string**. The smallest footprint of the three at 1.0 GB, and the
fastest warm at 16 ms.

The reason to be careful with it: it reports above `0.90` confidence on 26 wrong answers,
several at exactly `1.0`, and it reliably picks the cheap or delegating option — more memory
over streaming, grow the partition over pruning, wait and watch over escalating.

Not re-measured on 2026-12-30: its runtime was not part of that trial. The numbers above
are from 2026-09-29.

## rizzo

**<https://github.com/Rizzo-AI-Academy/rizzo-flow>**

Ships its own server, its own pinned llama.cpp runtime and its own weights, and is installed
by cloning rather than resolved from a manifest. It is the only one of the three that runs
on AMD over Vulkan, which is what makes it usable on AMD hardware at all.

Needs `state` as either an object **or** a string — the only engine that does — which makes
it the portable choice when a caller does not want to branch. Reports its own internals per
call: input tokens, inference time, queue time, peak device bytes.

By a wide margin the most accurate of the three, and the only one whose confidence is usable
as a gate.

**Measured 2026-12-30 (100 cases, --repeat 2):**

| variant | pooled accuracy | high band (>= 0.70) | wrong above 0.90 | warm | cold | VRAM | install + weights |
|---|---:|---|---:|---:|---:|---:|---:|
| 4B q4_k_m, Vulkan | 84/100 | 56/58 | 0 | 334 ms | 7.5 s | 4.54 GB | 2.75 GB |
| 4B q8_0, Vulkan | 85/100 | 52/52 | 0 | 378 ms | 18.2 s | 6.40 GB | 4.52 GB |
| 4B q8_0, CPU | 86/100 | 51/51 | 0 | 7.0 s | 10.3 s | 0 GB | 4.52 GB |

The recommended default is `q4_k_m` on Vulkan: one case behind q8_0, 1.86 GB less VRAM,
and a 7.5 s cold start. CPU is for when the GPU must stay free.

It also has its own benchmark suite and published results upstream, which are worth reading
if you want numbers that are not from this machine.

**Upstream is quiet (checked 2026-11-21).** `rizzo-flow` has had no code commits since
2026-09-25; there are 11 open issues and 14 open PRs, and the org's recent work is
`rizzo-pii` and `rizzo-ocr`, not the decision engine. The weights and runtime are unchanged;
the 2026-12-30 measurements above are the current numbers, but do not expect fixes upstream.

## When to read past this wiki

| you want | go to |
|---|---|
| the full question-type spec | each project's own docs; the shapes are in [compatibility](compatibility.md) |
| a language-specific binding | the project's docs — onesystem has no Python API, it is an HTTP and MCP service |
| ONNX, LangChain, or a hosted endpoint | laya's docs. onesystem runs models locally, as processes or as a local service |
| benchmarks not taken on this machine | rizzo's `benchmarks/`, and the [A/B/C writeup](https://micahn.github.io/onesystem-ab/) |

## See also

[What a model has to provide](compatibility.md) ·
[Choosing an engine](../patterns/choosing-an-engine.md) · [Backends](backends.md)
