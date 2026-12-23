/**
 * Which pinned columns are held at their edge in the room there is, what they come to there, and where
 * their cells stick (docs/pinning.md#room-for-what-scrolls).
 */
import type { GivenWidths, PinnedRoom } from "./pinning";

import { describe, expect, it } from "vitest";

import {
  heldColumns,
  heldPlace,
  heldRuns,
  heldWidths,
  releasedColumns,
  widestHeld
} from "./pinning";

const WIDTHS: Record<string, number> = {
  "ledger:select": 44,
  "ledger:expander": 54,
  name: 160,
  code: 100,
  state: 90,
  acts: 56,
  title: 300,
  place: 240,
  mark: 40,
  day: 60,
  note: 360,
  ordinary: 150
};

const OWN = ["ledger:select", "ledger:expander"];

const ORDINARY = Array.from({ length: 6 }, () => "ordinary");

/**
 * A table `viewportWidth` wide whose columns beside `zones`' are six of an ordinary width.
 */
function room(viewportWidth: number, zones: Partial<PinnedRoom>): PinnedRoom {
  return {
    start: [],
    center: ORDINARY,
    end: [],
    scrollingMinWidth: 120,
    widths: WIDTHS,
    ...zones,
    viewportWidth
  };
}

/**
 * A table no column of which was given a width.
 */
const NONE_GIVEN: GivenWidths = { leastOf: () => undefined, meeting: () => WIDTHS };

describe("heldColumns", () => {
  it.each([
    {
      what: "all of them where there is room",
      width: 1200,
      zones: { start: [...OWN, "name"], end: ["acts"] },
      held: { start: [...OWN, "name"], end: ["acts"] }
    },
    {
      what: "all of them before the table is measured",
      width: 0,
      zones: { start: [...OWN, "name"], end: ["acts"] },
      held: { start: [...OWN, "name"], end: ["acts"] }
    },
    {
      what: "what names the row before ledger's own, which are released together",
      width: 366,
      zones: { start: [...OWN, "name"], end: ["acts"] },
      held: { start: ["name"], end: ["acts"] }
    },
    {
      what: "a wide first column alone, with room for a date beside it",
      width: 366,
      zones: { start: [...OWN, "place"], end: ["acts"] },
      held: { start: ["place"], end: [] }
    },
    {
      what: "ledger's own where nothing else is pinned beside them",
      width: 366,
      zones: { start: OWN, end: ["acts"] },
      held: { start: OWN, end: ["acts"] }
    },
    {
      what: "each side from its edge inward, the start before the end",
      width: 420,
      zones: { start: ["name", "code"], end: ["state", "acts"] },
      held: { start: ["name", "code"], end: [] }
    },
    {
      what: "what still fits past one that does not",
      width: 366,
      zones: { start: [...OWN, "title"], end: ["acts"] },
      held: { start: OWN, end: ["acts"] }
    },
    {
      what: "nothing where the table is narrower than that",
      width: 150,
      zones: { start: [...OWN, "name"], end: ["acts"] },
      held: { start: [], end: [] }
    },
    {
      what: "both edges where narrow columns scroll whole between them",
      width: 256,
      zones: {
        start: ["name"],
        center: ["mark"],
        end: ["acts"]
      },
      held: { start: ["name"], end: ["acts"] }
    },
    {
      what: "one edge where they would not",
      width: 255,
      zones: {
        start: ["name"],
        center: ["mark"],
        end: ["acts"]
      },
      held: { start: ["name"], end: [] }
    },
    {
      what: "a column that leaves less than is asked, and as much as the widest of many narrow ones",
      width: 300,
      zones: { start: ["place"], center: Array.from({ length: 40 }, () => "day") },
      held: { start: ["place"], end: [] }
    },
    {
      what: "none that leaves a pinned one released beside it too little to be read through",
      width: 250,
      zones: { start: ["name", "place"], center: ["mark"] },
      held: { start: [], end: [] }
    },
    {
      what: "no more than one of two where every column is pinned",
      width: 366,
      zones: { start: ["note", "name"], center: [] },
      held: { start: ["name"], end: [] }
    }
  ])("holds $what", ({
    width,
    zones,
    held
  }) => {
    expect(heldColumns(room(width, zones), NONE_GIVEN)).toEqual({ held, met: {} });
  });

  it.each([
    { scrollingMinWidth: 0, held: ["place", "code"] },
    { scrollingMinWidth: 60, held: ["place"] },
    { scrollingMinWidth: 200, held: ["code"] },
    { scrollingMinWidth: Infinity, held: ["code"] }
  ])("leaves the $scrollingMinWidth px the host asks, and no more than the widest column takes", ({ scrollingMinWidth, held }) => {
    expect(heldColumns(room(341, { start: ["place", "code"], scrollingMinWidth }), NONE_GIVEN).held.start).toEqual(held);
  });
});

/**
 * What is held of `zones`, and how far the widths `given` to some of them are met, each column having by
 * itself what `WIDTHS` says.
 */
function givenIn(viewportWidth: number, zones: Partial<PinnedRoom>, given: Record<string, number>) {
  const widths = { ...WIDTHS, ...given };

  return heldColumns(room(viewportWidth, { ...zones, widths }), {
    leastOf: id => given[id] === undefined ? undefined : WIDTHS[id],
    meeting: met => {
      return { ...widths, ...met };
    }
  });
}

describe("heldColumns of widths somebody gave", () => {
  it.each<{
    what: string;
    width: number;
    zones: Partial<PinnedRoom>;
    given: Record<string, number>;
    held: { start: string[]; end: string[] };
    met: Record<string, number>;
  }>([
    {
      what: "whole where there is room",
      width: 700,
      zones: { start: ["name"], end: ["acts"] },
      given: { name: 372 },
      held: { start: ["name"], end: ["acts"] },
      met: {}
    },
    {
      what: "as far as what scrolls keeps its room",
      width: 390,
      zones: { start: ["name"], end: ["acts"] },
      given: { name: 372 },
      held: { start: ["name"], end: ["acts"] },
      met: { name: 390 - 120 - 56 }
    },
    {
      what: "after every column that can be held beside it is, ledger's own among them",
      width: 600,
      zones: { start: ["ledger:select", "name"], end: ["acts"] },
      given: { name: 420 },
      held: { start: ["ledger:select", "name"], end: ["acts"] },
      met: { name: 600 - 120 - 56 - 44 }
    },
    {
      what: "from the edge inward, the first before the second",
      width: 500,
      zones: { start: ["name", "code"] },
      given: { name: 260, code: 220 },
      held: { start: ["name", "code"], end: [] },
      met: { code: 500 - 120 - 260 }
    },
    {
      what: "not at all where the column has no room by itself, which then scrolls as wide as it was given",
      width: 270,
      zones: { start: ["name"] },
      given: { name: 372 },
      held: { start: [], end: [] },
      met: {}
    },
    {
      what: "as it is where it is less than the column has by itself",
      width: 270,
      zones: { start: ["name"] },
      given: { name: 150 },
      held: { start: ["name"], end: [] },
      met: {}
    }
  ])("meets one $what", ({
    width,
    zones,
    given,
    held,
    met
  }) => {
    expect(givenIn(width, zones, given)).toEqual({ held, met });
  });
});

describe("heldWidths", () => {
  it("measures what is held and what scrolls past it before it stands at its edge", () => {
    const narrow = room(366, { start: [...OWN, "name"], end: ["state", "acts"] });

    expect(heldWidths(narrow, { start: ["name"], end: ["state"] })).toEqual({
      start: 160,
      end: 90,
      releasedStart: 98,
      reach: { start: 98, end: 56 }
    });
  });
});

describe("widestHeld", () => {
  const zones = { start: ["name", "code"], end: ["acts"] };

  it.each([
    {
      what: "stand still",
      code: () => 100,
      widest: 600 - 100 - 56 - 120
    },
    {
      what: "give way until they can no more",
      code: (name: number) => Math.max(40, 260 - name),
      widest: 600 - 40 - 56 - 120
    },
    {
      what: "give way whole",
      code: (name: number) => Math.max(0, 260 - name),
      widest: 600 - 56 - 120
    }
  ])("leaves what scrolls its room, to the pixel, where the held columns beside it $what", ({ code, widest }) => {
    const widthsAt = (name: number): Record<string, number> => {
      return {
        ...WIDTHS,
        name,
        code: code(name)
      };
    };

    const heldAt = (name: number) => heldColumns(room(600, { ...zones, widths: widthsAt(name) }), { leastOf: () => undefined, meeting: () => widthsAt(name) }).held;

    expect(widestHeld("name", room(600, zones), zones, widthsAt)).toBe(widest);
    expect(heldAt(widest)).toEqual(zones);
    expect(heldAt(widest + 1)).not.toEqual(zones);
  });

  it("holds no column to the room of a table that has not been measured", () => {
    expect(widestHeld("name", room(0, zones), zones, () => WIDTHS)).toBe(Infinity);
  });
});

describe("releasedColumns", () => {
  it("names what a host pinned and the table does not hold, never ledger's own", () => {
    const zones = room(366, { start: [...OWN, "name", "code"], end: ["state", "acts"] });

    expect(releasedColumns(zones, { start: ["name"], end: ["acts"] })).toEqual(["code", "state"]);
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

  it("sticks a header over several by the outermost of them, and one over any released nowhere", () => {
    expect(heldPlace(["name", "code"], held)).toEqual({
      attributes: { "data-pinned": "start", "data-pinned-edge": "start" },
      style: { insetInlineStart: "var(--ledger-col-start-name)" }
    });
    expect(heldPlace(["code", "amount"], held)).toBeUndefined();
    expect(heldPlace(["amount"], held)).toBeUndefined();
  });
});

describe("heldRuns", () => {
  it.each([
    {
      what: "one run of columns held alike",
      leaves: ["name", "code"],
      runs: [["name", "code"]]
    },
    {
      what: "one of columns that scroll",
      leaves: ["amount", "day"],
      runs: [["amount", "day"]]
    },
    {
      what: "a run on each side of what is held",
      leaves: ["mark", "name", "code", "day", "note"],
      runs: [["mark"], ["name", "code"], ["day", "note"]]
    }
  ])("makes $what", ({ leaves, runs }) => {
    expect(heldRuns(leaves, { start: ["name", "code"], end: [] })).toEqual(runs);
  });
});
