import type { RowData } from "@tanstack/react-table";

import type { Row, TableInstance } from "./types";

/**
 * The rows one committed render shows, in display order (docs/architecture.md): what the keyboard
 * steps through, what an announcement counts and names, and what the handle scrolls to.
 */
import { useMemo } from "react";

import { buildDisplayRows, countDisplayRows } from "./display-rows";

/**
 * Stable identity for an unoccupied pinned zone — a fresh `[]` would re-run the announcement.
 */
const NO_ARIA_ROWS: never[] = [];

/**
 * The rows of one committed render, in the shape the handlers that answer for the screen need
 * them (docs/architecture.md).
 */
export interface DisplaySnapshot<TData extends RowData> {
  /**
   * Every row on screen, in display order — pinned top, the page, pinned bottom. What the
   * keyboard steps through and what the announcement counts.
   */
  ordered: Array<Row<TData>>;
  /**
   * The unpinned zone alone, which is what the virtualizer indexes.
   */
  centerRows: Array<Row<TData>>;
  topRows: Array<Row<TData>>;
  bottomRows: Array<Row<TData>>;
  /**
   * The page's own row model — what `scrollToIndex` counts through.
   */
  pageRows: Array<Row<TData>>;
  /**
   * Detail panels are on, so an expanded row owns a synthetic display item of its own.
   */
  withDetailPanels: boolean;
}

/**
 * Resolve a row against the exact list owned by the virtualizer. Pinned rows are mounted outside
 * that list, so they deliberately have no scroll index.
 */
export function resolveVirtualDisplayIndex<TData extends RowData>(
  snapshot: DisplaySnapshot<TData>,
  rowId: string
): number | null {
  const pinned = [...snapshot.topRows, ...snapshot.bottomRows].some(row => row.id === rowId);

  if (pinned) {
    return null;
  }

  const index = buildDisplayRows(snapshot.centerRows, snapshot.withDetailPanels)
    .findIndex(displayRow => displayRow.kind === "data" && displayRow.row.id === rowId);

  return index === -1 ? null : index;
}

export interface DisplayRowsOfRender<TData extends RowData> {
  snapshot: DisplaySnapshot<TData>;
  /**
   * How many display rows the zones draw — data rows and the detail panels open under them.
   */
  displayRowCount: number;
}

/**
 * The zones this render draws, read once. Each array is TanStack-memoized, so holding them costs
 * nothing per scroll step — and every handler answers from them instead of asking the table again
 * when the key is pressed. A row model reached for at event time is the shared core's, which
 * carries whatever pass rendered last, a discarded one included (docs/architecture.md).
 */
export function useDisplaySnapshot<TData extends RowData>(table: TableInstance<TData>): DisplayRowsOfRender<TData> {
  const withDetailPanels = Boolean(table.options.meta?.ledger?.renderDetailPanel);
  const rowPinningActive = table.options.enableRowPinning === true;
  const pageRows = table.getRowModel().rows;
  const topRows = rowPinningActive ? table.getTopRows() : NO_ARIA_ROWS;
  const bottomRows = rowPinningActive ? table.getBottomRows() : NO_ARIA_ROWS;
  const centerRows = rowPinningActive ? table.getCenterRows() : pageRows;
  // Counting, not building: this runs on every render of a component the virtualizer also
  // re-renders, and three throwaway arrays per scroll step is the same O(rows) cost twice over.
  const displayRowCount
    = rowPinningActive
      ? countDisplayRows(topRows, withDetailPanels)
      + countDisplayRows(centerRows, withDetailPanels)
      + countDisplayRows(bottomRows, withDetailPanels)
      : countDisplayRows(pageRows, withDetailPanels);
  /**
   * One object so a `useEventCallback` closure carries the whole display in a single binding:
   * mirrored in an insertion effect, it is always the snapshot of the render that reached the
   * screen (utils.ts). Keyed on the row models themselves — sorting, filtering or paging moves
   * the current row, changes the total, and can take it off the page altogether.
   */
  const snapshot = useMemo<DisplaySnapshot<TData>>(
    () => {
      return {
        bottomRows,
        centerRows,
        ordered: rowPinningActive ? [...topRows, ...centerRows, ...bottomRows] : centerRows,
        pageRows,
        topRows,
        withDetailPanels
      };
    },
    [topRows, centerRows, bottomRows, pageRows, rowPinningActive, withDetailPanels]
  );

  return { snapshot, displayRowCount };
}
