---
id: choosing-an-engine
title: If you add a second engine
kind: pattern
surface: [cli, http, mcp]
tools: [predict]
engines: [rizzo, laya]
question_types: [choice, score, noul]
status: reference
tags: [pattern, selection, calibration, latency]
measured_at: "2026-12-30, 100 cases across three corpora, RX 9070 XT and Ryzen 7 5800X"
---

# If you add a second engine

onesystem fronts decision engines that answer the same three question types over the same
`{state, questions}` payload. They are not interchangeable, and the differences that matter
are not the ones a feature list would lead you to expect.

**This page matters only if you are choosing.** If one engine is already installed and
answering, [what a model has to provide](../reference/compatibility.md) is the page to read:
it says whether what you have qualifies, and what it cannot do.

The measurements are in the project's published comparison writeup;
the requirements any engine has to meet are in
[what a model has to provide](../reference/compatibility.md).

## What kind of engine you are choosing between

All of them are **classifiers over text**, not generators. None of them writes a summary,
reasons across files, or does arithmetic. The question they answer is always "which of
these things is true" or "where on this scale", and the labels and rubrics are yours. That
is the whole design, and it is why they are cheap and fast next to a language model and
why they are useless outside that shape.

The differences between them are therefore not about capability. They are about three
things:

1. **Whether you can tell when it is unsure.** That decides whether it can run unattended.
2. **How wrong it is when it is wrong.** Random errors get caught by a second look,
   systematic ones do not.
3. **What it costs.** Latency, memory, and whether two of them fit on the card at once.

## Measured on 2026-12-30

The 2026-09-29 comparison is superseded: laya 0.5 (vega) replaced the old encoder, and
rizzo now has quant and CPU variants. The same 100 cases ran with `--repeat 2` against a
separate daemon. Every engine was deterministic: 100/100 repeat pairs were identical.

| engine | device | pooled accuracy | default / wide / broad | high-confidence band (>= 0.70) | wrong above 0.90 | warm | cold | VRAM | install + weights |
|---|---|---|---:|---|---:|---:|---:|---:|---:|---:|
| `vega` (laya 0.5.1) | RX 9070 XT, ROCm 6.4 | 49/100 (49.0%) | 12/20 · 18/44 · 19/36 | 23/37 | 2 | 69 ms | 29.4 s | 2.28 GB | 17.4 GB |
| `rizzo-q8-vulkan` | RX 9070 XT, Vulkan | 85/100 (85.0%) | 17/20 · 38/44 · 30/36 | 52/52 | 0 | 378 ms | 18.2 s | 6.40 GB | 4.52 GB |
| `rizzo-q4_k_m` | RX 9070 XT, Vulkan | 84/100 (84.0%) | 16/20 · 38/44 · 30/36 | 56/58 | 0 | 334 ms | 7.5 s | 4.54 GB | 2.75 GB |
| `rizzo-cpu` | Ryzen 7 5800X, CPU | 86/100 (86.0%) | 17/20 · 38/44 · 31/36 | 51/51 | 0 | 7.0 s | 10.3 s | 0 GB | 4.52 GB |

laya 0.3.21, julia 0.1.0 and rizzo 4B q8 measured on 2026-09-29 were 46/100, 50/100 and
85/100. julia was not re-measured; its runtime was not part of the trial.

## The decision

**Default to `rizzo-q4_k_m` on Vulkan.** It trails `rizzo-q8-vulkan` by one case out of 100
(84/100 against 85/100), and the two agree on 95 of 100 answers. In exchange it uses 1.86 GB
less VRAM (4.54 GB against 6.40 GB), needs 1.77 GB less disk, and starts cold in 7.5 s
against 18.2 s. Keep `rizzo-q8-vulkan` if the single default-corpus case matters more than
the memory headroom.

**Use `rizzo-cpu` when the GPU must stay free.** It scores 86/100 with zero VRAM, but its
7.0 s warm median makes it a batch or fallback engine, not an inline decision engine.

**Use vega when latency and VRAM are the binding constraint and a person checks the
answer.** It is the fastest (69 ms warm) and lightest (2.28 GB), but scores 49/100, costs
17.4 GB to install, and its confidence does not separate right from wrong: mean confidence
is 0.66 when right and 0.62 when wrong, 23/37 answers in the >= 0.70 band are right, and 2
answers above 0.90 are wrong.

**Only the rizzo variants have a usable confidence band.** Their mean confidence is
0.73-0.74 when right against 0.31-0.37 when wrong, with zero wrong answers above 0.90.

## Why calibration beats accuracy in this decision

A model that is right 49% of the time and knows it is unsure is more useful than one that
is right 84% of the time and has no idea. The second still needs checking on every answer;
the first only needs checking on the answers it flags.

That is why the high-band row matters more than the accuracy row. On the 2026-09-29 run,
julia reported above 0.90 confidence on 26 wrong answers, several at exactly 1.0. An
uncertain wrong answer is the useful kind, because it is the one you would check. In the
same way, vega's 23/37 high band cannot be gated on. The rizzo variants can.

## How they fail, which is the part that is not in a feature list

From the 2026-09-29 run of laya 0.3.21, julia 0.1.0 and rizzo:

**The two weak engines are not independent.** On 9 of 44 engineering cases they agreed with
each other against ground truth while rizzo was right. Both also under-assert on `noul`.
Two models agreeing is not two pieces of evidence when they share a bias.

**julia picks the cheap or delegating option.** More memory over streaming the input. Grow
the partition over pruning and rebalancing. Wait and watch over escalating. Forward the
phishing email to a colleague over verifying it out of band. Each is a defensible-sounding
answer that declines to do the work.

**rizzo is the only one never solely responsible for a miss.** On the 44-case engineering
corpus there was no case where rizzo was wrong and both others were right.

## Do not ensemble them

Measured on 2026-09-29, on the same cases:

| strategy | accuracy |
|---|---|
| rizzo alone | **86.4%** |
| three-model majority | 65.9% |
| any engine correct (the ceiling for any router) | 93.2% — 3 cases above rizzo alone |

A majority vote only helps when the engines are of comparable quality. When one is clearly
better than the other two, the modal answer is usually wrong, because two weak engines
outvote the strong one on exactly the cases the strong one finds difficult. And the ceiling
is 3 cases: **perfect routing between these three would gain three cases out of 44**, so
there is almost nothing to win, and the realistic strategy loses 20 points.

If you want a second opinion, make it conditional and one-directional: rizzo answers, and
only its low-confidence tail goes to a human or a slower model.

## The wiring, if you are switching

The requirements that make switching possible are in
[compatibility](../reference/compatibility.md). The two that bite:

- **rizzo is the only engine that takes `state` as either an object or a string.** laya
  needs an object, julia needs a string. A payload written for laya is a validation error
  in julia, and vice versa.
- **The tool name you call is context-dependent.** With one engine enabled it is bare
  (`predict`); with several and no default configured they are all qualified
  (`laya_predict`, `julia_predict`, `rizzo_predict`); with a default configured, that
  engine keeps the bare name. See [MCP tools](../reference/mcp-tools.md).

## See also

[What a model has to provide](../reference/compatibility.md) ·
[Guardrails](../reference/guardrails.md) · [Multi-question batches](multi-question-batches.md) ·
the project's full A/B/C writeup
