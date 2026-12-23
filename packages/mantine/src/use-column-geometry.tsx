import type { MantineSize, MantineSpacing } from "@mantine/core";
import type { RowData } from "@tanstack/react-table";
import type { ReactNode } from "react";

import type { Column, TableInstance } from "./types";
import type { MeasuredColumnWidths } from "./use-column-widths";
import type { ColumnWindowView } from "./use-column-window";

/**
 * The column geometry of one render (docs/sizing.md): the columns in display order, the width
 * engine's exact pixels for them, the window of them a virtualized center draws, and the CSS
 * variables and cols those pixels are written as — a resize updates variables, never re-renders
 * rows.
 */
import { useLayoutEffect, useMemo } from "react";

import { SIZES } from "./size";
import { useAutosizeWidths } from "./use-autosize-widths";
import { useColumnWidths } from "./use-column-widths";
import { DEFAULT_COLUMN_OVERSCAN, useColumnWindow } from "./use-column-window";
import { columnAfterVar, columnStartVar, columnWidthVar } from "./utils";

export interface ColumnGeometryInput {
  size: MantineSize;
  /**
   * Where the header, body and footer render, and the columns' content is measured.
   */
  main: HTMLDivElement | null;
  viewport: HTMLDivElement | null;
  tableMinWidth: number | string | undefined;
  minSizeFromHeader: boolean | number;
  columnGrow: boolean | undefined;
  horizontalSpacing: MantineSpacing | undefined;
  /**
   * The rows are virtualized, so autosize measures a sample rather than every row.
   */
  virtualizedRows: boolean;
  virtualizedColumns: boolean | { overscan?: number } | undefined;
}

export interface ColumnGeometry<TData extends RowData> {
  /**
   * The visible leaf columns in display order: start-pinned, center, end-pinned.
   */
  columns: Array<Column<TData, unknown>>;
  pinnedStartCount: number;
  pinnedEndCount: number;
  pinnedStartWidth: number;
  pinnedEndWidth: number;
  widths: MeasuredColumnWidths;
  /**
   * The center's column window, while columns are virtualized.
   */
  columnWindow: ColumnWindowView | null;
  displayIndexById: Map<string, number>;
  /**
   * Every column's width and pinned offset, as the root's CSS variables.
   */
  variables: Record<string, string>;
  /**
   * The children of the one colgroup all three synced tables share.
   */
  cols: ReactNode[];
  /**
   * The columns stop short of the viewport, and the filler col takes what they leave.
   */
  filler: boolean;
  /**
   * Some column is as wide as its content and no row has been read yet: where the columns will stand is
   * not known.
   */
  awaitsRows: boolean;
  /**
   * To be called by the window of the rows, in a layout effect, as it draws others.
   */
  onWindowDrawn: () => void;
}

interface DisplayColumns<TData extends RowData> {
  columns: Array<Column<TData, unknown>>;
  pinnedStartCount: number;
  pinnedEndCount: number;
}

/**
 * Display order is pinned-aware (start + center + end) — header groups and row cells already
 * render in it, so the colgroup and every width/offset must follow the same order
 * (`getVisibleLeafColumns` alone ignores pinning). Stabilized by id signature so downstream memos
 * only recompute when the composition or order actually changes.
 */
function useDisplayColumns<TData extends RowData>(table: TableInstance<TData>): DisplayColumns<TData> {
  const startLeafColumns = table.getStartVisibleLeafColumns();
  const endLeafColumns = table.getEndVisibleLeafColumns();
  const displayColumns = [
    ...startLeafColumns,
    ...table.getCenterVisibleLeafColumns(),
    ...endLeafColumns
  ];
  const displayOrderSignature = JSON.stringify(displayColumns.map(column => column.id));
  const ledgerColumns = table.options.meta?.ledger?.columns;
  // eslint-disable-next-line @eslint-react/exhaustive-deps -- the signature encodes order/composition; meta.ledger.columns identity covers definition swaps (options.columns re-resolves per v9 state tick)
  const columns = useMemo(() => displayColumns, [displayOrderSignature, ledgerColumns]);

  // Fresh numbers, never memoized off the signature: pinning the current first column changes
  // neither order nor composition, yet moves the zone boundary.
  return {
    columns,
    pinnedStartCount: startLeafColumns.length,
    pinnedEndCount: endLeafColumns.length
  };
}

function pinnedWidths<TData extends RowData>(
  {
    columns,
    pinnedStartCount,
    pinnedEndCount
  }: DisplayColumns<TData>,
  byId: Record<string, number>
): PinnedWidths {
  let start = 0;
  let end = 0;

  for (const [index, column] of columns.entries()) {
    if (index < pinnedStartCount) {
      start += byId[column.id] ?? 0;
    } else if (index >= columns.length - pinnedEndCount) {
      end += byId[column.id] ?? 0;
    }
  }

  return { start, end };
}

interface PinnedWidths {
  start: number;
  end: number;
}

interface CenterWindow {
  columnWindow: ColumnWindowView | null;
  displayIndexById: Map<string, number>;
}

/**
 * The column window (docs/virtualization.md#column-virtualization): the slice of the center zone
 * a virtualized table draws, and where every column stands in display order.
 */
function useCenterWindow<TData extends RowData>(
  display: DisplayColumns<TData>,
  widths: Record<string, number>,
  pinned: PinnedWidths,
  input: ColumnGeometryInput
): CenterWindow {
  const {
    columns,
    pinnedStartCount,
    pinnedEndCount
  } = display;
  const { virtualizedColumns } = input;
  const centerColumnIds = useMemo(
    () => columns
      .slice(pinnedStartCount, columns.length - pinnedEndCount)
      .map(column => column.id),
    [columns, pinnedStartCount, pinnedEndCount]
  );
  const range = useColumnWindow({
    centerColumnIds,
    enabled: virtualizedColumns === true || typeof virtualizedColumns === "object",
    overscan: typeof virtualizedColumns === "object" && virtualizedColumns.overscan !== undefined
      ? virtualizedColumns.overscan
      : DEFAULT_COLUMN_OVERSCAN,
    pinnedEndWidth: pinned.end,
    pinnedStartWidth: pinned.start,
    viewport: input.viewport,
    widths
  });
  const displayIndexById = useMemo(
    () => new Map(columns.map((column, index) => [column.id, index])),
    [columns]
  );
  const columnWindow = useMemo<ColumnWindowView | null>(
    () => range && {
      ...range,
      centerCount: centerColumnIds.length,
      displayIndexById,
      pinnedEndCount,
      pinnedStartCount,
      totalLeafCount: columns.length
    },
    [range, centerColumnIds.length, displayIndexById, pinnedEndCount, pinnedStartCount, columns.length]
  );

  return { columnWindow, displayIndexById };
}

function columnVariables<TData extends RowData>(
  columns: Array<Column<TData, unknown>>,
  widths: MeasuredColumnWidths
): Record<string, string> {
  const variables: Record<string, string> = {};
  let leftOffset = 0;

  for (const column of columns) {
    const width = widths.byId[column.id] ?? 0;
    variables[columnWidthVar(column.id)] = `${width}px`;

    if (column.getIsPinned() === "start") {
      variables[columnStartVar(column.id)] = `${leftOffset}px`;
      leftOffset += width;
    }
  }

  // Where the scrolling columns begin, clear of the pinned block: what sticks to the start of the
  // scrolling region (a group header's label) sticks here, and what is scrolled into view stops here.
  variables["--ledger-pinned-start-width"] = `${leftOffset}px`;

  // The visible scrollport width: full-width body cells (`colSpan` detail panels and loader
  // rows) cap and stick their inner content to this width when the table overflows horizontally.
  if (widths.viewportWidth > 0) {
    variables["--ledger-viewport-width"] = `${widths.viewportWidth}px`;
  }

  let rightOffset = 0;

  for (let index = columns.length - 1; index >= 0; index -= 1) {
    const column = columns[index]!;

    if (column.getIsPinned() === "end") {
      variables[columnAfterVar(column.id)] = `${rightOffset}px`;
      rightOffset += widths.byId[column.id] ?? 0;
    }
  }

  variables["--ledger-pinned-end-width"] = `${rightOffset}px`;

  return variables;
}

function leafCol(column: { id: string }) {
  return <col key={column.id} style={{ width: `var(${columnWidthVar(column.id)})` }} />;
}

/**
 * The one colgroup all three synced tables share. Under a column window the hidden center runs
 * collapse into two spacer cols with the exact widths the missing columns add up to, so the table
 * keeps its full scroll width and the pinned offsets stay honest. Where the columns stop short of
 * the viewport, the filler col takes what they leave, between the scrolling columns and the
 * end-pinned ones (docs/sizing.md#the-filler).
 */
function colElements<TData extends RowData>(
  {
    columns,
    pinnedStartCount,
    pinnedEndCount
  }: DisplayColumns<TData>,
  columnWindow: ColumnWindowView | null,
  filler: number
): ReactNode[] {
  const fillerCol = filler > 0 && <col key="ledger:filler" data-ledger-filler style={{ width: filler }} />;
  const endCols = pinnedEndCount === 0 ? [] : columns.slice(-pinnedEndCount).map(column => leafCol(column));

  if (columnWindow === null) {
    return [
      ...columns.slice(0, columns.length - pinnedEndCount).map(column => leafCol(column)),
      fillerCol,
      ...endCols
    ];
  }

  return [
    ...columns.slice(0, pinnedStartCount).map(column => leafCol(column)),
    columnWindow.start > 0
    && <col key="ledger:spacer-leading" data-ledger-spacer style={{ width: columnWindow.leadingSpace }} />,
    ...columns
      .slice(pinnedStartCount + columnWindow.start, pinnedStartCount + columnWindow.end)
      .map(column => leafCol(column)),
    columnWindow.end < columnWindow.centerCount
    && <col key="ledger:spacer-trailing" data-ledger-spacer style={{ width: columnWindow.trailingSpace }} />,
    fillerCol,
    ...endCols
  ];
}

export function useColumnGeometry<TData extends RowData>(
  table: TableInstance<TData>,
  input: ColumnGeometryInput
): ColumnGeometry<TData> {
  const display = useDisplayColumns(table);
  const { columns } = display;
  const { widths: autosizeWidths, onWindowDrawn } = useAutosizeWidths({
    appearance: `${input.size} ${String(input.horizontalSpacing)}`,
    controlSize: SIZES[input.size].action,
    columnSizing: table.state.columnSizing,
    columns,
    main: input.main,
    minSizeFromHeader: input.minSizeFromHeader,
    rowModel: table.getRowModel(),
    viewport: input.viewport,
    virtualized: input.virtualizedRows || Boolean(input.virtualizedColumns)
  });
  const widths = useColumnWidths(table, {
    autosizeWidths,
    columns,
    columnGrow: input.columnGrow,
    pinnedEndCount: display.pinnedEndCount,
    injectedWidth: SIZES[input.size].injectedWidth,
    tableMinWidth: input.tableMinWidth,
    viewport: input.viewport
  });
  const pinned = pinnedWidths(display, widths.byId);
  const { columnWindow, displayIndexById } = useCenterWindow(display, widths.byId, pinned, input);
  const firstDrawn = columnWindow?.start;
  const lastDrawn = columnWindow?.end;

  useLayoutEffect(() => {
    if (firstDrawn !== undefined) {
      onWindowDrawn();
    }
  }, [firstDrawn, lastDrawn, onWindowDrawn]);

  const { columnPinning } = table.state;
  // getIsPinned reads the pinning slice — columnPinning is its identity in the deps.
  // eslint-disable-next-line @eslint-react/exhaustive-deps -- see comment above
  const variables = useMemo(() => columnVariables(columns, widths), [columns, widths, columnPinning]);

  return {
    ...display,
    pinnedStartWidth: pinned.start,
    pinnedEndWidth: pinned.end,
    widths,
    columnWindow,
    displayIndexById,
    variables,
    cols: colElements(display, columnWindow, widths.filler),
    filler: widths.filler > 0,
    awaitsRows: autosizeWidths.awaitsRows,
    onWindowDrawn
  };
}
