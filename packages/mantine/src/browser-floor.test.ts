// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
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

function collectTsconfigPaths(directory: string, relativePrefix = ""): string[] {
  const paths: string[] = [];
  const entries = readdirSync(directory, { withFileTypes: true }).toSorted(
    (left, right) => left.name.localeCompare(right.name)
  );

  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") {
      continue;
    }

    const relativePath = relativePrefix === "" ? entry.name : `${relativePrefix}/${entry.name}`;

    if (entry.isDirectory()) {
      paths.push(...collectTsconfigPaths(join(directory, entry.name), relativePath));
    } else if (/^tsconfig(?:\.[^.]+)?\.json$/.test(entry.name)) {
      paths.push(relativePath);
    }
  }

  return paths;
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

    const configsDeclaringLib = collectTsconfigPaths(REPO_ROOT).filter(
      relativePath => readTsconfig(relativePath).compilerOptions?.lib !== undefined
    );

    expect(configsDeclaringLib).toEqual(["tsconfig.browser.json", "tsconfig.node.json"]);
  });
});
