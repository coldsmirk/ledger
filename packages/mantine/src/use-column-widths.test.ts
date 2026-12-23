import type { ColumnDef } from "./types";
import type { AutosizeWidths } from "./use-autosize-widths";
import type { ColumnWidthSpec } from "./use-column-widths";

import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { resolveColumnWidths, useColumnWidths } from "./use-column-widths";
import { useDataTable } from "./use-data-table";

interface Sizing extends Partial<Omit<ColumnWidthSpec, "id" | "fit">> {
  /**
   * What the column's typical cells need, for one fitted to its content; `widest`, what all of them do
   * where one stands out.
   */
  fit?: number;
  widest?: number;
}

function spec(id: string, {
  fit,
  widest,
  ...said
}: Sizing = {}): ColumnWidthSpec {
  return {
    id,
    fit: fit === undefined ? undefined : { typical: fit, widest: widest ?? fit },
    headerFloor: undefined,
    contentFloor: undefined,
    size: undefined,
    minSize: undefined,
    maxSize: undefined,
    grow: undefined,
    shrink: false,
    ...said
  };
}

const NO_WIDTHS: AutosizeWidths = {
  fits: {},
  headerFloors: {},
  contentFloors: {},
  controlWidths: {}
};

/**
 * The widths alone, of a table with no width of the user's.
 */
function widthsIn(available: number, columns: ColumnWidthSpec[], columnSizing: Record<string, number> = {}): Record<string, number> {
  return resolveColumnWidths(columns, columnSizing, available).byId;
}

describe("the width a column wants", () => {
  it("is its content's, else its `size`, else its minimum, clamped by its bounds", () => {
    expect(widthsIn(0, [
      spec("fitted", { fit: 96, size: 140 }),
      spec("capped", {
        fit: 900,
        minSize: 120,
        maxSize: 320
      }),
      spec("raised", { fit: 40, minSize: 64 }),
      spec("unmeasured", { size: 140 }),
      spec("sized", { size: 50, minSize: 60 }),
      spec("unsized", { minSize: 200 }),
      spec("silent")
    ])).toEqual({
      fitted: 96,
      capped: 320,
      raised: 64,
      unmeasured: 140,
      sized: 60,
      unsized: 200,
      silent: 80
    });
  });

  it("is never under what was measured of its header or its content, and a `maxSize` is over both", () => {
    expect(widthsIn(0, [
      spec("sized", { headerFloor: 150, size: 120 }),
      spec("wide", { headerFloor: 90, size: 140 }),
      spec("fitted", { fit: 70, contentFloor: 110 }),
      spec("capped", {
        headerFloor: 300,
        contentFloor: 280,
        size: 120,
        maxSize: 200
      }),
      spec("declared", {
        headerFloor: 60,
        minSize: 100,
        size: 80
      }),
      spec("both", { contentFloor: 40, headerFloor: 70 }),
      spec("narrow", { size: 40, headerFloor: 30 })
    ])).toEqual({
      sized: 150,
      wide: 140,
      fitted: 110,
      capped: 200,
      declared: 100,
      both: 70,
      narrow: 40
    });
  });

  it("is as narrow as short content where a floor was measured of it, and the default where only a header was", () => {
    expect(widthsIn(0, [
      spec("short", { contentFloor: 40 }),
      spec("raised", { contentFloor: 40, minSize: 96 }),
      spec("headed", { headerFloor: 40 }),
      spec("unread", { contentFloor: NaN })
    ])).toEqual({
      short: 40,
      raised: 96,
      headed: 80,
      unread: 80
    });
  });
});

describe("a width the user gave", () => {
  it("is held to the declared bounds alone, under a header or a content held whole too", () => {
    expect(widthsIn(0, [
      spec("capped", {
        size: 100,
        minSize: 80,
        maxSize: 160
      }),
      spec("headed", {
        headerFloor: 150,
        contentFloor: 150,
        size: 120
      }),
      spec("fitted", { fit: 96 })
    ], {
      capped: 500,
      headed: 50,
      fitted: 180
    })).toEqual({
      capped: 160,
      headed: 50,
      fitted: 180
    });
  });

  it("neither grows nor shrinks, whatever its column says", () => {
    const columns = [
      spec("resized", {
        size: 300,
        grow: 4,
        shrink: true
      }),
      spec("name")
    ];

    expect(widthsIn(800, columns, { resized: 200 })).toEqual({ resized: 200, name: 600 });
    expect(widthsIn(150, columns, { resized: 200 })).toEqual({ resized: 200, name: 80 });
  });

  it("stands in a table whose columns all have a width, which the others go on filling", () => {
    const columns = [spec("a", { size: 100 }), spec("b", { size: 300 })];

    // Drawn at 200 and 600; dragged ten pixels wider, the first is ten pixels wider.
    expect(widthsIn(800, columns)).toEqual({ a: 200, b: 600 });
    expect(widthsIn(800, columns, { a: 210 })).toEqual({ a: 210, b: 590 });
    expect(resolveColumnWidths(columns, { a: 210, b: 300 }, 800)).toMatchObject({ byId: { a: 210, b: 300 }, filler: 290 });
  });
});

describe("room to spare", () => {
  it("goes to the columns with no width of their own, by their bases, where nobody says", () => {
    // 100 fixed and bases of 100 and 300: the 500 left are split 1:3.
    expect(widthsIn(1000, [spec("a", { size: 100 }), spec("b", { minSize: 100 }), spec("c", { minSize: 300 })])).toEqual({
      a: 100,
      b: 225,
      c: 675
    });
    // A header held raises the basis, and the share with it.
    expect(widthsIn(640, [spec("a", { headerFloor: 240 }), spec("b")])).toEqual({ a: 480, b: 160 });
  });

  it("goes to every column, in the ratios they were written in, where all have a width and nobody says", () => {
    expect(widthsIn(800, [spec("a", { size: 100 }), spec("b", { fit: 300 })])).toEqual({ a: 200, b: 600 });
  });

  it("goes by the shares the columns say, on top of the width each wants", () => {
    // 340 to spare: three parts to the name, one to the note.
    expect(widthsIn(700, [
      spec("name", { size: 120, grow: 3 }),
      spec("note", { fit: 160, grow: true }),
      spec("date", { size: 80 })
    ])).toEqual({
      name: 375,
      note: 245,
      date: 80
    });
  });

  it("counts a share of 1 as that of a column that declares nothing", () => {
    expect(widthsIn(560, [spec("silent"), spec("declared", { minSize: 160 }), spec("said", { size: 80, grow: 1 })])).toEqual({
      silent: 140,
      declared: 280,
      said: 140
    });
  });

  it("leaves a column that takes none, though every other fills the table", () => {
    const columns = [spec("name", { size: 100 }), spec("acts", { size: 50, grow: false }), spec("none", { size: 50, grow: 0 })];

    expect(widthsIn(400, columns)).toEqual({
      name: 300,
      acts: 50,
      none: 50
    });
  });

  it("is the filler's where no column takes any", () => {
    const columns = [spec("a", { size: 100, grow: false }), spec("b", { minSize: 90, grow: false })];

    expect(resolveColumnWidths(columns, {}, 400)).toEqual({
      byId: { a: 100, b: 90 },
      total: 190,
      filler: 210
    });
  });

  it("goes to the cells a growing column cuts before any is shared as air", () => {
    const columns = [
      spec("customer", {
        fit: 180,
        widest: 356,
        grow: true
      }),
      spec("branch", { fit: 120, grow: true }),
      spec("code", { fit: 60, widest: 90 })
    ];

    // 40 to spare: all of it to the one long name, which stays cut.
    expect(widthsIn(400, columns)).toEqual({
      customer: 220,
      branch: 120,
      code: 60
    });
    // Whole at 356, and what is left after it in equal parts; the code, which takes none, stays cut.
    expect(widthsIn(576, columns)).toEqual({
      customer: 376,
      branch: 140,
      code: 60
    });
    // So too where every column fills the table for want of one that says.
    expect(widthsIn(400, [spec("note", { fit: 100, widest: 260 }), spec("date", { fit: 100 })])).toEqual({ note: 280, date: 120 });
  });

  it("stops at each `maxSize`, and what every column is capped short of is the filler", () => {
    expect(widthsIn(1000, [
      spec("a", { minSize: 100, maxSize: 110 }),
      spec("b", { minSize: 100 }),
      spec("c", { minSize: 300 })
    ])).toEqual({
      a: 110,
      b: 223,
      c: 667
    });
    expect(resolveColumnWidths([spec("a", { size: 160, maxSize: 240 }), spec("b", { size: 40, maxSize: 40 })], {}, 1000)).toEqual({
      byId: { a: 240, b: 40 },
      total: 280,
      filler: 720
    });
    // A column with a width does not take what a capped one that grows leaves.
    expect(resolveColumnWidths([spec("a", { size: 100 }), spec("b", { maxSize: 150 })], {}, 600)).toMatchObject({
      byId: { a: 100, b: 150 },
      filler: 350
    });
  });

  it("is given out to the pixel, the remainder to the first columns", () => {
    expect(resolveColumnWidths([spec("a"), spec("b"), spec("c")], {}, 340)).toEqual({
      byId: {
        a: 114,
        b: 113,
        c: 113
      },
      total: 340,
      filler: 0
    });
  });

  it("is shared alike where every basis is zero", () => {
    expect(widthsIn(100, [spec("a", { minSize: 0 }), spec("b", { minSize: 0 })])).toEqual({ a: 50, b: 50 });
  });
});

describe("too little room", () => {
  it("scrolls the table, each column at the width it wants", () => {
    expect(resolveColumnWidths([spec("a", { size: 200 }), spec("b", { minSize: 120 })], {}, 250)).toEqual({
      byId: { a: 200, b: 120 },
      total: 320,
      filler: 0
    });
  });

  it("is made up by the columns that shrink, the widest cut first", () => {
    const columns = [
      spec("customer", {
        fit: 300,
        minSize: 96,
        shrink: true
      }),
      spec("branch", {
        fit: 120,
        minSize: 96,
        shrink: true
      }),
      spec("address", {
        size: 420,
        minSize: 96,
        shrink: true
      }),
      spec("code", { fit: 60 })
    ];

    // 312 over the minimums: the short one is whole at 120, and the two long ones stand cut alike.
    expect(widthsIn(660, columns)).toEqual({
      customer: 240,
      branch: 120,
      address: 240,
      code: 60
    });
    expect(widthsIn(900, columns)).toEqual({
      customer: 300,
      branch: 120,
      address: 420,
      code: 60
    });
  });

  it("scrolls once each stands at its minimum: what it declares, else 80, never past the width it wants", () => {
    const columns = [
      spec("declared", {
        size: 200,
        minSize: 120,
        shrink: true
      }),
      spec("silent", { size: 200, shrink: true }),
      spec("narrow", { size: 60, shrink: true }),
      spec("measured", {
        fit: 300,
        contentFloor: 160,
        shrink: true
      }),
      spec("headed", {
        size: 200,
        headerFloor: 110,
        shrink: true
      })
    ];
    const widths = resolveColumnWidths(columns, {}, 300);

    expect(widths.byId).toEqual({
      declared: 120,
      silent: 80,
      narrow: 60,
      measured: 160,
      headed: 110
    });
    expect(widths.total).toBe(530);
  });

  it("gives what is typical of each before what stands out in any", () => {
    const columns = [
      spec("customer", {
        fit: 300,
        minSize: 80,
        shrink: true,
        grow: true
      }),
      spec("note", {
        fit: 100,
        widest: 600,
        minSize: 80,
        shrink: true,
        grow: true
      })
    ];

    // Shared by what the widest cells need, both would stand at 220 and every customer be cut.
    expect(widthsIn(440, columns)).toEqual({ customer: 300, note: 140 });
  });
});

describe("useColumnWidths", () => {
  it("does not reuse geometry when delimiter-bearing column ids change", () => {
    interface RowData {
      value: string;
    }

    const firstColumns: Array<ColumnDef<RowData>> = [
      {
        id: "a",
        accessorKey: "value",
        size: 20
      },
      {
        id: "b:20,c",
        accessorKey: "value",
        size: 30
      }
    ];
    const secondColumns: Array<ColumnDef<RowData>> = [
      {
        id: "a:20,b",
        accessorKey: "value",
        size: 20
      },
      {
        id: "c",
        accessorKey: "value",
        size: 30
      }
    ];
    const { result, rerender } = renderHook(
      ({ columns }: { columns: Array<ColumnDef<RowData>> }) => {
        const table = useDataTable({ columns, data: [] });
        const displayColumns = [
          ...table.getStartVisibleLeafColumns(),
          ...table.getCenterVisibleLeafColumns(),
          ...table.getEndVisibleLeafColumns()
        ];

        return useColumnWidths(table, {
          columns: displayColumns,
          viewport: null,
          tableMinWidth: undefined,
          injectedWidth: 40,
          autosizeWidths: NO_WIDTHS,
          columnGrow: undefined
        });
      },
      { initialProps: { columns: firstColumns } }
    );

    expect(result.current.byId).toEqual({ a: 20, "b:20,c": 30 });

    rerender({ columns: secondColumns });

    expect(result.current.byId).toEqual({ "a:20,b": 20, c: 30 });
  });

  it("sizes the injected columns by the width the table's size gives, an override's own bounds winning", () => {
    interface Sized {
      value: number;
    }

    interface Props {
      injectedWidth: number;
      selectionColumn?: Partial<ColumnDef<Sized>>;
    }

    const sizedColumns: Array<ColumnDef<Sized>> = [
      {
        id: "a",
        accessorKey: "value",
        size: 100
      }
    ];
    const initial: Props = { injectedWidth: 40 };
    const { result, rerender } = renderHook(
      ({ injectedWidth, selectionColumn }: Props) => {
        const table = useDataTable({
          columns: sizedColumns,
          data: [],
          enableRowSelection: true,
          selectionColumn
        });
        const displayColumns = [
          ...table.getStartVisibleLeafColumns(),
          ...table.getCenterVisibleLeafColumns(),
          ...table.getEndVisibleLeafColumns()
        ];

        return useColumnWidths(table, {
          columns: displayColumns,
          viewport: null,
          tableMinWidth: undefined,
          injectedWidth,
          autosizeWidths: NO_WIDTHS,
          columnGrow: undefined
        });
      },
      { initialProps: initial }
    );

    expect(result.current.byId["ledger:select"]).toBe(40);

    rerender({ injectedWidth: 48 });
    expect(result.current.byId["ledger:select"]).toBe(48);

    rerender({ injectedWidth: 48, selectionColumn: { size: 56, maxSize: 56 } });
    expect(result.current.byId["ledger:select"]).toBe(56);
  });
});
