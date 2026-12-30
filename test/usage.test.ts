/**
 * Usage totals and timing must include failures instead of making them look like speedups.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { byteSize, countAnswers, emptyUsage, finish, record } from "../src/backend/usage.ts"
import { FakeBackend } from "./fixtures/fake-backend.ts"
import { healthReport } from "../src/health.ts"
import { serve, type RunningDaemon } from "../src/http.ts"
import { Supervisor } from "../src/supervisor.ts"
import { validate } from "../src/config.ts"

const running: RunningDaemon[] = []
let restoreStderr: (() => void) | null = null

afterEach(async () => {
  restoreStderr?.()
  restoreStderr = null
  while (running.length) await running.pop()!.close().catch(() => {})
})

/** Capture daemon stderr, which is what `daemon.log` is written from. */
function captureLog(): string[] {
  restoreStderr?.()
  const lines: string[] = []
  const original = process.stderr.write.bind(process.stderr)
  process.stderr.write = ((s: any) => (lines.push(String(s)), true)) as typeof process.stderr.write
  restoreStderr = () => {
    process.stderr.write = original
  }
  return lines
}

async function startDaemon(fake: FakeBackend): Promise<{ url: string; supervisor: Supervisor }> {
  const config = validate(
    {
      port: 0,
      idleShutdownSecs: 300,
      idleSweepSecs: 5,
      requestTimeoutSecs: 2,
      backends: {
        laya: {
          transport: "stdio-mcp",
          command: ["/bin/true"],
          startupTimeoutSecs: 1,
          tools: ["predict"],
          toolPrefix: "laya_",
        },
      },
    },
    "test",
  )
  const supervisor = new Supervisor(config, { createBackend: () => fake })
  const daemon = await serve(config, supervisor)
  running.push(daemon)
  return { url: daemon.url, supervisor }
}

function postJson(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
}

/** Drive a full MCP handshake, so the MCP surface is exercised for real. */
async function mcpSession(url: string, backend: string) {
  const init = await fetch(`${url}/mcp/${backend}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } },
    }),
  })
  const id = init.headers.get("mcp-session-id")
  expect(id).toBeTruthy()
  await init.text()
  return {
    call: (method: string, params: unknown = {}) =>
      fetch(`${url}/mcp/${backend}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-session-id": id!,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method, params }),
      }).then((r) => r.text()),
  }
}

/**
 * Keep the per-call lines: each carries a JSON tail with `backend` and `tool`.
 * Other log lines (listening, cold start, session) do not.
 */
function callLines(text: string): { raw: string; fields: Record<string, unknown> }[] {
  const found: { raw: string; fields: Record<string, unknown> }[] = []
  for (const raw of text.split("\n")) {
    const match = raw.match(/\{.*\}$/)
    if (!match) continue
    let fields: Record<string, unknown>
    try {
      fields = JSON.parse(match[0]) as Record<string, unknown>
    } catch {
      continue
    }
    if (typeof fields.backend === "string" && typeof fields.tool === "string") found.push({ raw, fields })
  }
  return found
}

describe("usage", () => {
  test("starts empty, with no latency to report rather than a zero one", () => {
    const u = emptyUsage()
    expect(u as unknown as Record<string, unknown>).toEqual({
      calls: 0,
      errors: 0,
      lastMs: null,
      meanMs: null,
      inBytes: 0,
      outBytes: 0,
      answered: 0,
      byType: {},
      byTool: {},
      bySurface: {},
    })
    // Zero would be a claim that a call took no time. Null is "we do not know yet", which
    // is the truth before the first call.
  })

  test("a call is counted and timed", () => {
    const u = emptyUsage()
    finish(u, 120, false)
    expect(u.calls).toBe(1)
    expect(u.errors).toBe(0)
    expect(u.lastMs).toBe(120)
    expect(u.meanMs).toBe(120)
  })

  test("the mean is a running mean, not a sum divided by the latest count", () => {
    const u = emptyUsage()
    finish(u, 100, false)
    finish(u, 200, false)
    finish(u, 300, false)
    expect(u.lastMs).toBe(300)
    expect(u.meanMs).toBe(200)
  })

  test("a failed call still counts and still has a duration", () => {
    // Dropping failures from the timing would make a backend that is failing after 30s
    // of cold load look like the fastest thing in the system.
    const u = emptyUsage()
    finish(u, 100, false)
    finish(u, 5000, true)
    expect(u.calls).toBe(2)
    expect(u.errors).toBe(1)
    expect(u.lastMs).toBe(5000)
    expect(u.meanMs).toBe(2550)
  })

  test("record wraps a call and folds in the result", async () => {
    const u = emptyUsage()
    let t = 0
    const clock = () => (t += 50)
    const value = await record(u, async () => "ok", clock)
    expect(value).toBe("ok")
    expect(u.calls).toBe(1)
    expect(u.lastMs).toBe(50)
  })

  test("record rethrows but still counts the failure", async () => {
    const u = emptyUsage()
    let t = 0
    await expect(
      record(u, async () => {
        throw new Error("boom")
      }, () => (t += 30)),
    ).rejects.toThrow("boom")
    expect(u.calls).toBe(1)
    expect(u.errors).toBe(1)
  })
  test("the clock is called as a function, not dereferenced", async () => {
    // A bare method reference loses its receiver, and the symptom is a `this is undefined`
    // thrown from inside the clock -- which looks like a timing bug and is not one. The
    // clock is deliberately method-shaped, and the call is a closure over it.
    const u = emptyUsage()
    const clock = { at: 0, now(): number { return (this.at += 20) } }
    await record(u, async () => "ok", () => clock.now())
    expect(u.lastMs).toBe(20)
  })
})

describe("usage reaches the health report", () => {
  test("the counters ride out on the existing report, with no new endpoint", async () => {
    const fake = new FakeBackend({ name: "m" })
    await fake.call({ method: "tools/call", params: {} })
    await fake.call({ method: "tools/call", params: {} })

    const status = fake.describe()
    expect(status.calls).toBeGreaterThanOrEqual(1)
    const report = healthReport({ idleShutdownSecs: 600, backends: [status] })
    // A consumer reading /health gets the usage with no extra request, because the backends
    // were already in the payload.
    expect(report.backends[0]!.calls).toBe(status.calls)
    expect(report.backends[0]!.lastMs).toBe(status.lastMs)
  })

  test("a backend that has never been called reports null latency, not zero", () => {
    const fake = new FakeBackend({ name: "cold" })
    const s = fake.describe()
    expect(s.calls).toBe(0)
    expect(s.lastMs).toBeNull()
    expect(s.meanMs).toBeNull()
  })
})


describe("volume", () => {
  test("bytes are counted in both directions", async () => {
    const u = emptyUsage()
    const payload = { state: "a".repeat(100), questions: { q: 1 } }
    await record(u, async () => ({ answers: {} }), Date.now, payload)
    expect(u.inBytes).toBe(Buffer.byteLength(JSON.stringify(payload)))
    expect(u.outBytes).toBeGreaterThan(0)
  })

  test("questions are counted and broken down by type", () => {
    const u = emptyUsage()
    finish(u, 1, false, {
      answers: {
        a: { type: "choice", choice: "x" },
        b: { type: "noul" },
        c: { type: "choice", choice: "y" },
      },
    })
    expect(u.answered).toBe(3)
    expect(u.byType).toEqual({ choice: 2, noul: 1 })
  })

  test("counts accumulate across calls", () => {
    const u = emptyUsage()
    finish(u, 1, false, { answers: { a: { type: "choice" } } })
    finish(u, 1, false, { answers: { b: { type: "score" }, c: { type: "score" } } })
    expect(u.answered).toBe(3)
    expect(u.byType).toEqual({ choice: 1, score: 2 })
  })

  test("an answer with no type is counted as unknown, not dropped", () => {
    // Dropping it would make the total disagree with the number of questions asked, which
    // is the one thing this number has to be right about.
    const u = emptyUsage()
    finish(u, 1, false, { answers: { a: {}, b: { type: "choice" } } })
    expect(u.answered).toBe(2)
    expect(u.byType).toEqual({ unknown: 1, choice: 1 })
  })

  test("answers are found inside an MCP content block, where they actually arrive", () => {
    // The bug this catches: a model answering in JSON puts that JSON in a *string* inside
    // the first text content block, so the object the adapter holds is the protocol's
    // rather than the model's. Looking for `answers` on it directly finds nothing, and the
    // counter reads a permanent zero while the byte count beside it looks perfectly fine.
    const u = emptyUsage()
    finish(u, 1, false, {
      content: [
        {
          type: "text",
          text: JSON.stringify({ answers: { q: { type: "choice" }, r: { type: "noul" } } }),
        },
      ],
    })
    expect(u.answered).toBe(2)
    expect(u.byType).toEqual({ choice: 1, noul: 1 })
  })

  test("a text block that is not JSON is not counted and does not throw", () => {
    const u = emptyUsage()
    expect(() => finish(u, 1, false, { content: [{ type: "text", text: "the answer is 42" }] })).not.toThrow()
    expect(u.answered).toBe(0)
  })

  test("an object with answers already unwrapped still counts", () => {
    const u = emptyUsage()
    finish(u, 1, false, { answers: { q: { type: "score" } } })
    expect(u.answered).toBe(1)
  })

  test("a result that is not a decision is counted as zero, not guessed at", () => {
    // `tools/list` and the systemone pass-through both return something else entirely.
    const u = emptyUsage()
    finish(u, 1, false, { tools: [{ name: "predict" }] })
    expect(u.answered).toBe(0)
    expect(u.byType).toEqual({})
    expect(countAnswers({ tools: [] })).toBeNull()
    expect(countAnswers(null)).toBeNull()
    expect(countAnswers("nope")).toBeNull()
  })

  test("an unserialisable payload does not throw after a call that worked", () => {
    const u = emptyUsage()
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(byteSize(circular)).toBe(0)
    expect(() => finish(u, 1, false, circular)).not.toThrow()
  })
})

describe("the per-call record", () => {
  test("a POST /call writes one info line with backend, tool, outcome, duration and surface", async () => {
    const lines = captureLog()
    const fake = new FakeBackend({ name: "laya", toolPrefix: "laya_", tools: [{ name: "predict" }] })
    const { url } = await startDaemon(fake)

    const res = await postJson(`${url}/call`, {
      backend: "laya",
      tool: "predict",
      arguments: { state: { topic: "t" }, questions: { q: { type: "choice" } } },
    })
    expect(res.status).toBe(200)
    await res.text()

    const records = callLines(lines.join(""))
    expect(records).toHaveLength(1)
    const { raw, fields } = records[0]!
    // The issue's complaint: info level showed cold starts and idle shutdowns, not calls.
    expect(raw).toContain("] info ")
    // `backend` names the model, so `tool` is the bare name without its toolPrefix.
    expect(fields).toMatchObject({ backend: "laya", tool: "predict", outcome: "ok", surface: "call" })
    expect(typeof fields.durationMs).toBe("number")
    expect(fields.durationMs as number).toBeGreaterThanOrEqual(0)
  })

  test("the recorded duration is the call's own elapsed time", async () => {
    const lines = captureLog()
    const fake = new FakeBackend({ name: "laya", toolPrefix: "laya_", tools: [{ name: "predict" }] })
    const original = fake.call.bind(fake)
    fake.call = async (ctx) => {
      await Bun.sleep(40)
      return original(ctx)
    }
    const { url } = await startDaemon(fake)

    const res = await postJson(`${url}/call`, { backend: "laya", tool: "predict", arguments: {} })
    await res.text()

    const [record] = callLines(lines.join(""))
    expect(record).toBeDefined()
    // A constant zero would not measure the wait the caller actually paid.
    expect(record!.fields.durationMs as number).toBeGreaterThanOrEqual(30)
  })

  test("the mcp surface is recorded separately, with the bare tool name", async () => {
    const lines = captureLog()
    const fake = new FakeBackend({ name: "laya", toolPrefix: "laya_", tools: [{ name: "predict" }] })
    const { url } = await startDaemon(fake)

    const session = await mcpSession(url, "laya")
    await session.call("tools/call", { name: "laya_predict", arguments: {} })

    const records = callLines(lines.join(""))
    expect(records).toHaveLength(1)
    expect(records[0]!.fields).toMatchObject({
      backend: "laya",
      tool: "predict",
      outcome: "ok",
      surface: "mcp",
    })
    expect(typeof records[0]!.fields.durationMs).toBe("number")
  })

  test("a failed call records outcome error", async () => {
    const lines = captureLog()
    const fake = new FakeBackend({
      name: "laya",
      toolPrefix: "laya_",
      tools: [{ name: "predict" }],
      fail: new Error("backend exploded"),
    })
    const { url } = await startDaemon(fake)

    const res = await postJson(`${url}/call`, { backend: "laya", tool: "predict", arguments: {} })
    expect(res.status).toBe(500)
    await res.text()

    const records = callLines(lines.join(""))
    expect(records).toHaveLength(1)
    expect(records[0]!.fields).toMatchObject({
      backend: "laya",
      tool: "predict",
      outcome: "error",
      surface: "call",
    })
  })

  test("the call line carries no request payload, result payload, or secret", async () => {
    const lines = captureLog()
    const secret = "sk-test-SECRET-0123456789"
    const long = "A".repeat(20_000)
    const fake = new FakeBackend({
      name: "laya",
      toolPrefix: "laya_",
      tools: [{ name: "predict" }],
      result: { answers: { q: { type: "choice", choice: `RESULT-${secret}` } } },
    })
    const { url } = await startDaemon(fake)

    const res = await postJson(`${url}/call`, {
      backend: "laya",
      tool: "predict",
      arguments: { apiKey: secret, state: { notes: long }, questions: { q: { type: "choice" } } },
    })
    expect(res.status).toBe(200)
    await res.text()

    const text = lines.join("")
    expect(callLines(text)).toHaveLength(1)
    expect(text).not.toContain(secret)
    expect(text).not.toContain(long)
    expect(text).not.toContain("RESULT-")
  })

  test("the call line bounds a long tool name instead of logging it whole", async () => {
    const lines = captureLog()
    const fake = new FakeBackend({ name: "laya", toolPrefix: "laya_", tools: [{ name: "predict" }] })
    const { url } = await startDaemon(fake)

    await postJson(`${url}/call`, { backend: "laya", tool: "x".repeat(10_000), arguments: {} }).then((r) =>
      r.text(),
    )

    const records = callLines(lines.join(""))
    expect(records).toHaveLength(1)
    // A caller-controlled name must not make the log line unbounded.
    expect(records[0]!.raw.length).toBeLessThan(600)
  })
})

describe("per-call usage counters", () => {
  test("health counts completed calls by tool and by surface", async () => {
    const fake = new FakeBackend({ name: "laya", toolPrefix: "laya_", tools: [{ name: "predict" }] })
    const { url, supervisor } = await startDaemon(fake)
    await postJson(`${url}/call`, { backend: "laya", tool: "predict", arguments: {} }).then((r) => r.text())
    const session = await mcpSession(url, "laya")
    await session.call("tools/call", { name: "laya_predict", arguments: {} })

    const report = healthReport({ idleShutdownSecs: 300, backends: supervisor.snapshot().backends })
    const body = JSON.parse(JSON.stringify(report)) as {
      backends: { name: string; byTool?: Record<string, number>; bySurface?: Record<string, number> }[]
    }
    const status = body.backends.find((b) => b.name === "laya")!
    expect(status.byTool).toEqual({ predict: 2 })
    expect(status.bySurface).toEqual({ call: 1, mcp: 1 })
  })

  test("a failed call still counts under its tool and surface", async () => {
    const fake = new FakeBackend({
      name: "laya",
      toolPrefix: "laya_",
      tools: [{ name: "predict" }],
      fail: new Error("backend exploded"),
    })
    const { url, supervisor } = await startDaemon(fake)
    const res = await postJson(`${url}/call`, { backend: "laya", tool: "predict", arguments: {} })
    expect(res.status).toBe(500)
    await res.text()

    const report = healthReport({ idleShutdownSecs: 300, backends: supervisor.snapshot().backends })
    const body = JSON.parse(JSON.stringify(report)) as {
      backends: { name: string; byTool?: Record<string, number>; bySurface?: Record<string, number> }[]
    }
    const status = body.backends.find((b) => b.name === "laya")!
    expect(status.byTool).toEqual({ predict: 1 })
    expect(status.bySurface).toEqual({ call: 1 })
  })
})
