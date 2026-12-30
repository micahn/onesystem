/**
 * Fake backends for policy tests without a GPU, process, or real clock.
 * Process cleanup is tested with slow-mcp.ts in lifecycle.test.ts.
 */

import type { Backend, BackendState, BackendStatus, CallContext } from "../../src/backend/types.ts"
import { BackendError } from "../../src/backend/types.ts"
import { byteSize, emptyUsage, finish } from "../../src/backend/usage.ts"

export interface FakeBackendOptions {
  name?: string
  transport?: "stdio-mcp" | "systemone-http"
  toolPrefix?: string
  local?: boolean
  /** Answers `tools/list`. */
  tools?: { name: string }[]
  /** Throw this instead of answering. */
  fail?: Error
  /** Resolves with this. Defaults to `{ content: [{ type: "text", text: "ok" }] }`. */
  result?: unknown
}

export class FakeBackend implements Backend {
  readonly name: string
  readonly transport: "stdio-mcp" | "systemone-http"
  readonly toolPrefix?: string
  readonly local: boolean
  /**
   * The declared surface. Defaults to the fixture's own tool list so a fake used against
   * `/catalog` agrees with what it answers `tools/list` — a fake that advertised nothing
   * would make the catalog test pass for the wrong reason.
   */
  readonly tools: readonly string[]

  /** Everything `call` was asked, in order. */
  readonly calls: CallContext[] = []
  /** How many times quiesce was called. */
  quiesceCount = 0
  /** True between a call starting and finishing. */
  busy = false
  #usage = emptyUsage()
  #state: BackendState = "cold"
  #idleMs = 0
  #result: unknown
  #tools: { name: string }[]
  #fail: Error | undefined

  constructor(private readonly options: FakeBackendOptions = {}) {
    this.name = options.name ?? "fake"
    this.transport = options.transport ?? "stdio-mcp"
    this.toolPrefix = options.toolPrefix
    this.local = options.local ?? this.transport === "stdio-mcp"
    this.#result = options.result ?? { content: [{ type: "text", text: "ok" }] }
    this.#tools = options.tools ?? []
    this.#fail = options.fail
    this.tools = this.#tools.map((t) => t.name)
  }

  get state(): BackendState {
    return this.#state
  }

  /** Put the backend in a state without going through a call. For sweep tests. */
  setState(state: BackendState, idleMs = 0): void {
    this.#state = state
    this.#idleMs = idleMs
  }

  async call(ctx: CallContext): Promise<unknown> {
    this.calls.push(ctx)
    this.busy = true
    this.#state = "warm"
    this.#idleMs = 0
    const started = Date.now()
    this.#usage.inBytes += byteSize(ctx.params)
    try {
      if (ctx.method === "tools/list") {
        finish(this.#usage, Date.now() - started, false, { tools: this.#tools }, undefined, ctx.surface)
        return { tools: this.#tools }
      }
      if (this.#fail) throw this.#fail
      // Shaped like a real answer so the counters have something to count, and the tests
      // that assert on `answered` are asserting on the same path production uses.
      const result = this.#result === undefined
        ? { answers: { q: { type: "choice", choice: "a" } } }
        : this.#result
      finish(this.#usage, Date.now() - started, false, result, ctx.tool, ctx.surface)
      return result
    } catch (err) {
      finish(this.#usage, Date.now() - started, true, undefined, ctx.tool, ctx.surface)
      throw err
    } finally {
      this.busy = false
      this.#idleMs = 0
    }
  }

  /** Configurable so a test can make this fake look like it holds GPU memory. */
  pids: number[] = []
  ownedPids(): number[] {
    return [...this.pids]
  }

  async quiesce(): Promise<void> {
    this.quiesceCount++
    this.#state = "cold"
  }

  describe(): BackendStatus {
    return {
      name: this.name,
      transport: this.transport,
      state: this.#state,
      inflight: this.busy ? 1 : 0,
      idleMs: this.#idleMs,
      local: this.local,
      ...this.#usage,
    }
  }
}

/** A backend that never settles, for testing that a deadline actually fires. */
export class HangingBackend implements Backend {
  readonly name = "hanging"
  readonly transport = "stdio-mcp" as const
  readonly local = true
  readonly tools: readonly string[] = []
  #state: BackendState = "cold"
  inflightSeen = 0

  get state(): BackendState {
    return this.#state
  }

  async call(ctx: CallContext): Promise<unknown> {
    this.#state = "warm"
    // Respects the signal if it is ever passed one; does not settle on its own.
    if (ctx.signal) {
      await new Promise<never>((_, reject) => {
        ctx.signal!.addEventListener("abort", () => reject(new Error("aborted")))
      })
    }
    await new Promise(() => {})
    return undefined
  }

  ownedPids(): number[] {
    return []
  }

  async quiesce(): Promise<void> {
    this.#state = "cold"
  }

  describe(): BackendStatus {
    return {
      name: this.name,
      transport: this.transport,
      state: this.#state,
      inflight: this.#state === "warm" ? ++this.inflightSeen : 0,
      idleMs: 0,
      local: true,
      ...emptyUsage(),
    }
  }
}

export { BackendError }
