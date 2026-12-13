import type { RowData } from "@tanstack/react-table";

import type { Row } from "./types";

/**
 * A body's display rows: every data row, and the detail panel an expanded one shows as a row of
 * its own, so every <tr> is exactly one virtual item.
 */
export type DisplayRow<TData extends RowData>
  = | { kind: "data"; key: string; row: Row<TData>; dataIndex: number }
    | { kind: "detail"; key: string; row: Row<TData> };

/**
 * Where a display row is drawn: its index in its zone, the sticky offset of a pinned one, and the
 * virtual item a virtualized one is.
 */
export interface DisplayRowRenderOptions {
  displayIndex: number;
  pinnedPosition?: "top" | "bottom";
  pinnedOffset?: number;
  virtualIndex?: number;
  measureRef?: (element: Element | null) => void;
}

export function buildDisplayRows<TData extends RowData>(rows: Array<Row<TData>>, withDetailPanels: boolean): Array<DisplayRow<TData>> {
  const display: Array<DisplayRow<TData>> = [];
  let dataIndex = 0;

  for (const row of rows) {
    display.push({
      kind: "data",
      key: row.id,
      row,
      dataIndex
    });
    dataIndex += 1;

    // A grouped row's expansion reveals its children, not a panel — `renderDetailPanel` speaks
    // about a data row (docs/grouping.md#boundaries).
    if (withDetailPanels && row.getIsExpanded() && !row.getIsGrouped()) {
      display.push({
        kind: "detail",
        key: `${row.id}:detail`,
        row
      });
    }
  }

  return display;
}

/**
 * The same count without the array. `aria-rowcount` needs the number, not the rows, and building
 * three throwaway `DisplayRow[]`s per render is O(N) allocation the virtualizer then repeats on
 * every scroll range change.
 */
export function countDisplayRows<TData extends RowData>(rows: Array<Row<TData>>, withDetailPanels: boolean): number {
  if (!withDetailPanels) {
    return rows.length;
  }

  let count = rows.length;

  for (const row of rows) {
    if (row.getIsExpanded() && !row.getIsGrouped()) {
      count += 1;
    }
  }

  return count;
}
