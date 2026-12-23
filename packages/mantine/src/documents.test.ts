// @vitest-environment node

/**
 * What the documents and the source say of one another. They point into the documents by their headings: a
 * heading reworded leaves such a pointer to the top of its page, and nothing else says so. And a list the
 * documents keep of what the source holds is whole only as long as something counts it.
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

it("lists every development warning the source gives, by its key", () => {
  const source = globSync("packages/mantine/src/*.{ts,tsx}", { cwd: root }).filter(file => !file.includes(".test."));
  const given = source.flatMap(file => read(file)
    .matchAll(/warnOnce\(\s*["`](?<key>[\w-]+)/gu)
    .map(({ groups }) => groups!.key!)
    .toArray());
  const [, guardRails] = read("docs/state.md").split("## Dev-mode guard rails");
  const listed = guardRails!.matchAll(/^\| (?<keys>`[^|]+`) \|/gmu)
    .flatMap(({ groups }) => groups!.keys!.split(", "))
    .map(key => key.replaceAll("`", ""));

  expect(given.length).toBeGreaterThan(5);
  expect([...listed].toSorted()).toEqual(given.toSorted());
});
