import type { MantineSize, MantineSpacing } from "@mantine/core";
import type { ColumnSizingState, RowData } from "@tanstack/react-table";
import type { ReactNode } from "react";

import type { ColumnLayout } from "./column-layout";
import type {
  ColumnZones,
  GivenWidths,
  HeldColumns,
  HeldWidths,
  Holding,
  MetWidths,
  PinnedRoom
} from "./pinning";
import type { Column, TableInstance } from "./types";
import type { ColumnResize } from "./use-column-resize";
import type { MeasuredColumnWidths } from "./use-column-widths";
import type { ColumnWindowInput, ColumnWindowView } from "./use-column-window";

/**
 * The column geometry of one render (docs/sizing.md): the columns in display order, the width
 * engine's exact pixels for them and the drag that changes one, the window of them a virtualized
 * center draws, and the CSS variables and cols those pixels are written as — a resize updates
 * variables, never re-renders rows. In list view ledger's control columns alone are columns, and one
 * col takes the rest (docs/list-view.md).
 */
import { useLayoutEffect, useMemo, useState } from "react";

import { isInjectedColumn } from "./build-columns";
import { isLaidOutAnew, layOutGiven, layOutMeeting, widthOfItsOwn } from "./column-layout";
import { displayedColumns } from "./column-order";
import { heldColumns, heldWidths, isHeld, releasedColumns, widestHeld } from "./pinning";
import { SIZES } from "./size";
import { useAutosizeWidths } from "./use-autosize-widths";
import { useColumnResize } from "./use-column-resize";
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
  scrollingMinWidth: number;
  minSizeFromHeader: boolean | number;
  columnGrow: boolean | undefined;
  horizontalSpacing: MantineSpacing | undefined;
  /**
   * The rows are virtualized, so autosize measures a sample rather than every row.
   */
  virtualizedRows: boolean;
  virtualizedColumns: boolean | { overscan?: number } | undefined;
  /**
   * The table is drawn as a list.
   */
  listView: boolean;
}

export interface ColumnGeometry<TData extends RowData> {
  /**
   * The columns drawn, in display order: start-pinned, center, end-pinned; in list view ledger's
   * control columns, none of them pinned.
   */
  columns: Array<Column<TData, unknown>>;
  /**
   * The visible leaf columns in display order, whether drawn or not: what a row is named by.
   */
  leafColumns: Array<Column<TData, unknown>>;
  /**
   * How many cells a row has, which a cell spanning the row spans.
   */
  colCount: number;
  pinnedStartCount: number;
  pinnedEndCount: number;
  /**
   * The pinned columns held at their edge, of one identity until others are.
   */
  held: HeldColumns;
  heldWidths: HeldWidths;
  /**
   * The pinned columns there is no room to hold, in display order.
   */
  released: readonly string[];
  /**
   * How wide a held column may be made with what scrolls keeping its room, which is as far as its edge goes.
   */
  widestHeld: (columnId: string) => number;
  widths: MeasuredColumnWidths;
  /**
   * The drag of a column's edge.
   */
  resize: ColumnResize;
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
   * To be called by the window of the rows, in a layout effect, as it draws others, and as the footer comes to
   * say something else.
   */
  onContentDrawn: () => void;
}

interface DisplayColumns<TData extends RowData> {
  columns: Array<Column<TData, unknown>>;
  leafColumns: Array<Column<TData, unknown>>;
  pinnedStartCount: number;
  pinnedEndCount: number;
}

/**
 * The columns in display order, which header groups and row cells already render in, so that the colgroup
 * and every width and offset follow the same. Stabilized by id signature so downstream memos only
 * recompute when the composition or order actually changes.
 */
function useDisplayColumns<TData extends RowData>(table: TableInstance<TData>, listView: boolean): DisplayColumns<TData> {
  const displayColumns = displayedColumns(table);
  const displayOrderSignature = JSON.stringify(displayColumns.map(column => column.id));
  const ledgerColumns = table.options.meta?.ledger?.columns;
  // eslint-disable-next-line @eslint-react/exhaustive-deps -- the signature encodes order/composition; meta.ledger.columns identity covers definition swaps (options.columns re-resolves per v9 state tick)
  const leafColumns = useMemo(() => displayColumns, [displayOrderSignature, ledgerColumns]);
  const columns = useMemo(
    () => listView ? leafColumns.filter(column => isInjectedColumn(column.id)) : leafColumns,
    [leafColumns, listView]
  );

  // Fresh numbers, never memoized off the signature: pinning the current first column changes
  // neither order nor composition, yet moves the zone boundary. A list has nothing to scroll sideways,
  // so nothing in it is pinned.
  return {
    columns,
    leafColumns,
    pinnedStartCount: listView ? 0 : table.getStartVisibleLeafColumns().length,
    pinnedEndCount: listView ? 0 : table.getEndVisibleLeafColumns().length
  };
}

/**
 * The columns by the zones they are drawn in.
 */
function useColumnZones<TData extends RowData>({
  columns,
  pinnedStartCount,
  pinnedEndCount
}: DisplayColumns<TData>): ColumnZones {
  return useMemo(
    () => {
      const ids = columns.map(column => column.id);
      const centerEnd = ids.length - pinnedEndCount;

      return {
        start: ids.slice(0, pinnedStartCount),
        center: ids.slice(pinnedStartCount, centerEnd),
        end: ids.slice(centerEnd)
      };
    },
    [columns, pinnedStartCount, pinnedEndCount]
  );
}

/**
 * The columns of `zones` at `widths`, in the room the table has for them.
 */
function usePinnedRoom(
  zones: ColumnZones,
  { byId, viewportWidth }: MeasuredColumnWidths,
  scrollingMinWidth: number
): PinnedRoom {
  return useMemo(
    () => {
      return {
        ...zones,
        viewportWidth,
        scrollingMinWidth,
        widths: byId
      };
    },
    [zones, byId, viewportWidth, scrollingMinWidth]
  );
}

/**
 * What the widths in `layout` somebody gave would come to, met in part.
 */
function givenWidthsOf(layout: ColumnLayout): GivenWidths {
  return { leastOf: columnId => widthOfItsOwn(layout, columnId), meeting: met => layOutMeeting(layout, met).widths.byId };
}

/**
 * The pinned columns held in `room` and the widths met in part for it, those of `staying` at no more than
 * they stand at.
 */
function holdIn(room: PinnedRoom, layout: ColumnLayout, staying: MetWidths): Holding {
  const standing = layOutMeeting(layout, staying);
  const { held, met } = heldColumns({ ...room, widths: standing.widths.byId }, givenWidthsOf(standing));

  return { held, met: { ...Object.fromEntries(Object.entries(staying).filter(([id]) => isHeld(id, held))), ...met } };
}

/**
 * What is held on screen, and the room and the layout it was worked out over.
 */
interface Standing {
  readonly holding: Holding;
  readonly room: PinnedRoom;
  readonly layout: ColumnLayout;
}

/**
 * The widths of `standing` met in part of columns that have been given no other since, in `columnSizing`.
 */
function metStill({ holding, layout }: Standing, columnSizing: ColumnSizingState): MetWidths {
  return Object.fromEntries(Object.entries(holding.met).filter(([id]) => layout.columnSizing[id] === columnSizing[id]));
}

/**
 * Whether two rooms have the same columns pinned, and as much for them.
 */
function isSameRoom({ widths: _widths, ...room }: PinnedRoom, { widths: _others, ...other }: PinnedRoom): boolean {
  return JSON.stringify(room) === JSON.stringify(other);
}

/**
 * `next`, or `current` where it says the same.
 */
function unlessSame<Said>(current: Said, next: Said): Said {
  return JSON.stringify(next) === JSON.stringify(current) ? current : next;
}

const NOTHING_MET: MetWidths = {};

/**
 * The pinned columns held in the room there is, and the widths met in part for it, each of one identity
 * until it is another, so that the rows hear of the columns only then. While an edge is dragged both stay
 * as they are, but for the width of the column in hand: the edge goes where the pointer does, and a column
 * that came back to its edge, left it or took more room would carry the one under the pointer away. Nor does
 * any take the room another gives back once the pointer lets go, or the edge would spring from where it was
 * left: what is met in part widens again as the room is given out anew (`column-layout.ts`).
 */
function useHeldColumns(room: PinnedRoom, layout: ColumnLayout, isResizing: boolean): Holding {
  const [standing, setStanding] = useState<Standing>(() => {
    return {
      holding: holdIn(room, layout, NOTHING_MET),
      room,
      layout
    };
  });
  const next = useMemo(
    () => {
      if (isResizing) {
        return { held: standing.holding.held, met: metStill(standing, layout.columnSizing) };
      }

      const isAnew = !isSameRoom(standing.room, room) || isLaidOutAnew(standing.layout, layout);

      return holdIn(room, layout, isAnew ? NOTHING_MET : metStill(standing, layout.columnSizing));
    },
    [room, layout, isResizing, standing]
  );
  const holding = unlessSame(standing.holding, {
    held: unlessSame(standing.holding.held, next.held),
    met: unlessSame(standing.holding.met, next.met)
  });

  // Set as it renders, so that the next render works from this one, and no frame shows another. A drag is
  // worked out from what stood as the edge was pressed, for that is where it may come back to.
  if (!isResizing && (holding !== standing.holding || layout !== standing.layout || room !== standing.room)) {
    setStanding({
      holding,
      room,
      layout
    });
  }

  return holding;
}

/**
 * The widths of `layout` with those given to held columns met as far as there is room: its own where all
 * are.
 */
function useDrawnWidths(asked: MeasuredColumnWidths, layout: ColumnLayout, met: MetWidths): MeasuredColumnWidths {
  return useMemo(
    () => Object.keys(met).length === 0 ? asked : { ...layOutMeeting(layout, met).widths, viewportWidth: asked.viewportWidth },
    [asked, layout, met]
  );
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
  {
    columns,
    pinnedStartCount,
    pinnedEndCount
  }: DisplayColumns<TData>,
  centerColumnIds: readonly string[],
  { widths, held }: Pick<ColumnWindowInput, "widths" | "held">,
  { virtualizedColumns, viewport }: ColumnGeometryInput
): CenterWindow {
  const range = useColumnWindow({
    centerColumnIds,
    enabled: virtualizedColumns === true || typeof virtualizedColumns === "object",
    overscan: typeof virtualizedColumns === "object" && virtualizedColumns.overscan !== undefined
      ? virtualizedColumns.overscan
      : DEFAULT_COLUMN_OVERSCAN,
    held,
    viewport,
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
  widths: MeasuredColumnWidths,
  held: HeldColumns
): Record<string, string> {
  const variables: Record<string, string> = {};
  let startOffset = 0;
  let endOffset = 0;

  for (const { id } of columns) {
    variables[columnWidthVar(id)] = `${widths.byId[id] ?? 0}px`;
  }

  for (const id of held.start) {
    variables[columnStartVar(id)] = `${startOffset}px`;
    startOffset += widths.byId[id] ?? 0;
  }

  for (const id of held.end.toReversed()) {
    variables[columnAfterVar(id)] = `${endOffset}px`;
    endOffset += widths.byId[id] ?? 0;
  }

  // Where the scrolling columns begin and end, clear of what is held: what sticks to the start of the
  // scrolling region (a group header's label) sticks here, and what is scrolled into view stops here.
  variables["--ledger-pinned-start-width"] = `${startOffset}px`;
  variables["--ledger-pinned-end-width"] = `${endOffset}px`;

  // The visible scrollport width: full-width body cells (`colSpan` detail panels and loader
  // rows) cap and stick their inner content to this width when the table overflows horizontally.
  if (widths.viewportWidth > 0) {
    variables["--ledger-viewport-width"] = `${widths.viewportWidth}px`;
  }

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
  filler: number,
  listView: boolean
): ReactNode[] {
  // The list view's one cell takes what the control columns leave.
  if (listView) {
    return [...columns.map(column => leafCol(column)), <col key="ledger:list" data-ledger-list />];
  }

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
  const { listView } = input;
  const display = useDisplayColumns(table, listView);
  const { columns } = display;
  const { widths: autosizeWidths, onContentDrawn } = useAutosizeWidths({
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
  const { widths: asked, layout } = useColumnWidths(table, {
    autosizeWidths,
    columns,
    columnGrow: input.columnGrow,
    pinnedEndCount: display.pinnedEndCount,
    injectedWidth: SIZES[input.size].injectedWidth,
    tableMinWidth: input.tableMinWidth,
    viewport: input.viewport
  });
  const resize = useColumnResize(table.setColumnSizing);
  const zones = useColumnZones(display);
  const { held, met } = useHeldColumns(usePinnedRoom(zones, asked, input.scrollingMinWidth), layout, resize.resizingId !== null);
  const widths = useDrawnWidths(asked, layout, met);
  const room = usePinnedRoom(zones, widths, input.scrollingMinWidth);
  const covered = useMemo(() => heldWidths(room, held), [room, held]);
  const released = useMemo(() => releasedColumns(room, held), [room, held]);
  const { columnWindow, displayIndexById } = useCenterWindow(display, room.center, { widths: widths.byId, held: covered }, input);
  const firstDrawn = columnWindow?.start;
  const lastDrawn = columnWindow?.end;

  useLayoutEffect(() => {
    if (firstDrawn !== undefined) {
      onContentDrawn();
    }
  }, [firstDrawn, lastDrawn, onContentDrawn]);

  const variables = useMemo(() => columnVariables(columns, widths, held), [columns, widths, held]);

  return {
    ...display,
    colCount: columns.length + (listView ? 1 : 0),
    held,
    heldWidths: covered,
    released,
    widestHeld: columnId => {
      const { [columnId]: _own, ...others } = met;

      return widestHeld(columnId, room, held, width => layOutMeeting(layOutGiven(layout, columnId, width), others).widths.byId);
    },
    widths,
    resize,
    columnWindow,
    displayIndexById,
    variables,
    cols: colElements(display, columnWindow, widths.filler, listView),
    filler: !listView && widths.filler > 0,
    awaitsRows: autosizeWidths.awaitsRows,
    onContentDrawn
  };
}
