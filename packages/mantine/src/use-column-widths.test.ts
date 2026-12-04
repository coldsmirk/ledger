import type { ColumnDef } from "./types";
import type { AutosizeWidths } from "./use-autosize-widths";
import type { ColumnWidthSpec } from "./use-column-widths";

import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { resolveColumnWidths, useColumnWidths } from "./use-column-widths";
import { useDataTable } from "./use-data-table";

function spec(
  id: string,
  sizing: { fit?: number; headerWidth?: number; size?: number; minSize?: number; maxSize?: number } = {}
): ColumnWidthSpec {
  return {
    id,
    fit: sizing.fit,
    headerWidth: sizing.headerWidth,
    size: sizing.size,
    minSize: sizing.minSize,
    maxSize: sizing.maxSize
  };
}

const NO_WIDTHS: AutosizeWidths = { fits: {}, headerWidths: {} };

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
          autosizeWidths: NO_WIDTHS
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
          autosizeWidths: NO_WIDTHS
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
