// @vitest-environment node

/**
 * The documents point into one another by their headings, and the source points into them the same way: a
 * heading reworded leaves such a pointer to the top of its page, and nothing else says so.
 */
import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../../..", import.meta.url));

const read = (file: string) => readFileSync(path.join(root, file), "utf-8");

/**
 * The anchors GitHub gives the headings of a document: their words in lower case, hyphens for the spaces
 * between them.
 */
function anchorsOf(document: string): Set<string> {
  const headings = document.matchAll(/^#+ (?<words>.+)$/gmu);

  return new Set(headings.map(({ groups }) => groups!.words!.toLowerCase().replaceAll(/[^\w\- ]/gu, "").replaceAll(" ", "-")));
}

it("points only to headings that stand", () => {
  const anchors = new Map(globSync("docs/*.md", { cwd: root }).map(file => [path.basename(file), anchorsOf(read(file))]));
  const pointing = globSync(["docs/*.md", "AGENTS.md", "packages/mantine/README.md", "packages/*/src/**/*.{ts,tsx,css}"], { cwd: root });
  const astray = pointing.flatMap(file => read(file)
    .matchAll(/(?<name>[\w-]+\.md)#(?<anchor>[\w-]+)/gu)
    .filter(({ groups }) => anchors.get(groups!.name!)?.has(groups!.anchor!) === false)
    .map(([pointer]) => `${file}: ${pointer}`)
    .toArray());

  expect(anchors.size).toBeGreaterThan(5);
  expect(astray).toEqual([]);
});
