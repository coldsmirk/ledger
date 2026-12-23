import type { ColumnDef } from "./types";
import type { AutosizeWidths } from "./use-autosize-widths";

import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useColumnWidths } from "./use-column-widths";
import { useDataTable } from "./use-data-table";

const NO_WIDTHS: AutosizeWidths = {
  fits: {},
  headerFloors: {},
  contentFloors: {},
  controlWidths: {},
  view: {},
  awaitsRows: false
};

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
          pinnedEndCount: 0,
          viewport: null,
          tableMinWidth: undefined,
          injectedWidth: 40,
          autosizeWidths: NO_WIDTHS,
          columnGrow: undefined
        });
      },
      { initialProps: { columns: firstColumns } }
    );

    expect(result.current.widths.byId).toEqual({ a: 20, "b:20,c": 30 });

    rerender({ columns: secondColumns });

    expect(result.current.widths.byId).toEqual({ "a:20,b": 20, c: 30 });
  });

  it("takes a table's least width that is no number for none", () => {
    const viewport = document.createElement("div");
    const sized: Array<ColumnDef<{ value: number }>> = [
      {
        id: "a",
        accessorKey: "value",
        size: 100
      }
    ];
    const { result } = renderHook(() => {
      const table = useDataTable({ columns: sized, data: [] });

      return useColumnWidths(table, {
        columns: table.getCenterVisibleLeafColumns(),
        pinnedEndCount: 0,
        viewport,
        tableMinWidth: NaN,
        injectedWidth: 40,
        autosizeWidths: NO_WIDTHS,
        columnGrow: undefined
      });
    });

    expect(result.current.widths).toMatchObject({ byId: { a: 100 }, filler: 0 });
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
          pinnedEndCount: 0,
          viewport: null,
          tableMinWidth: undefined,
          injectedWidth,
          autosizeWidths: NO_WIDTHS,
          columnGrow: undefined
        });
      },
      { initialProps: initial }
    );

    expect(result.current.widths.byId["ledger:select"]).toBe(40);

    rerender({ injectedWidth: 48 });
    expect(result.current.widths.byId["ledger:select"]).toBe(48);

    rerender({ injectedWidth: 48, selectionColumn: { size: 56, maxSize: 56 } });
    expect(result.current.widths.byId["ledger:select"]).toBe(56);
  });
});
