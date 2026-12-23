import type { ColumnDef } from "./types";
import type { AutosizeWidths } from "./use-autosize-widths";
import type { ColumnWidthSpec } from "./use-column-widths";

import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { resolveColumnWidths, useColumnWidths } from "./use-column-widths";
import { useDataTable } from "./use-data-table";

interface Sizing {
  fit?: number;
  /**
   * What the column's typical cells need; `widest`, what all of them do where one stands out.
   */
  content?: number;
  widest?: number;
  headerWidth?: number;
  contentFloor?: number;
  size?: number;
  minSize?: number;
  maxSize?: number;
}

function spec(id: string, {
  content,
  widest,
  ...sizing
}: Sizing = {}): ColumnWidthSpec {
  return {
    id,
    fit: sizing.fit,
    contentWidths: content === undefined ? undefined : { typical: content, widest: widest ?? content },
    headerWidth: sizing.headerWidth,
    contentFloor: sizing.contentFloor,
    size: sizing.size,
    minSize: sizing.minSize,
    maxSize: sizing.maxSize
  };
}

const NO_WIDTHS: AutosizeWidths = {
  fits: {},
  contentWidths: {},
  headerWidths: {},
  contentFloors: {},
  controlWidths: {}
};

describe("resolveColumnWidths", () => {
  it("distributes surplus to grow columns proportionally to their bases", () => {
    // fixed 100; grow bases 100 + 300; available 1000 → surplus 500 split 1:3.
    const widths = resolveColumnWidths(
      [spec("a", { size: 100 }), spec("b", { minSize: 100 }), spec("c", { minSize: 300 })],
      {},
      1000
    );

    expect(widths.byId).toEqual({
      a: 100,
      b: 225,
      c: 675
    });
    expect(widths.total).toBe(1000);
  });

  it("gives the first grow column the integer remainder so the total is exact", () => {
    // surplus 100 over bases 80+80+80: floor shares 33/33, first absorbs 34.
    const widths = resolveColumnWidths([spec("a"), spec("b"), spec("c")], {}, 340);

    expect(widths.byId).toEqual({
      a: 114,
      b: 113,
      c: 113
    });
    expect(widths.total).toBe(340);
  });

  it("falls back to bases and overflows when the container is too small", () => {
    const widths = resolveColumnWidths(
      [spec("a", { size: 200 }), spec("b", { minSize: 120 })],
      {},
      250
    );

    expect(widths.byId).toEqual({
      a: 200,
      b: 120
    });
    expect(widths.total).toBe(320);
  });

  it("fills the container proportionally when every column is fixed", () => {
    // No grow columns: 100+300 into 800 keeps the 1:3 ratio instead of leaving a gap.
    const widths = resolveColumnWidths(
      [spec("a", { size: 100 }), spec("b", { size: 300 })],
      {},
      800
    );

    expect(widths.byId).toEqual({
      a: 200,
      b: 600
    });
    expect(widths.total).toBe(800);
  });

  it("respects maxSize while redistributing grow-column surplus", () => {
    const widths = resolveColumnWidths(
      [
        spec("a", { minSize: 100, maxSize: 110 }),
        spec("b", { minSize: 100 }),
        spec("c", { minSize: 300 })
      ],
      {},
      1000
    );

    expect(widths.byId).toEqual({
      a: 110,
      b: 223,
      c: 667
    });
    expect(widths.total).toBe(1000);
  });

  it("never expands fixed columns past maxSize just to fill the viewport", () => {
    const widths = resolveColumnWidths(
      [
        spec("select", {
          size: 40,
          minSize: 40,
          maxSize: 40
        }),
        spec("name", { size: 160, maxSize: 240 })
      ],
      {},
      1000
    );

    expect(widths.byId).toEqual({
      select: 40,
      name: 240
    });
    expect(widths.total).toBe(280);
    // What no column may take is the filler's, so the table still spans the viewport.
    expect(widths.filler).toBe(720);
  });

  it("leaves the filler what capped grow columns cannot take, and fixed columns never take it", () => {
    // Fixed columns do not flex while the table has grow columns, capped ones included.
    const widths = resolveColumnWidths(
      [spec("a", { size: 100 }), spec("b", { maxSize: 150 })],
      {},
      600
    );

    expect(widths.byId).toEqual({ a: 100, b: 150 });
    expect(widths.filler).toBe(350);
  });

  it("has no filler where the columns fill the viewport or overflow it", () => {
    const filling = resolveColumnWidths([spec("a", { size: 100 }), spec("b")], {}, 600);
    const overflowing = resolveColumnWidths(
      [spec("a", { size: 400, maxSize: 400 }), spec("b", { size: 400, maxSize: 400 })],
      {},
      600
    );

    expect(filling.total).toBe(600);
    expect(filling.filler).toBe(0);
    expect(overflowing.total).toBe(800);
    expect(overflowing.filler).toBe(0);
  });

  it("falls back to equal distribution when every grow basis is zero", () => {
    const widths = resolveColumnWidths(
      [spec("a", { minSize: 0 }), spec("b", { minSize: 0 })],
      {},
      100
    );

    expect(widths.byId).toEqual({ a: 50, b: 50 });
    expect(widths.total).toBe(100);
  });

  it("lets columnSizing entries override the definition and clamps to min/max", () => {
    const widths = resolveColumnWidths(
      [
        spec("a", {
          size: 100,
          minSize: 80,
          maxSize: 160
        }),
        spec("b", { size: 50, minSize: 60 })
      ],
      { a: 500 },
      0
    );

    expect(widths.byId).toEqual({
      a: 160,
      b: 60
    });
  });

  it("fixes an autosize column at its fitted width, between a user's resize and its size", () => {
    const widths = resolveColumnWidths(
      [
        spec("status", { fit: 96, size: 140 }),
        spec("note", {
          fit: 900,
          minSize: 120,
          maxSize: 320
        }),
        spec("code", { fit: 40, minSize: 64 }),
        spec("resized", { fit: 96, size: 140 }),
        spec("unmeasured", { size: 140 }),
        spec("name", { minSize: 200 })
      ],
      { resized: 180 },
      1000
    );

    // The fit clamps like any explicit width, a user's resize still wins over it, an autosize
    // column not yet measured keeps its size meanwhile, and the surplus goes to the grow column.
    expect(widths.byId).toEqual({
      status: 96,
      note: 320,
      code: 64,
      resized: 180,
      unmeasured: 140,
      name: 200
    });
    expect(widths.total).toBe(1000);
  });

  it("holds a column that asks at its measured header, under every width but a user's resize", () => {
    const widths = resolveColumnWidths(
      [
        spec("rate", { headerWidth: 150, size: 120 }),
        spec("wide", { headerWidth: 90, size: 140 }),
        spec("capped", {
          headerWidth: 300,
          size: 120,
          maxSize: 200
        }),
        spec("declared", {
          headerWidth: 60,
          minSize: 100,
          size: 80
        }),
        spec("resized", { headerWidth: 150, size: 120 }),
        spec("fitted", { fit: 70, headerWidth: 110 }),
        spec("name", { headerWidth: 260, minSize: 200 })
      ],
      { resized: 50 },
      0
    );

    // A size short of the header is raised to it and one past it is kept; `maxSize` still caps
    // the floor and a declared `minSize` above it still holds; a user's resize goes below it; and
    // a grow column's basis starts from the header.
    expect(widths.byId).toEqual({
      rate: 150,
      wide: 140,
      capped: 200,
      declared: 100,
      resized: 50,
      fitted: 110,
      name: 260
    });
  });

  it("weights a grow column's share of the surplus by the basis its header raised", () => {
    const widths = resolveColumnWidths(
      [spec("a", { headerWidth: 240, minSize: 80 }), spec("b", { minSize: 80 })],
      {},
      640
    );

    // Bases 240 and 80, surplus 320 split 3:1.
    expect(widths.byId).toEqual({ a: 480, b: 160 });
  });

  describe("columns that grow to their content first", () => {
    const words = [
      spec("customer", { content: 300, minSize: 96 }),
      spec("branch", { content: 120, minSize: 96 }),
      spec("address", { content: 420, minSize: 96 })
    ];

    it("hold it before anything else is shared, and share what is left by their bases", () => {
      // The contents come to 840; the 90 left are shared equally, the bases being equal.
      expect(resolveColumnWidths(words, {}, 930).byId).toEqual({
        customer: 330,
        branch: 150,
        address: 450
      });
    });

    it("grow alike while there is not room for all, each whole as its content is reached", () => {
      // 312 to share from 96 each: the short one is whole at 120, the two long ones stand cut at 240.
      expect(resolveColumnWidths(words, {}, 600).byId).toEqual({
        customer: 240,
        branch: 120,
        address: 240
      });
    });

    it("hold what is typical of each before what stands out in any", () => {
      const columns = [
        spec("customer", {
          content: 180,
          widest: 356,
          minSize: 80
        }),
        spec("branch", { content: 120, minSize: 80 }),
        spec("note", { content: 84, minSize: 80 })
      ];

      // There is room for the typical of all and 6 more: the one long name takes them, and is cut.
      expect(resolveColumnWidths(columns, {}, 390).byId).toEqual({
        customer: 186,
        branch: 120,
        note: 84
      });
      // Room for all of it: no cell of the table is cut while anything is left.
      expect(resolveColumnWidths(columns, {}, 560).byId).toEqual({
        customer: 356,
        branch: 120,
        note: 84
      });
    });

    it("hold the typical content of all before the outliers of any", () => {
      const columns = [
        spec("customer", { content: 300, minSize: 80 }),
        spec("note", {
          content: 100,
          widest: 600,
          minSize: 80
        })
      ];

      // Shared by what the widest cells need, both would stand at 220 and every customer be cut.
      expect(resolveColumnWidths(columns, {}, 440).byId).toEqual({ customer: 300, note: 140 });
    });

    it("stand at their bases, the table scrolling, where there is no room at all", () => {
      const widths = resolveColumnWidths(words, {}, 200);

      expect(widths.byId).toEqual({
        customer: 96,
        branch: 96,
        address: 96
      });
      expect(widths.total).toBe(288);
    });

    it("go before a grow column that does not ask, which shares in the rest alone", () => {
      const columns = [spec("customer", { content: 300, minSize: 100 }), spec("note", { minSize: 100 })];

      expect(resolveColumnWidths(columns, {}, 350).byId).toEqual({ customer: 250, note: 100 });
      expect(resolveColumnWidths(columns, {}, 500).byId).toEqual({ customer: 350, note: 150 });
    });

    it("grow no further than their `maxSize`, and start from their header where they hold it", () => {
      const columns = [
        spec("capped", {
          content: 400,
          minSize: 96,
          maxSize: 200
        }),
        spec("headed", {
          content: 260,
          headerWidth: 180,
          minSize: 96
        })
      ];

      expect(resolveColumnWidths(columns, {}, 0).byId).toEqual({ capped: 96, headed: 180 });
      // Each takes 50 of the 100 there are.
      expect(resolveColumnWidths(columns, {}, 376).byId).toEqual({ capped: 146, headed: 230 });
      // Both hold what they may; what is left is the one's that has no maximum.
      expect(resolveColumnWidths(columns, {}, 500).byId).toEqual({ capped: 200, headed: 300 });
    });

    it("stand at a width of their own where they have one", () => {
      expect(resolveColumnWidths(
        [
          spec("resized", { content: 300, minSize: 96 }),
          spec("sized", { content: 300, size: 140 }),
          spec("rest", { minSize: 96 })
        ],
        { resized: 110 },
        800
      ).byId).toEqual({
        resized: 110,
        sized: 140,
        rest: 550
      });
    });
  });

  it("holds a column that asks at its measured content, under every width but a user's resize", () => {
    const widths = resolveColumnWidths(
      [
        spec("name", { contentFloor: 120, minSize: 96 }),
        spec("short", { contentFloor: 40 }),
        spec("unmeasured"),
        spec("sized", { contentFloor: 120, size: 90 }),
        spec("capped", { contentFloor: 120, maxSize: 100 }),
        spec("headed", { contentFloor: 40, headerWidth: 70 }),
        spec("resized", { contentFloor: 120 })
      ],
      { resized: 50 },
      0
    );

    // The floor raises a declared `minSize` and stands for the default basis, so that short values
    // stand as narrow as they are; `maxSize` caps it, a header held raises past it, and a user's
    // resize goes below it.
    expect(widths.byId).toEqual({
      name: 120,
      short: 40,
      unmeasured: 80,
      sized: 120,
      capped: 100,
      headed: 70,
      resized: 50
    });
  });

  describe("a content floor that is no number", () => {
    it("leaves the column the default basis, as without one", () => {
      expect(resolveColumnWidths([spec("a", { contentFloor: NaN })], {}, 0).byId).toEqual({ a: 80 });
    });
  });

  describe("columns stretched alike", () => {
    const columns = [
      spec("name", { content: 200, minSize: 80 }),
      spec("code", { fit: 60 }),
      spec("count", { size: 90 })
    ];

    it("each take an equal part of what their contents leave", () => {
      // 200, 60 and 90 hold the contents; the 90 left are shared equally.
      expect(resolveColumnWidths(columns, {}, 440, "equal").byId).toEqual({
        name: 230,
        code: 90,
        count: 120
      });
    });

    it("leave a resized column, the injected ones and a column past its `maxSize` as they are", () => {
      const widths = resolveColumnWidths(
        [
          ...columns,
          spec("ledger:select", { size: 46, maxSize: 200 }),
          spec("acts", { size: 50, maxSize: 60 })
        ],
        { count: 100 },
        516,
        "equal"
      );

      // The content and the fixed widths come to 456; of the 60 left, the acts take the 10 their
      // cap allows and the two others that may grow share the rest.
      expect(widths.byId).toEqual({
        name: 225,
        code: 85,
        count: 100,
        "ledger:select": 46,
        acts: 60
      });
    });

    it("hand the integer remainder to the first columns, the total exact", () => {
      const widths = resolveColumnWidths(columns, {}, 352, "equal");

      expect(widths.byId).toEqual({
        name: 201,
        code: 61,
        count: 90
      });
      expect(widths.total).toBe(352);
    });

    it("share nothing where their contents fill the room", () => {
      expect(resolveColumnWidths(columns, {}, 300, "equal").byId).toEqual({
        name: 150,
        code: 60,
        count: 90
      });
    });

    it("leave the filler what every column is capped short of", () => {
      const widths = resolveColumnWidths([spec("a", { size: 80, maxSize: 90 })], {}, 200, "equal");

      expect(widths).toMatchObject({ byId: { a: 90 }, filler: 110 });
    });
  });

  it("resolves to bases in unmeasured environments (available width 0)", () => {
    const widths = resolveColumnWidths([spec("a"), spec("b", { minSize: 200 })], {}, 0);

    expect(widths.byId).toEqual({
      a: 80,
      b: 200
    });
    expect(widths.total).toBe(280);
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
          columnStretch: "grow"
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
          columnStretch: "grow"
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
