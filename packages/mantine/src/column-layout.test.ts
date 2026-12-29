import type { ColumnLayout, ColumnLayoutInput } from "./column-layout";
import type { ColumnWidthSpec } from "./column-widths";

import { describe, expect, it } from "vitest";

import { layOutColumns } from "./column-layout";

/**
 * A column that wants `size` and grows by an equal part of what is left.
 */
function growing(id: string, size: number, said: Partial<ColumnWidthSpec> = {}): ColumnWidthSpec {
  return {
    id,
    fit: undefined,
    headerFloor: undefined,
    contentFloor: undefined,
    size,
    minSize: undefined,
    maxSize: undefined,
    grow: true,
    shrink: false,
    ...said
  };
}

const VIEW = {};

/**
 * Four columns that want 100 each, in a room of 800: each is drawn at 200.
 */
const FOUR: ColumnLayoutInput = {
  columns: ["a", "b", "c", "d"].map(id => growing(id, 100)),
  pinnedEndCount: 0,
  columnSizing: {},
  available: 800,
  view: VIEW
};

/**
 * The layout after each of `changes` in turn, from `FOUR` as it is first drawn.
 */
function through(...changes: Array<Partial<ColumnLayoutInput>>): ColumnLayout {
  const drawn = layOutColumns(undefined, FOUR);
  let input = FOUR;

  return changes.reduce<ColumnLayout>((layout, change) => {
    input = { ...input, ...change };

    return layOutColumns(layout, input);
  }, drawn);
}

function widthsOf(layout: ColumnLayout): number[] {
  return layout.columns.map(({ id }) => layout.widths.byId[id]!);
}

describe("a column given a width", () => {
  it("moves the columns after it alone, so that its edge is where that puts it", () => {
    const wider = through({ columnSizing: { b: 210 } }, { columnSizing: { b: 260 } });

    expect(widthsOf(wider)).toEqual([200, 260, 170, 170]);
    expect(widthsOf(through({ columnSizing: { b: 140 } }))).toEqual([200, 140, 230, 230]);
  });

  it("scrolls the table, or ends it short, where no column after it can give or take", () => {
    expect(through({ columnSizing: { d: 280 } }).widths).toEqual({
      byId: {
        a: 200,
        b: 200,
        c: 200,
        d: 280
      },
      total: 880,
      filler: 0
    });
    expect(through({ columnSizing: { d: 150 } }).widths).toMatchObject({ total: 750, filler: 50 });
  });

  it("asks no column that stood at its width to grow in place of those that stay", () => {
    const columns = [
      growing("name", 100, { size: undefined, grow: undefined }),
      growing("code", 100, { grow: undefined }),
      growing("date", 100, { grow: undefined })
    ];
    const drawn = layOutColumns(undefined, { ...FOUR, columns });

    expect(widthsOf(drawn)).toEqual([600, 100, 100]);
    // The one column that grows stands before the edge: what the code gives up is nobody's.
    expect(layOutColumns(drawn, {
      ...FOUR,
      columns,
      columnSizing: { code: 60 }
    }).widths).toMatchObject({
      byId: {
        name: 600,
        code: 60,
        date: 100
      },
      filler: 40
    });
  });

  it("moves the columns before it alone where it is pinned to the end, its edge being held by the viewport's", () => {
    expect(widthsOf(through({ pinnedEndCount: 1 }, { columnSizing: { d: 260 } }))).toEqual([180, 180, 180, 260]);
    expect(widthsOf(through({ pinnedEndCount: 2 }, { columnSizing: { c: 260 } }))).toEqual([170, 170, 260, 200]);
  });
});

describe("the columns that stay as another is given a width", () => {
  const resized = { columnSizing: { b: 260 } };

  it("stay while their reader goes on, whatever the rows that join need of the others", () => {
    const more = FOUR.columns.map(column => column.id === "c" ? growing("c", 120) : column);

    expect(widthsOf(through(resized, { columns: more }))).toEqual([200, 260, 180, 160]);
  });

  it("are as wide as they have come to need, all the same", () => {
    const more = FOUR.columns.map(column => column.id === "a" ? growing("a", 240) : column);

    expect(widthsOf(through(resized, { columns: more }))).toEqual([240, 260, 150, 150]);
  });

  it.each([
    {
      change: { available: 1000 },
      widths: [247, 260, 247, 246],
      what: "another room"
    },
    {
      change: { view: {} },
      widths: [180, 260, 180, 180],
      what: "another view"
    },
    {
      change: { columns: FOUR.columns.slice(0, 3) },
      widths: [270, 260, 270],
      what: "another set of columns"
    }
  ])("take their part again in $what", ({ change, widths }) => {
    expect(widthsOf(through(resized, change))).toEqual(widths);
  });

  it("stay without the breathing room the table had to give up, too", () => {
    const fitted = { typical: { tight: 93, roomy: 100 }, widest: { tight: 93, roomy: 100 } };
    const squeezed = { columns: ["a", "b", "c"].map(id => growing(id, 0, { fit: fitted })), available: 294 };

    expect(widthsOf(through(squeezed))).toEqual([98, 98, 98]);
    expect(widthsOf(through(squeezed, { columnSizing: { c: 110 } }))).toEqual([98, 98, 110]);
    expect(widthsOf(through(squeezed, { columnSizing: { b: 90 } }))).toEqual([98, 90, 106]);
  });

  it("are those before the last one given a width, at the widths they stand at", () => {
    // The first was before the second; the third, before the edge now moved, stays at what the first width left it.
    expect(widthsOf(through(resized, { columnSizing: { b: 260, c: 200 } }))).toEqual([200, 260, 200, 140]);
  });

  it("are as they were once the width is given back, in the panel or by the host", () => {
    expect(widthsOf(through(resized, { columnSizing: {} }))).toEqual([200, 200, 200, 200]);

    // The second of two widths given back: what the first one moved stands as it left it.
    const second = { columnSizing: { b: 260, d: 100 } };

    expect(widthsOf(through(resized, second))).toEqual([200, 260, 170, 100]);
    expect(widthsOf(through(resized, second, resized))).toEqual([200, 260, 170, 170]);

    // So too where the second one was pinned to the end, and every other column gave it room.
    const pinned = { pinnedEndCount: 1 };

    expect(widthsOf(through(pinned, resized, second))).toEqual([220, 260, 220, 100]);
    expect(widthsOf(through(pinned, resized, second, resized))).toEqual([200, 260, 170, 170]);
  });

  it("take their part again as several widths change at once, a layout restored or reset", () => {
    expect(widthsOf(through(resized, {
      columnSizing: {
        b: 260,
        c: 120,
        d: 120
      }
    }))).toEqual([300, 260, 120, 120]);
    expect(widthsOf(through(resized, { columnSizing: { b: 260, c: 120 } }, { columnSizing: {} }))).toEqual([200, 200, 200, 200]);
  });
});

it("hands back the layout itself where nothing changed, though the columns were read twice", () => {
  const drawn = layOutColumns(undefined, FOUR);

  expect(layOutColumns(drawn, { ...FOUR, columns: structuredClone(FOUR.columns) })).toBe(drawn);
});
