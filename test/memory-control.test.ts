/**
 * Daemon memory control: per-backend idle windows, releasing one backend on demand,
 * and concurrent `start` calls that see an already-serving daemon as success.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createServer } from "node:net"
import { spawn } from "node:child_process"
import { validate, type Config } from "../src/config.ts"
import { Supervisor } from "../src/supervisor.ts"
import { serve, type RunningDaemon } from "../src/http.ts"
import { runDaemon } from "../src/daemon.ts"
import { probeHealth } from "../src/health.ts"
import { FakeBackend } from "./fixtures/fake-backend.ts"

const cleanups: (() => Promise<void>)[] = []
const dirs: string[] = []
const running: RunningDaemon[] = []

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!().catch(() => {})
  while (running.length) await running.pop()!.close().catch(() => {})
  while (dirs.length) await rm(dirs.pop()!, { recursive: true, force: true })
})

const CLI = new URL("../src/cli.ts", import.meta.url).pathname

function stdio(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    transport: "stdio-mcp",
    command: ["/bin/true"],
    startupTimeoutSecs: 0.1,
    tools: ["predict"],
    ...extra,
  }
}

function configFor(names: string[], extra: Record<string, unknown> = {}): Config {
  const backends: Record<string, unknown> = {}
  for (const name of names) backends[name] = stdio()
  return validate(
    {
      port: 0,
      idleShutdownSecs: 300,
      idleSweepSecs: 5,
      requestTimeoutSecs: 2,
      backends,
      ...extra,
    },
    "test",
  )
}

async function serveFakes(
  config: Config,
  fakes: Record<string, FakeBackend>,
): Promise<{ daemon: RunningDaemon; url: string }> {
  const supervisor = new Supervisor(config, {
    createBackend: (name) => {
      const fake = fakes[name]
      if (!fake) throw new Error(`no fake for ${name}`)
      return fake
    },
  })
  const daemon = await serve(config, supervisor)
  running.push(daemon)
  return { daemon, url: daemon.url }
}

function postJson(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
}

/** Run the real CLI and resolve with its exit code. */
function cli(args: string[], env: Record<string, string> = {}): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      env: { ...process.env, ...env },
      stdio: ["ignore", "ignore", "ignore"],
    })
    child.on("error", () => resolve(127))
    child.on("close", (code) => resolve(code ?? 1))
  })
}

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => resolve())
  })
  const address = server.address()
  const port = typeof address === "object" && address ? address.port : 0
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

describe("per-backend idleShutdownSecs", () => {
  test("validate keeps a backend override and leaves an absent one undefined", () => {
    const config = validate(
      {
        idleShutdownSecs: 600,
        backends: {
          quick: stdio({ idleShutdownSecs: 30 }),
          plain: stdio(),
        },
      },
      "test",
    )
    const quick = config.backends.quick as { idleShutdownSecs?: number }
    const plain = config.backends.plain as { idleShutdownSecs?: number }
    expect(quick.idleShutdownSecs).toBe(30)
    expect(plain.idleShutdownSecs).toBeUndefined()
  })

  test("validate rejects a non-positive backend override", () => {
    expect(() =>
      validate({ backends: { x: stdio({ idleShutdownSecs: 0 }) } }, "test"),
    ).toThrow(/idleShutdownSecs/)
    expect(() =>
      validate({ backends: { x: stdio({ idleShutdownSecs: "soon" }) } }, "test"),
    ).toThrow(/idleShutdownSecs/)
  })

  test("validate rejects a backend override below idleSweepSecs", () => {
    expect(() =>
      validate(
        {
          idleShutdownSecs: 600,
          idleSweepSecs: 5,
          backends: { quick: stdio({ idleShutdownSecs: 2 }) },
        },
        "test",
      ),
    ).toThrow(/backends\.quick\.idleShutdownSecs/)
  })

  test("the sweep reaps a backend after its own window, not the global one", () => {
    const quick = new FakeBackend({ name: "quick" })
    const plain = new FakeBackend({ name: "plain" })
    // Both are 5s idle. Global window is 10s; quick overrides it to 2s.
    quick.setState("warm", 5_000)
    plain.setState("warm", 5_000)

    const config = validate(
      {
        idleShutdownSecs: 10,
        idleSweepSecs: 1,
        requestTimeoutSecs: 2,
        backends: {
          quick: stdio({ idleShutdownSecs: 2 }),
          plain: stdio(),
        },
      },
      "test",
    )
    const supervisor = new Supervisor(config, {
      createBackend: (name) => (name === "quick" ? quick : plain),
    })
    let idle = 0
    supervisor.watchIdle(() => {
      idle++
    })
    supervisor.sweep()

    expect(quick.quiesceCount).toBe(1)
    expect(plain.quiesceCount).toBe(0)
    // One backend is still warm, so the daemon does not wind itself down.
    expect(idle).toBe(0)
  })

  test("the sweep leaves alone a backend whose override outlasts the global window", () => {
    const patient = new FakeBackend({ name: "patient" })
    patient.setState("warm", 5_000)

    const config = validate(
      {
        idleShutdownSecs: 2,
        idleSweepSecs: 1,
        requestTimeoutSecs: 2,
        backends: {
          patient: stdio({ idleShutdownSecs: 10 }),
        },
      },
      "test",
    )
    const supervisor = new Supervisor(config, {
      createBackend: () => patient,
    })
    supervisor.watchIdle(() => {})
    supervisor.sweep()

    expect(patient.quiesceCount).toBe(0)
  })
})

describe("releasing one backend", () => {
  test("POST /release unloads only the named backend and leaves the daemon and others warm", async () => {
    const a = new FakeBackend({ name: "a" })
    const b = new FakeBackend({ name: "b" })
    a.setState("warm", 0)
    b.setState("warm", 0)
    const { url } = await serveFakes(configFor(["a", "b"]), { a, b })

    const res = await postJson(`${url}/release`, { backend: "a" })
    expect(res.status).toBe(200)
    await res.text()

    expect(a.quiesceCount).toBe(1)
    expect(a.describe().state).toBe("cold")
    expect(b.quiesceCount).toBe(0)
    expect(b.describe().state).toBe("warm")

    const health = await probeHealth(url)
    expect(health).not.toBeNull()
    expect(health!.backends.find((backend) => backend.name === "b")!.state).toBe("warm")
  })

  test("releasing the only warm backend leaves the daemon up after idle sweeps", async () => {
    const dir = await mkdtemp(join(tmpdir(), "onesystem-memory-"))
    dirs.push(dir)
    const a = new FakeBackend({ name: "a" })
    a.setState("warm", 0)

    const daemon = await runDaemon(configFor(["a"], { idleSweepSecs: 1 }), {
      lockFile: join(dir, "daemon.lock"),
      handleSignals: false,
      createBackend: () => a,
    })
    cleanups.push(() => daemon.close())

    // Let one sweep observe the warm backend, so the once-warm idle trigger is armed.
    await Bun.sleep(1_200)

    const res = await postJson(`${daemon.url}/release`, { backend: "a" })
    expect(res.status).toBe(200)
    await res.text()
    expect(a.quiesceCount).toBe(1)
    expect(a.describe().state).toBe("cold")

    // Further sweeps see nothing warm. A release is not natural idle expiry.
    const woundDown = await Promise.race([
      daemon.finished.then(() => true),
      Bun.sleep(1_600).then(() => false),
    ])
    expect(woundDown).toBe(false)
    expect(await probeHealth(daemon.url)).not.toBeNull()
  }, 20_000)

  test("POST /release for an unknown backend is a 404 naming what exists", async () => {
    const a = new FakeBackend({ name: "a" })
    const { url } = await serveFakes(configFor(["a"]), { a })

    const res = await postJson(`${url}/release`, { backend: "nope" })
    expect(res.status).toBe(404)
    const body = (await res.json()) as { error: string; message: string }
    expect(body.error).toBe("unknown_backend")
    expect(body.message).toContain("a")
  })

  test("POST /release without a backend name is a 400", async () => {
    const a = new FakeBackend({ name: "a" })
    const { url } = await serveFakes(configFor(["a"]), { a })

    const res = await postJson(`${url}/release`, {})
    expect(res.status).toBe(400)
    await res.text()
    expect(a.quiesceCount).toBe(0)
  })

  test("onesystem release <backend> unloads that backend without stopping the daemon", async () => {
    const dir = await mkdtemp(join(tmpdir(), "onesystem-memory-"))
    dirs.push(dir)
    const a = new FakeBackend({ name: "a" })
    const b = new FakeBackend({ name: "b" })
    a.setState("warm", 0)
    b.setState("warm", 0)

    const daemon = await runDaemon(configFor(["a", "b"]), {
      lockFile: join(dir, "daemon.lock"),
      handleSignals: false,
      createBackend: (name) => (name === "a" ? a : b),
    })
    cleanups.push(() => daemon.close())

    await writeFile(
      join(dir, "onesystem.jsonc"),
      JSON.stringify({
        port: daemon.port,
        idleShutdownSecs: 300,
        idleSweepSecs: 5,
        backends: { a: stdio(), b: stdio() },
      }),
    )
    const env = { ONESYSTEM_CONFIG_DIR: dir, ONESYSTEM_STATE_DIR: dir }

    expect(await cli(["release", "a"], env)).toBe(0)
    expect(a.quiesceCount).toBe(1)
    expect(b.quiesceCount).toBe(0)
    expect(await probeHealth(daemon.url)).not.toBeNull()
  }, 30_000)
})

describe("concurrent start", () => {
  test("concurrent start calls all exit 0 and leave no LockBusy error in the log", async () => {
    const dir = await mkdtemp(join(tmpdir(), "onesystem-memory-"))
    dirs.push(dir)
    const port = await freePort()
    const url = `http://127.0.0.1:${port}`

    await writeFile(
      join(dir, "onesystem.jsonc"),
      JSON.stringify({
        port,
        idleShutdownSecs: 300,
        idleSweepSecs: 5,
        backends: { a: stdio() },
      }),
    )
    const env = { ONESYSTEM_CONFIG_DIR: dir, ONESYSTEM_STATE_DIR: dir }

    // The CLI spawns a detached daemon. Make sure it is stopped even if an assertion fails.
    cleanups.push(async () => {
      const health = await probeHealth(url, 300)
      if (!health) return
      try {
        process.kill(health.pid, "SIGTERM")
      } catch {
        /* already gone */
      }
      const deadline = Date.now() + 5_000
      while (Date.now() < deadline && (await probeHealth(url, 300))) await Bun.sleep(50)
      try {
        process.kill(health.pid, "SIGKILL")
      } catch {
        /* already gone */
      }
    })

    const codes = await Promise.all([0, 1, 2, 3].map(() => cli(["start"], env)))
    expect(codes).toEqual([0, 0, 0, 0])

    const health = await probeHealth(url)
    expect(health?.backends.map((backend) => backend.name)).toEqual(["a"])

    const log = await readFile(join(dir, "daemon.log"), "utf8").catch(() => "")
    expect(log).not.toContain("LockBusy")
    expect(log).not.toContain("another daemon is already running")
  }, 40_000)
})
