/**
 * Which pinned columns are held at their edge in the room there is, and where their cells stick
 * (docs/pinning.md#room-for-what-scrolls).
 */
import type { PinnedRoom } from "./pinning";

import { describe, expect, it } from "vitest";

import { heldColumns, heldPlace } from "./pinning";

const WIDTHS: Record<string, number> = {
  "ledger:select": 44,
  "ledger:expander": 54,
  name: 160,
  code: 100,
  state: 90,
  acts: 56,
  title: 300,
  place: 240
};

function heldIn(viewportWidth: number, pinned: Pick<PinnedRoom, "start" | "end">, scrollingWidth = 900) {
  return heldColumns({
    ...pinned,
    viewportWidth,
    scrollingWidth,
    widthOf: id => WIDTHS[id] ?? 0
  });
}

const OWN = ["ledger:select", "ledger:expander"];

describe("heldColumns", () => {
  it.each([
    {
      what: "all of them where there is room",
      width: 1200,
      pinned: { start: [...OWN, "name"], end: ["acts"] },
      held: { start: [...OWN, "name"], end: ["acts"] }
    },
    {
      what: "all of them before the table is measured",
      width: 0,
      pinned: { start: [...OWN, "name"], end: ["acts"] },
      held: { start: [...OWN, "name"], end: ["acts"] }
    },
    {
      what: "what names the row before ledger's own, which let go together",
      width: 366,
      pinned: { start: [...OWN, "name"], end: ["acts"] },
      held: { start: ["name"], end: ["acts"] }
    },
    {
      what: "a first column that leaves less than any other may, and nothing beside it",
      width: 366,
      pinned: { start: [...OWN, "place"], end: ["acts"] },
      held: { start: ["place"], end: [] }
    },
    {
      what: "ledger's own where nothing else is pinned beside them",
      width: 366,
      pinned: { start: OWN, end: ["acts"] },
      held: { start: OWN, end: ["acts"] }
    },
    {
      what: "each side from its edge inward, the start before the end",
      width: 420,
      pinned: { start: ["name", "code"], end: ["state", "acts"] },
      held: { start: ["name", "code"], end: [] }
    },
    {
      what: "what still fits past one that does not",
      width: 366,
      pinned: { start: [...OWN, "title"], end: ["acts"] },
      held: { start: OWN, end: ["acts"] }
    },
    {
      what: "nothing where the table is narrower than that",
      width: 150,
      pinned: { start: [...OWN, "name"], end: ["acts"] },
      held: { start: [], end: [] }
    }
  ])("holds $what", ({
    width,
    pinned,
    held
  }) => {
    expect(heldIn(width, pinned)).toEqual(held);
  });

  it("leaves what scrolls no more than it takes", () => {
    const pinned = { start: ["name"], end: ["acts"] };

    expect(heldIn(256, pinned, 40)).toEqual({ start: ["name"], end: ["acts"] });
    expect(heldIn(255, pinned, 40)).toEqual({ start: ["name"], end: [] });
  });
});

describe("heldPlace", () => {
  const held = { start: ["name", "code"], end: ["state", "acts"] };

  it("sticks a cell at its column's offset, the boundary of each block told", () => {
    expect(heldPlace(["name"], held)).toEqual({
      attributes: { "data-pinned": "start", "data-pinned-edge": undefined },
      style: { insetInlineStart: "var(--ledger-col-start-name)" }
    });
    expect(heldPlace(["state"], held)).toEqual({
      attributes: { "data-pinned": "end", "data-pinned-edge": "end" },
      style: { insetInlineEnd: "var(--ledger-col-after-state)" }
    });
  });

  it("sticks a header over several by the outermost of them, and one over any let go nowhere", () => {
    expect(heldPlace(["name", "code"], held)).toEqual({
      attributes: { "data-pinned": "start", "data-pinned-edge": "start" },
      style: { insetInlineStart: "var(--ledger-col-start-name)" }
    });
    expect(heldPlace(["code", "amount"], held)).toBeUndefined();
    expect(heldPlace(["amount"], held)).toBeUndefined();
  });
});
