import type { RowData } from "@tanstack/react-table";
import type { ReactNode } from "react";

import type { HeldColumns, HeldPlace } from "./pinning";
import type { Header } from "./types";
import type { ColumnWindowView, WindowedHeaderCell } from "./use-column-window";

/**
 * How a header's or a footer's row tiles the colgroup its table shares with the body: a cell for each
 * header, by one rule for both, whose groups mirror each other, with the spacers of a column window
 * (docs/virtualization.md#column-virtualization) and the filler (docs/sizing.md#the-filler) among them. A
 * header over pinned columns of which only some are held is drawn in a cell for each run of them
 * (docs/pinning.md#room-for-what-scrolls), as v9 parts a group at every pinning boundary.
 */
import { createElement } from "react";

import { heldPlace, heldRuns } from "./pinning";
import { headerInEndZone, windowHeaderCells, withFillerCell } from "./use-column-window";

export interface HeaderTiling {
  columnWindow: ColumnWindowView | null;
  /**
   * The columns stop short of the viewport, and each row carries the filler's cell.
   */
  filler: boolean;
  held: HeldColumns;
}

/**
 * One cell of a header, as its row has it.
 */
export interface HeaderCellPlace {
  key: string;
  colSpan: number;
  /**
   * Said only under a column window: the 1-based position, which counts the columns it leaves out too.
   */
  ariaColIndex: number | undefined;
  heldAt: HeldPlace | undefined;
}

/**
 * The cells a header is drawn in, each by the columns it stands over: v9 splits a group at every pinning
 * boundary, while the group's own column answers `getIsPinned()` for all its leaves at once.
 */
function headerCellPlaces<TData extends RowData>(
  {
    header,
    colSpan,
    ariaColIndex
  }: Pick<HeaderCellPlace, "colSpan" | "ariaColIndex"> & { header: Header<TData, unknown> },
  held: HeldColumns
): HeaderCellPlace[] {
  const leaves = header.getLeafHeaders()
    .filter(({ subHeaders }) => subHeaders.length === 0)
    .map(({ column }) => column.id);
  const runs = heldRuns(leaves, held);

  if (runs.length < 2) {
    return [
      {
        key: header.id,
        colSpan,
        ariaColIndex,
        heldAt: heldPlace(leaves, held)
      }
    ];
  }

  return runs.map((run, index) => {
    return {
      key: index === 0 ? header.id : `${header.id}:${run[0]}`,
      colSpan: run.length,
      ariaColIndex: ariaColIndex === undefined ? undefined : ariaColIndex + leaves.indexOf(run[0]!),
      heldAt: heldPlace(run, held)
    };
  });
}

/**
 * The cells of a row of `headers`, drawn as `element`.
 */
export function headerRowCells<TData extends RowData>(
  element: "td" | "th",
  headers: Array<Header<TData, unknown>>,
  {
    columnWindow,
    filler,
    held
  }: HeaderTiling,
  renderCell: (header: Header<TData, unknown>, place: HeaderCellPlace) => ReactNode
): ReactNode[] {
  const cellsOf = (cell: Parameters<typeof headerCellPlaces<TData>>[0]) => headerCellPlaces(cell, held)
    .map(place => {
      return { node: renderCell(cell.header, place), endZone: headerInEndZone(cell.header) };
    });

  const spacer = ({ edge }: Extract<WindowedHeaderCell<TData>, { kind: "spacer" }>) => {
    return {
      node: createElement(element, {
        key: `ledger:spacer-${edge}`,
        "aria-hidden": true,
        "data-ledger-spacer": true
      }),
      endZone: false
    };
  };

  return withFillerCell(
    columnWindow === null
      ? headers.flatMap(header => cellsOf({
          header,
          colSpan: header.colSpan,
          ariaColIndex: undefined
        }))
      : windowHeaderCells(headers, columnWindow).flatMap(cell => cell.kind === "spacer" ? spacer(cell) : cellsOf(cell)),
    filler ? element : null
  );
}
