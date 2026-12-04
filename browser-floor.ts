/**
 * Single reader for the browser floor declared in `.browserslistrc`.
 */

import { fileURLToPath } from "node:url";

import browserslist from "browserslist";

export type BrowserFamily = "chrome" | "edge" | "firefox" | "safari" | "ios_saf";

export interface BrowserFloorEntry {
  readonly family: BrowserFamily;
  readonly minimumVersion: string;
}

const BROWSER_FLOOR_ORDER: readonly BrowserFamily[] = [
  "chrome",
  "edge",
  "firefox",
  "safari",
  "ios_saf"
];

const BUILD_TARGET_PREFIX: Readonly<Record<BrowserFamily, string>> = Object.freeze({
  chrome: "chrome",
  edge: "edge",
  firefox: "firefox",
  safari: "safari",
  ios_saf: "ios"
});

export const BROWSER_FLOOR_CONFIG_PATH: string = fileURLToPath(
  new URL(".browserslistrc", import.meta.url)
);

function isBrowserFamily(name: string): name is BrowserFamily {
  return Object.hasOwn(BUILD_TARGET_PREFIX, name);
}

function parseLowerBoundVersion(rawVersion: string): string {
  return rawVersion.split("-", 1)[0] ?? rawVersion;
}

function parseVersionParts(version: string): readonly number[] {
  return parseLowerBoundVersion(version).split(".").map(segment => {
    const parsed = Number(segment);

    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      throw new RangeError(`Unsupported version "${version}" in ${BROWSER_FLOOR_CONFIG_PATH}.`);
    }

    return parsed;
  });
}

function compareVersionParts(left: readonly number[], right: readonly number[]): number {
  const length = Math.max(left.length, right.length);

  for (let index = 0; index < length; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);

    if (difference !== 0) {
      return difference;
    }
  }

  return 0;
}

/**
 * Resolves the lowest supported version of each browser family declared in `.browserslistrc`.
 */
export function readBrowserFloorMinimums(): readonly BrowserFloorEntry[] {
  const resolved = browserslist(undefined, { config: BROWSER_FLOOR_CONFIG_PATH });
  const minimums = new Map<BrowserFamily, { readonly version: string; readonly parts: readonly number[] }>();

  for (const entry of resolved) {
    const [family, rawVersion] = entry.split(" ", 2);

    if (family === undefined || rawVersion === undefined || !isBrowserFamily(family)) {
      throw new Error(
        `Unexpected browserslist entry "${entry}" resolved from ${BROWSER_FLOOR_CONFIG_PATH}.`
      );
    }

    const version = parseLowerBoundVersion(rawVersion);
    const parts = parseVersionParts(version);
    const existing = minimums.get(family);

    if (existing === undefined || compareVersionParts(parts, existing.parts) < 0) {
      minimums.set(family, { version, parts });
    }
  }

  const entries: BrowserFloorEntry[] = [];

  for (const family of BROWSER_FLOOR_ORDER) {
    const minimum = minimums.get(family);

    if (minimum !== undefined) {
      entries.push({ family, minimumVersion: minimum.version });
    }
  }

  if (entries.length === 0) {
    throw new Error(`No browser targets resolved from ${BROWSER_FLOOR_CONFIG_PATH}.`);
  }

  return entries;
}

/**
 * Formats the browser floor as Oxc/esbuild target strings for tsdown and Vite builds.
 */
export function readBrowserFloorTargets(): string[] {
  return readBrowserFloorMinimums().map(
    entry => `${BUILD_TARGET_PREFIX[entry.family]}${entry.minimumVersion}`
  );
}
