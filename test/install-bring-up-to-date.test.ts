/**
 * A linked git worktree keeps `.git` as a file. The installer must recognize
 * either form, or it treats the worktree as empty and clones over it.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { spawn } from "node:child_process"

const script = await readFile(new URL("../install.sh", import.meta.url), "utf8")
const dirs: string[] = []

afterEach(async () => {
  while (dirs.length) await rm(dirs.pop()!, { recursive: true, force: true })
})

/** The function exactly as shipped, so the test follows the script and not a copy. */
function definition(): string {
  const start = script.indexOf("bring_up_to_date() {")
  const end = script.indexOf("\n}\n", start)
  if (start < 0 || end < 0) throw new Error("install.sh has no bring_up_to_date function")
  return script.slice(start, end + 3)
}

/** Run only the function, with git and the installer's output helpers stubbed. */
function bringUpToDate(dir: string): Promise<string> {
  const code = [
    "set -euo pipefail",
    `REPO_URL="https://example.invalid/onesystem.git"`,
    `git() { printf 'git %s\\n' "$*"; }`,
    "step() { :; }",
    "ok() { :; }",
    "warn() { printf 'warn\\n'; }",
    "die() { printf 'die\\n'; exit 1; }",
    definition(),
    'bring_up_to_date "$1"',
  ].join("\n")

  return new Promise((resolve, reject) => {
    const child = spawn("bash", ["-c", code, "install-test", dir], { stdio: ["ignore", "pipe", "pipe"] })
    let out = ""
    child.stdout.on("data", (d) => (out += String(d)))
    child.stderr.on("data", (d) => (out += String(d)))
    child.on("error", reject)
    child.on("close", () => resolve(out))
  })
}

async function checkout(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "onesystem-install-"))
  dirs.push(dir)
  return dir
}

describe("bring_up_to_date", () => {
  test("a linked worktree, whose .git is a file, is updated in place", async () => {
    const dir = await checkout()
    await writeFile(join(dir, ".git"), "gitdir: /somewhere/else/.git/worktrees/demo\n")

    const out = await bringUpToDate(dir)

    expect(out).toContain(`git -C ${dir} pull --ff-only`)
    expect(out).not.toContain("git clone")
  })

  test("an ordinary checkout, whose .git is a directory, is updated in place", async () => {
    const dir = await checkout()
    await mkdir(join(dir, ".git"))

    const out = await bringUpToDate(dir)

    expect(out).toContain(`git -C ${dir} pull --ff-only`)
    expect(out).not.toContain("git clone")
  })

  test("a directory with no checkout is cloned", async () => {
    const dir = await checkout()

    const out = await bringUpToDate(dir)

    expect(out).toContain(`git clone --depth 1`)
    expect(out).toContain(dir)
    expect(out).not.toContain("pull --ff-only")
  })
})
