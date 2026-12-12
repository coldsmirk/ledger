// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readBrowserFloorMinimums, readBrowserFloorTargets } from "../../../browser-floor";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

interface ParsedTsconfig {
  readonly compilerOptions?: {
    readonly lib?: readonly string[];
    readonly types?: readonly string[];
  };
}

function readTsconfig(relativePath: string): ParsedTsconfig {
  const fullPath = join(REPO_ROOT, relativePath);
  const result = ts.readConfigFile(fullPath, path => readFileSync(path, "utf-8"));

  if (result.error !== undefined) {
    throw new Error(`Failed to parse ${relativePath}: ${ts.flattenDiagnosticMessageText(result.error.messageText, "\n")}`);
  }

  return result.config as ParsedTsconfig;
}

/**
 * The repository's own tsconfig files: those git tracks, so that a build's output, an installed
 * package or another checkout beneath this one (a task's worktree) is never read as the project's.
 */
function repositoryTsconfigPaths(): string[] {
  return execFileSync("git", ["ls-files", "--", "tsconfig*.json", "**/tsconfig*.json"], {
    cwd: REPO_ROOT,
    encoding: "utf-8"
  })
    .split("\n")
    .filter(path => /(?:^|\/)tsconfig(?:\.[^./]+)?\.json$/.test(path))
    .toSorted((left, right) => left.localeCompare(right));
}

describe("browser floor", () => {
  it("resolves the supported browser minimums from .browserslistrc", () => {
    expect(readBrowserFloorMinimums()).toEqual([
      { family: "chrome", minimumVersion: "111" },
      { family: "edge", minimumVersion: "111" },
      { family: "firefox", minimumVersion: "128" },
      { family: "safari", minimumVersion: "16.4" },
      { family: "ios_saf", minimumVersion: "16.4" }
    ]);
  });

  it("formats Oxc/esbuild build targets from .browserslistrc", () => {
    expect(readBrowserFloorTargets()).toEqual([
      "chrome111",
      "edge111",
      "firefox128",
      "safari16.4",
      "ios16.4"
    ]);
  });

  it("declares browser and Node TypeScript libs once each with no restatement", () => {
    const browserConfig = readTsconfig("tsconfig.browser.json");
    const nodeConfig = readTsconfig("tsconfig.node.json");

    expect(browserConfig.compilerOptions?.lib).toEqual([
      "ES2022",
      "ES2023.Array",
      "ES2023.Intl",
      "DOM",
      "DOM.Iterable"
    ]);
    expect(browserConfig.compilerOptions?.types).toEqual([]);

    expect(nodeConfig.compilerOptions?.lib).toEqual([
      "ES2025",
      "ESNext.Array",
      "ESNext.Error",
      "DOM",
      "DOM.Iterable"
    ]);
    expect(nodeConfig.compilerOptions?.types).toEqual(["node"]);

    const configsDeclaringLib = repositoryTsconfigPaths().filter(
      relativePath => readTsconfig(relativePath).compilerOptions?.lib !== undefined
    );

    expect(configsDeclaringLib).toEqual(["tsconfig.browser.json", "tsconfig.node.json"]);
  });
});
