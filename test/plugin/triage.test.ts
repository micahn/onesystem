/**
 * The triage tool speaks the script's v2 `--json` interface.
 *
 * The script ranks a diff for credential risk. It is a separate file from this plugin
 * (the vault keeps the stable path and the engine does the work), so the plugin's whole
 * job is: find the script, ask for the machine document, and refuse anything that is not
 * v2. These tests use a fake interpreter script, so they need no engine and no diff.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import plugin from "../../src/plugin/index.ts"
import { resolveTriageScript } from "../../src/plugin/triage.ts"
import { startStubDaemon, STUB_TOOLS, type StubDaemon } from "../fixtures/stub-daemon.ts"

const cleanups: (() => Promise<void>)[] = []
const dirs: string[] = []
const saved = { triage: process.env.ONESYSTEM_TRIAGE, python: process.env.ONESYSTEM_PYTHON }

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!().catch(() => {})
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }).catch(() => {})
  if (saved.triage === undefined) delete process.env.ONESYSTEM_TRIAGE
  else process.env.ONESYSTEM_TRIAGE = saved.triage
  if (saved.python === undefined) delete process.env.ONESYSTEM_PYTHON
  else process.env.ONESYSTEM_PYTHON = saved.python
})

interface Registered {
  name: string
  description: string
  input: unknown
  execute: (input: unknown, context?: { signal?: AbortSignal }) => Promise<{ content: string }>
}

interface Harness {
  registered: Registered[]
  stub: StubDaemon
}

/** A stand-in for the real script: records argv, then prints what the test asks for. */
async function fakeScript(body: string): Promise<{ script: string; argv: string }> {
  const dir = await mkdtemp(join(tmpdir(), "onesystem-triage-"))
  dirs.push(dir)
  const argv = join(dir, "argv.json")
  const script = join(dir, "triage-secrets.py")
  await writeFile(
    script,
    `import json, sys\n` +
      `open(${JSON.stringify(argv)}, "w").write(json.dumps(sys.argv[1:]))\n` +
      body,
  )
  return { script, argv }
}

const DOC = {
  tool: "triage-secrets",
  version: 2,
  mode: "diff",
  engines: ["rizzo"],
  elapsed_ms: 12,
  cache: { hits: 0, misses: 0 },
  files: [{ path: "a.txt", score: 0.8, size: 3, engine: "rizzo", reason: "assignment", chunk: 0, cached: false }],
  skipped: [],
}

/** Python has no JSON literals; parse a JSON string instead of emitting `false`. */
function emit(doc: unknown): string {
  return `print(json.dumps(json.loads(${JSON.stringify(JSON.stringify(doc))})))\n`
}

async function harness(script: string): Promise<Harness> {
  process.env.ONESYSTEM_TRIAGE = script
  const stub = await startStubDaemon({ laya: STUB_TOOLS.laya })
  cleanups.push(() => stub.close())
  const registered: Registered[] = []
  const ctx = {
    options: { ...(await stub.cli()) },
    tool: {
      transform: async (cb: (e: { add(t: unknown): void }) => void) => {
        cb({ add: (t: unknown) => registered.push(t as Registered) })
        return { dispose: async () => {} }
      },
      reload: async () => {},
      hook: async () => ({ dispose: async () => {} }),
    },
  }
  const cleanup = await plugin.setup(ctx as never)
  cleanups.push(async () => void (await cleanup?.()))
  return { registered, stub }
}

describe("the triage tool uses the v2 --json interface", () => {
  test("the plugin registers triage_secrets beside the model tools", async () => {
    const { script } = await fakeScript(emit(DOC))
    const h = await harness(script)
    const names = h.registered.map((r) => r.name)
    expect(names).toContain("triage_secrets")
    // The model's tools are unchanged; this is an addition, not a replacement.
    expect(names).toContain("predict")
  })

  test("a call passes --json, and --staged and the paths when given", async () => {
    const { script, argv } = await fakeScript(emit(DOC))
    const h = await harness(script)
    const tool = h.registered.find((r) => r.name === "triage_secrets")!
    const answer = await tool.execute({ staged: true, paths: ["a.txt", "b.txt"] })
    expect(JSON.parse(await readFile(argv, "utf8"))).toEqual(["--json", "--staged", "a.txt", "b.txt"])
    expect(JSON.parse(answer.content)).toEqual(DOC)
  })

  test("it asks for the diff when no arguments are given", async () => {
    const { script, argv } = await fakeScript(emit(DOC))
    const h = await harness(script)
    await h.registered.find((r) => r.name === "triage_secrets")!.execute({})
    expect(JSON.parse(await readFile(argv, "utf8"))).toEqual(["--json"])
  })

  test("an empty diff is a valid document, not an error", async () => {
    const empty = { ...DOC, files: [], skipped: [] }
    const { script } = await fakeScript(emit(empty))
    const h = await harness(script)
    const answer = await h.registered.find((r) => r.name === "triage_secrets")!.execute({})
    expect(JSON.parse(answer.content).files).toEqual([])
  })

  test("a v1 text-only script is refused, not returned as a ranking", async () => {
    const { script } = await fakeScript(`print("  0.800  a.txt")\n`)
    const h = await harness(script)
    const tool = h.registered.find((r) => r.name === "triage_secrets")!
    await expect(tool.execute({})).rejects.toThrow(/--json/)
  })

  test("a version 1 document is refused", async () => {
    const { script } = await fakeScript(emit({ ...DOC, version: 1 }))
    const h = await harness(script)
    const tool = h.registered.find((r) => r.name === "triage_secrets")!
    await expect(tool.execute({})).rejects.toThrow(/version 2/)
  })

  test("a non-zero exit carries the script's own reason", async () => {
    const { script } = await fakeScript(`import sys\nsys.stderr.write("no engines are enabled")\nsys.exit(1)\n`)
    const h = await harness(script)
    const tool = h.registered.find((r) => r.name === "triage_secrets")!
    await expect(tool.execute({})).rejects.toThrow(/no engines are enabled/)
  })

  test("no script means no tool, and the model tools still register", async () => {
    process.env.ONESYSTEM_TRIAGE = "/definitely/not/here/triage-secrets.py"
    const stub = await startStubDaemon({ laya: STUB_TOOLS.laya })
    cleanups.push(() => stub.close())
    const registered: string[] = []
    const ctx = {
      options: { ...(await stub.cli()) },
      tool: {
        transform: async (cb: (e: { add(t: { name: string }): void }) => void) => {
          cb({ add: (t) => registered.push(t.name) })
          return { dispose: async () => {} }
        },
        reload: async () => {},
        hook: async () => ({ dispose: async () => {} }),
      },
    }
    const cleanup = await plugin.setup(ctx as never)
    cleanups.push(async () => void (await cleanup?.()))
    expect(registered).toEqual(["predict", "status"])
  })
})

describe("where the script is found", () => {
  test("the new home wins, and the old path is the fallback for its last release", async () => {
    const dir = await mkdtemp(join(tmpdir(), "onesystem-home-"))
    dirs.push(dir)
    const newHome = join(dir, "Jarvis_Home", "scripts")
    const oldPath = join(dir, "Vault", "onesystem", "scripts")
    const { mkdir } = await import("node:fs/promises")
    await mkdir(newHome, { recursive: true })
    await mkdir(oldPath, { recursive: true })
    const oldScript = join(oldPath, "triage-secrets.py")
    const newScript = join(newHome, "triage-secrets.py")
    await writeFile(oldScript, "")
    await writeFile(newScript, "")

    expect(resolveTriageScript({}, dir)).toBe(newScript)
    await rm(newScript)
    // The old path is a shim that execs the new home; it stays a valid fallback.
    expect(resolveTriageScript({}, dir)).toBe(oldScript)
  })

  test("an explicit override wins, and a missing one registers nothing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "onesystem-home-"))
    dirs.push(dir)
    const chosen = join(dir, "chosen.py")
    await writeFile(chosen, "")
    expect(resolveTriageScript({ ONESYSTEM_TRIAGE: chosen }, dir)).toBe(chosen)
    expect(resolveTriageScript({ ONESYSTEM_TRIAGE: join(dir, "missing.py") }, dir)).toBe(null)
  })
})
