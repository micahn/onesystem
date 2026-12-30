/**
 * The agent-facing first-call quickstart must exist in the repo docs or the wiki.
 */

import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..")

function markdownFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...markdownFiles(path))
    else if (name.endsWith(".md")) out.push(path)
  }
  return out
}

function quickstartSection(file: string): string | null {
  const text = readFileSync(file, "utf8")
  const heading = /^(#{1,6})\s+.*(?:quick\s*-?\s*start|first\s+call).*$/im.exec(text)
  if (!heading) return null
  const level = heading[1]!.length
  const start = heading.index
  const afterHeading = start + heading[0].length
  const next = new RegExp(`\\n#{1,${level}}\\s`).exec(text.slice(afterHeading))
  return text.slice(start, next ? afterHeading + next.index : text.length)
}

describe("predict quickstart guide", () => {
  test("a doc or wiki page carries a first-call quickstart with a parseable example", () => {
    const docs = [join(root, "README.md"), ...markdownFiles(join(root, "wiki"))]
    const sections = docs
      .map((file) => ({ file, section: quickstartSection(file) }))
      .filter((entry): entry is { file: string; section: string } => entry.section !== null)
    expect(sections.length).toBeGreaterThan(0)

    const useful = sections.find(
      ({ section }) =>
        /predict/i.test(section) &&
        /state/i.test(section) &&
        /questions/i.test(section) &&
        /criteria/i.test(section) &&
        /JSON\.parse|JSON string/i.test(section),
    )
    expect(useful).toBeDefined()
  })

  test("the quickstart says noul criteria is optional", () => {
    const docs = [join(root, "README.md"), ...markdownFiles(join(root, "wiki"))]
    const useful = docs
      .map((file) => ({ file, section: quickstartSection(file) }))
      .filter((entry): entry is { file: string; section: string } => entry.section !== null)
      .find(
        ({ section }) =>
          /predict/i.test(section) &&
          /state/i.test(section) &&
          /questions/i.test(section) &&
          /criteria/i.test(section) &&
          /JSON\.parse|JSON string/i.test(section),
      )
    expect(useful).toBeDefined()
    expect(useful!.section).toMatch(/noul/i)
    expect(useful!.section).toMatch(/optional|omit/i)
  })
})
