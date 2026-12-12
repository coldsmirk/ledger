import { describe, expect, it } from "vitest";

import { landingIndex } from "./reorder-landing";

describe("landingIndex", () => {
  it.each([
    [0, 1, "after", 1],
    [0, 2, "before", 1],
    [2, 0, "before", 0],
    [2, 0, "after", 1],
    [1, 1, "after", 1]
  ] as const)("lands an item from %i dropped beside %i on its %s side at %i", (from, target, side, expected) => {
    expect(landingIndex(from, target, side)).toBe(expected);
  });
});
