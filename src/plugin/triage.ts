/**
 * The triage tool: rank a diff for credential risk through the script's v2 contract.
 *
 * The ranking itself is a separate program, because it is a measured prompt, a prefilter, a
 * chunker, and a cache, and the vault is where it lives. This file is only the caller: find
 * the script, ask for `--json`, and refuse anything that is not version 2. The script ranks;
 * it does not block, and a deterministic scanner is still the thing that decides.
 *
 * The old stable path (`~/Vault/onesystem/scripts/triage-secrets.py`) is a shim to the new
 * home (`~/Jarvis_Home/scripts/triage-secrets.py`) for one release. Both resolve here, the
 * new home first, so the tool keeps working across the move.
 */

import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import type { JsonTool } from "./tools.ts"

export const TRIAGE_TOOL = "triage_secrets"

/** A cold engine loads weights inside the call, so this is generous on purpose. */
const TIMEOUT_MS = 10 * 60_000

export interface TriageInput {
  staged?: boolean
  paths?: string[]
}

export function resolveTriageScript(
  env: Record<string, string | undefined> = process.env,
  home = homedir(),
): string | null {
  const explicit = env.ONESYSTEM_TRIAGE?.trim()
  if (explicit) return existsSync(explicit) ? explicit : null
  // The new home wins. The old path is a shim to it for one release, so a caller that has
  // not moved yet still finds a working v2 script there.
  const candidates = [
    join(home, "Jarvis_Home", "scripts", "triage-secrets.py"),
    join(home, "Vault", "onesystem", "scripts", "triage-secrets.py"),
  ]
  return candidates.find((path) => existsSync(path)) ?? null
}

function python(): string {
  return process.env.ONESYSTEM_PYTHON?.trim() || "python3"
}

/** Run the script and return stdout. A non-zero exit carries the script's own reason. */
export function runTriage(script: string, input: TriageInput = {}, signal?: AbortSignal): Promise<string> {
  const args = [script, "--json"]
  if (input.staged) args.push("--staged")
  for (const path of input.paths ?? []) if (typeof path === "string" && path) args.push(path)

  return new Promise((resolve, reject) => {
    const child = spawn(python(), args, { stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    let settled = false

    const finish = (err: Error | null, out?: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener("abort", abort)
      if (err) reject(err)
      else resolve(out ?? "")
    }
    const abort = () => {
      child.kill("SIGKILL")
      finish(new Error("the triage call was aborted"))
    }
    const timer = setTimeout(() => {
      child.kill("SIGKILL")
      finish(new Error(`triage-secrets did not finish in ${TIMEOUT_MS / 60_000} minutes`))
    }, TIMEOUT_MS)
    timer.unref?.()

    if (signal?.aborted) return abort()
    signal?.addEventListener("abort", abort, { once: true })

    // The document is a ranking, not a bundle; a few MB is already far past useful.
    child.stdout?.on("data", (d) => {
      if (stdout.length < 4_000_000) stdout += String(d)
    })
    child.stderr?.on("data", (d) => (stderr = (stderr + String(d)).slice(-4000)))
    child.on("error", (err) => finish(new Error(`could not run ${python()}: ${err.message}`)))
    child.on("close", (code) => {
      if (code === 0) finish(null, stdout)
      else finish(new Error(`triage-secrets failed (exit ${code ?? "signal"}): ${stderr.trim() || "no reason on stderr"}`))
    })
  })
}

const KEYS = ["tool", "version", "mode", "engines", "elapsed_ms", "cache", "files", "skipped"] as const

/**
 * The v2 document, or a refusal. A v1 script printed a table, and silently accepting it as a
 * ranking is the failure mode the script itself warns about.
 */
export function parseTriageDocument(text: string): Record<string, unknown> {
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("triage-secrets did not emit the v2 --json document; the script may predate v2")
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("triage-secrets did not emit the v2 --json document (the answer is not an object)")
  }
  const d = doc as Record<string, unknown>
  if (d.tool !== "triage-secrets") throw new Error(`triage-secrets returned tool ${String(d.tool)}, not "triage-secrets"`)
  if (d.version !== 2) {
    throw new Error(`triage-secrets returned version ${String(d.version)}; this plugin needs version 2 of the --json interface`)
  }
  for (const key of KEYS) {
    if (!(key in d)) throw new Error(`triage-secrets returned version 2 but is missing "${key}"`)
  }
  return d
}

/** The tool, or null when no script is installed. A missing script removes the tool. */
export function triageTool(script = resolveTriageScript()): JsonTool | null {
  if (!script) return null
  return {
    name: TRIAGE_TOOL,
    description:
      "Rank a git diff for credential risk with the local triage-secrets script. " +
      "It ranks; it does not block. Returns the script's v2 JSON document.",
    inputSchema: {
      type: "object",
      properties: {
        paths: { type: "array", items: { type: "string" }, description: "Files or directories; default is the working-tree diff." },
        staged: { type: "boolean", description: "Rank only staged changes." },
      },
      additionalProperties: false,
    },
    async execute(input, context) {
      const text = await runTriage(script, (input ?? {}) as TriageInput, context?.signal)
      return { content: JSON.stringify(parseTriageDocument(text), null, 2) }
    },
  }
}
