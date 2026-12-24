import type { Virtualizer } from "@tanstack/react-virtual";
import type { ReactNode, RefObject } from "react";

import type { DisplayRow, DisplayRowRenderOptions } from "./display-rows";
import type { LedgerMeta } from "./ledger-meta";
import type { LoadMoreRow } from "./load-more-retry";
import type { RowNaming } from "./row-name";
import type { RowReorderTarget } from "./row-order";
import type { RowReorderSource } from "./row-reorder";
import type { ScrollSnapshotData } from "./scroll-snapshot";
import type { ResolvedTreeRowMeta } from "./tree-positions";
import type { ColumnDef, Row, TableInstance } from "./types";
import type { ColumnWindowView } from "./use-column-window";

/**
 * The body: the rows of its three zones — pinned top, center, pinned bottom — each drawn as a data
 * row or its detail panel, the center windowed under row virtualization. Rows are memoized on
 * explicit volatile props — resizing never re-renders them (widths and pinned offsets are CSS
 * variables).
 */
import { Table as MantineTable } from "@mantine/core";
import { useMemo, useState } from "react";

import { isInjectedColumn } from "./build-columns";
import { displayedColumns } from "./column-order";
import { useDataTableContext } from "./context";
import { DataRow } from "./data-row";
import { DetailRow } from "./detail-row";
import { buildDisplayRows } from "./display-rows";
import { warnOnce } from "./env";
import { LoadMoreRowView, SkeletonRows } from "./loading-rows";
import { nameRow } from "./row-name";
import { liftedBy } from "./row-reorder";
import { computeTreePositions } from "./tree-positions";
import { renderedCols, renderedListCols } from "./use-column-window";
import { usePinnedHeightVariables, usePinnedRowOffsets } from "./use-pinned-row-offsets";
import { VirtualCenterRows } from "./virtual-center-rows";

export interface VirtualizationConfig {
  estimateHeight: number;
  estimateSettled: boolean;
  overscan: number;
}

export interface TableBodyProps {
  table: TableInstance<any>;
  virtualization: VirtualizationConfig | null;
  /**
   * Validated mount-only scroll snapshot; applied once to the rows present at mount.
   */
  initialScroll: ScrollSnapshotData | null;
  /**
   * The live column window (docs/virtualization.md#column-virtualization) — `null` renders
   * every visible leaf column.
   */
  columnWindow: ColumnWindowView | null;
  /**
   * The columns stop short of the viewport, and every row carries the filler's cell
   * (docs/sizing.md#the-filler).
   */
  filler: boolean;
  /**
   * The height of the sideways bar's room beneath the last row (docs/sizing.md#room-for-the-sideways-bar).
   */
  barRoom: number;
  /**
   * The lines between columns go on through that room, down to where the table ends.
   */
  linedFoot: boolean;
  viewportRef: RefObject<HTMLDivElement | null>;
  /**
   * Skeleton rows stand for the rows, which are on their way.
   */
  showsSkeleton: boolean;
  /**
   * The row under the rows: the next page on its way, or a failure to read it and its retry.
   */
  loadMoreRow: LoadMoreRow | null;
  /**
   * The live row-reorder session (docs/rows.md#row-ordering): the lifted row is marked by its
   * channel, the target row draws the drop indicator. Both `null` while the gate is off or no
   * drag is live.
   */
  reorderSource: RowReorderSource | null;
  reorderTarget: RowReorderTarget | null;
  /**
   * What the rows are named by.
   */
  rowNaming: RowNaming<any>;
  renderFullWidthRow?: (row: Row<any>) => ReactNode | null | undefined;
  /**
   * Draws each row's one cell: the table is in list view (docs/list-view.md).
   */
  renderListRow?: (row: Row<any>) => ReactNode;
  skeletonRowCount: number;
  /**
   * Called as a window of rows first draws some.
   */
  onWindowDrawn: () => void;
  onVirtualizerChange: (virtualizer: Virtualizer<HTMLDivElement, Element> | null) => void;
}

/**
 * Whether any leaf definition declares a merge — the gate that keeps span-index reads (and the
 * per-row span signature) entirely out of tables that never span.
 */
function hasSpanningColumns(columns: Array<ColumnDef<any, any>> | undefined): boolean {
  if (!columns) {
    return false;
  }

  return columns.some(column => "columns" in column && Array.isArray(column.columns)
    ? hasSpanningColumns(column.columns)
    : column.spanRows !== undefined || column.spanColumns !== undefined);
}

/**
 * Whether merged cells are drawn: declared by a column, and nothing on the table breaks the
 * one-cell-per-col grid a merge reaches across — each such thing warned of once.
 */
function useCellSpanning(
  table: TableInstance<any>,
  {
    virtualization,
    columnWindow,
    renderListRow
  }: Pick<TableBodyProps, "virtualization" | "columnWindow" | "renderListRow">,
  withDetailPanels: boolean
): boolean {
  const ledger = table.options.meta?.ledger;
  const declared = useMemo(() => hasSpanningColumns(ledger?.columns), [ledger?.columns]);

  if (declared && virtualization !== null) {
    warnOnce(
      "spanning-virtualized",
      "spanRows/spanColumns are ignored while virtualizedRows — a merged cell breaks the one-<tr>-per-virtual-item invariant."
    );
  }

  if (declared && columnWindow !== null) {
    warnOnce(
      "spanning-virtualized-columns",
      "spanRows/spanColumns are ignored while virtualizedColumns — a merged cell would reach across the windowed colgroup."
    );
  }

  if (declared && withDetailPanels) {
    // Spans are computed over data rows only, but a detail panel inserts a synthetic <tr>
    // between them: an unmodified rowSpan would reach across the panel while the covered cell
    // below it is still dropped, tearing the column structure apart.
    warnOnce(
      "spanning-detail-panel",
      "spanRows/spanColumns are ignored while renderDetailPanel is set — a detail row lands inside the span a merged cell would reach across."
    );
  }

  return declared
    && virtualization === null
    && columnWindow === null
    && renderListRow === undefined
    && !withDetailPanels
    && table.options.enableCellSpanning !== false;
}

/**
 * One stable identity for an unoccupied pinned zone, so the display-row memos can hold.
 */
const NO_ROWS: Array<Row<any>> = [];

type Zone = "top" | "center" | "bottom";

/**
 * The rows of each zone, and the display rows they make.
 */
interface ZoneRows {
  rows: Record<Zone, Array<Row<any>>>;
  displayRows: Record<Zone, Array<DisplayRow<any>>>;
  /**
   * An expanded data row is followed by its detail panel's row.
   */
  withDetailPanels: boolean;
}

function useZoneRows(table: TableInstance<any>): ZoneRows {
  const withDetailPanels = Boolean(table.options.meta?.ledger?.renderDetailPanel);
  const rowPinningActive = table.options.enableRowPinning === true;
  // A fresh `[]` per render would defeat the memos below; the empty zone is one stable array.
  const top = rowPinningActive ? table.getTopRows() : NO_ROWS;
  const bottom = rowPinningActive ? table.getBottomRows() : NO_ROWS;
  const center = rowPinningActive ? table.getCenterRows() : table.getRowModel().rows;

  // Every zone uses the same synthesis: an expanded pinned row owns a detail item just like a
  // center row, and the sticky offset engine measures both items independently. Memoized because
  // the virtualizer re-renders this component on every scroll range change: rebuilding the
  // display rows there would make each scroll step O(rows) in a table sized for virtualization.
  // The row arrays are a sufficient key even though the synthesis reads `row.getIsExpanded()`:
  // v9's expanded row model returns the pre-expanded array while nothing is expanded and a
  // freshly built one as soon as something is, so every `expanded` transition changes identity.
  const topDisplay = useMemo(() => buildDisplayRows(top, withDetailPanels), [top, withDetailPanels]);
  const centerDisplay = useMemo(() => buildDisplayRows(center, withDetailPanels), [center, withDetailPanels]);
  const bottomDisplay = useMemo(() => buildDisplayRows(bottom, withDetailPanels), [bottom, withDetailPanels]);

  return {
    displayRows: {
      bottom: bottomDisplay,
      center: centerDisplay,
      top: topDisplay
    },
    rows: {
      bottom,
      center,
      top
    },
    withDetailPanels
  };
}

/**
 * The tree position of every row on screen, pinned ones included, by row id — `null` for a flat
 * table.
 */
function useTreePositions(table: TableInstance<any>, isTree: boolean, zones: ZoneRows): Map<string, ResolvedTreeRowMeta> | null {
  const rowPinningActive = table.options.enableRowPinning === true;
  const getRowTreeMeta = table.options.meta?.ledger?.expansionConfig.getRowTreeMeta;
  const {
    top,
    center,
    bottom
  } = zones.rows;

  return useMemo(
    () => isTree
      ? computeTreePositions(rowPinningActive ? [...top, ...center, ...bottom] : center, getRowTreeMeta)
      : null,
    [isTree, rowPinningActive, top, center, bottom, getRowTreeMeta]
  );
}

/**
 * Stable memo token for column definitions and editing behavior that cells read indirectly
 * through the stable TanStack table instance.
 */
function useRowRenderVersion(ledger: LedgerMeta<any> | undefined): object {
  // Presence, never identity: what a row's cells read from the commit handlers is whether the
  // live mode has one at all — that is the whole of their part in `canEditCell`, and the write
  // itself goes through the controllers, whose event callbacks always reach the latest. An
  // application that writes its handler inline (the ordinary way to write one) hands `meta` a new
  // function on every render, and taking its identity here would put a new token on every row and
  // leave nothing memoized at all.
  const canCommitCell = Boolean(ledger?.onEditCommit);
  const canCommitRow = Boolean(ledger?.onRowEditCommit);
  // The handles read this through the table instance, so it must bust the row memo: when a sort
  // arrives, the rows that happen to keep their position would otherwise keep enabled handles.
  const rowOrderable = ledger?.rowOrdering.orderable === true;
  const expanderPlacement = ledger?.expansionConfig.placement;

  return useMemo(
    () => {
      return {
        // meta.ledger.columns, never options.columns: v9 re-resolves options per state tick,
        // so the options-side identity would bust the row memo on every state change.
        columns: ledger?.columns,
        editTrigger: ledger?.editTrigger,
        editMode: ledger?.editing.mode,
        enableEditing: ledger?.enableEditing,
        canCommitCell,
        canCommitRow,
        rowOrderable,
        expanderPlacement
      };
    },
    [ledger?.columns, ledger?.enableEditing, ledger?.editTrigger, ledger?.editing.mode, canCommitCell, canCommitRow, rowOrderable, expanderPlacement]
  );
}

/**
 * Where a display row stands in the body, beside where it is drawn.
 */
interface RowPlace extends DisplayRowRenderOptions {
  ariaRowIndex: number | undefined;
  /**
   * Display rows below it, the load-more row included: 0 makes it the body's bottom edge
   * (docs/styling.md#borders).
   */
  rowsBelow: number;
  /**
   * Data rows on screen before its zone, pinned ones first — what a nameless row's place counts
   * from.
   */
  rowsBefore: number;
}

/**
 * What a row's place is counted from: the body's zones, the header rows above them, the trailing
 * row below them, and whether the places are numbered for assistive technology.
 */
interface RowPlacing {
  zones: ZoneRows;
  /**
   * aria-rowindex numbers header rows first (docs/virtualization.md) — none when they are off.
   */
  headerRowCount: number;
  /**
   * A loader or load-more-error row trailing the data, which is last itself.
   */
  trailingRowCount: number;
  virtualEnabled: boolean;
}

function placeRow(options: DisplayRowRenderOptions, {
  zones,
  headerRowCount,
  trailingRowCount,
  virtualEnabled
}: RowPlacing): RowPlace {
  const zone: Zone = options.pinnedPosition ?? "center";
  const { displayRows, rows } = zones;
  const displayRowsBefore = zone === "top"
    ? 0
    : zone === "bottom" ? displayRows.top.length + displayRows.center.length : displayRows.top.length;
  const displayRowsAfter = zone === "top"
    ? displayRows.center.length + displayRows.bottom.length
    : zone === "center" ? displayRows.bottom.length : 0;

  return {
    ...options,
    ariaRowIndex: virtualEnabled ? headerRowCount + displayRowsBefore + options.displayIndex + 1 : undefined,
    rowsBefore: zone === "top" ? 0 : zone === "bottom" ? rows.top.length + rows.center.length : rows.top.length,
    rowsBelow: displayRows[zone].length - 1 - options.displayIndex + displayRowsAfter + trailingRowCount
  };
}

/**
 * What every row of one body render reads beside its own row: the table-wide values, and the
 * signatures that bust the row memo when pinning, the visible columns or the window change.
 */
interface RowFrame {
  ledger: LedgerMeta<any> | undefined;
  columnWindow: ColumnWindowView | null;
  filler: boolean;
  fullWidthColSpan: number;
  withDetailPanels: boolean;
  spanning: boolean;
  reorderSource: RowReorderSource | null;
  reorderTarget: RowReorderTarget | null;
  rowNaming: RowNaming<any>;
  renderFullWidthRow: ((row: Row<any>) => ReactNode | null | undefined) | undefined;
  renderListRow: ((row: Row<any>) => ReactNode) | undefined;
  treePositions: Map<string, ResolvedTreeRowMeta> | null;
  renderVersion: object;
  pinKey: string;
  columnsKey: string;
}

function renderDetailRow(row: Row<any>, key: string, place: RowPlace, frame: RowFrame): ReactNode {
  const { reorderTarget } = frame;

  return (
    <DetailRow
      key={key}
      ariaRowIndex={place.ariaRowIndex}
      colSpan={frame.fullWidthColSpan}
      dragging={liftedBy(frame.reorderSource, row.id)}
      last={place.rowsBelow === 0}
      measureRef={place.measureRef}
      pinnedOffset={place.pinnedOffset}
      pinnedPosition={place.pinnedPosition}
      renderDetailPanel={frame.ledger?.renderDetailPanel}
      row={row}
      virtualIndex={place.virtualIndex}
      // "After" an expanded row means after the pair — the panel travels with its row, so
      // the panel's bottom edge is where that indicator draws (docs/rows.md#row-ordering).
      dropSide={reorderTarget !== null && reorderTarget.rowId === row.id && reorderTarget.side === "after"
        ? "after"
        : null}
    />
  );
}

function renderDataRow(row: Row<any>, key: string, dataIndex: number, place: RowPlace, frame: RowFrame): ReactNode {
  const {
    ledger,
    reorderTarget,
    rowNaming
  } = frame;
  const dropSide
    = reorderTarget !== null
      && reorderTarget.rowId === row.id
      && !(reorderTarget.side === "after" && frame.withDetailPanels && row.getIsExpanded())
      ? reorderTarget.side
      : null;
  const spanKey = frame.spanning
    ? row.getVisibleCells()
        .map(cell => cell.getIsCovered() ? "x" : `${cell.getRowSpan()}:${cell.getColSpan()}`)
        .join(" ")
    : "";
  const treeMeta = frame.treePositions?.get(row.id);
  const editingCell = ledger?.editing.cell ?? null;
  const editingRowId = ledger?.editing.mode === "row" ? ledger.editing.row.id : null;
  const activeRowId = ledger?.activeRow.enabled ? ledger.activeRow.id : null;

  return (
    <DataRow
      key={key}
      activatable={ledger?.activeRow.canActivate(row) ?? true}
      active={activeRowId === row.id}
      ariaRowIndex={place.ariaRowIndex}
      canExpand={row.getCanExpand()}
      columnsKey={frame.columnsKey}
      columnWindow={frame.columnWindow}
      dataIndex={place.pinnedPosition ? -1 : dataIndex}
      depth={row.depth}
      dragging={liftedBy(frame.reorderSource, row.id)}
      dropSide={dropSide}
      editingRow={editingRowId === row.id && (ledger?.editing.row.active(row.id) ?? false)}
      expanded={row.getIsExpanded()}
      filler={frame.filler}
      fullWidthColSpan={frame.fullWidthColSpan}
      fullWidthContent={frame.renderFullWidthRow?.(row) ?? null}
      last={place.rowsBelow === 0}
      measureRef={place.measureRef}
      name={nameRow(row, place.rowsBefore + dataIndex, rowNaming)}
      pinKey={frame.pinKey}
      pinnedOffset={place.pinnedOffset}
      pinnedPosition={place.pinnedPosition}
      renderListRow={frame.renderListRow}
      renderVersion={frame.renderVersion}
      row={row}
      rowLoading={ledger?.expansionConfig.getRowLoading?.(row) ?? false}
      rowsBelow={frame.spanning ? place.rowsBelow : undefined}
      selected={row.getIsSelected()}
      spanKey={spanKey}
      spanning={frame.spanning}
      treeLevel={treeMeta?.level}
      treePosInSet={treeMeta?.posInSet}
      treeSetSize={treeMeta?.setSize}
      virtualIndex={place.virtualIndex}
      editingColumnId={editingCell?.rowId === row.id && (ledger?.editing.active(row.id, editingCell.columnId) ?? false)
        ? editingCell.columnId
        : null}
    />
  );
}

/**
 * The frame every row of this render reads (`RowFrame`).
 */
function useRowFrame(props: TableBodyProps, zones: ZoneRows, fullWidthColSpan: number): RowFrame {
  const { table, columnWindow } = props;
  const { isTree } = useDataTableContext();
  const ledger = table.options.meta?.ledger;
  const spanning = useCellSpanning(table, props, zones.withDetailPanels);
  const treePositions = useTreePositions(table, isTree, zones);
  const renderVersion = useRowRenderVersion(ledger);
  const pinning = table.atoms.columnPinning.get();

  return {
    columnWindow,
    // Memo-busting signatures: rows re-render when pinning or the visible column set changes.
    columnsKey: JSON.stringify([
      table.getVisibleLeafColumns().map(column => column.id),
      columnWindow === null ? null : [columnWindow.start, columnWindow.end]
    ]),
    filler: props.filler,
    fullWidthColSpan,
    ledger,
    pinKey: JSON.stringify([pinning.start, pinning.end]),
    renderFullWidthRow: props.renderFullWidthRow,
    renderListRow: props.renderListRow,
    renderVersion,
    reorderSource: props.reorderSource,
    reorderTarget: props.reorderTarget,
    rowNaming: props.rowNaming,
    spanning,
    treePositions,
    withDetailPanels: zones.withDetailPanels
  };
}

export function TableBody(props: TableBodyProps) {
  const {
    table,
    virtualization,
    columnWindow,
    showsSkeleton,
    loadMoreRow
  } = props;
  const { getStyles, withColumnHeaders } = useDataTableContext();
  const zones = useZoneRows(table);
  const {
    top: topDisplayRows,
    center: centerDisplayRows,
    bottom: bottomDisplayRows
  } = zones.displayRows;
  const pinnedRowOffsets = usePinnedRowOffsets(topDisplayRows.length, bottomDisplayRows.length);
  const { heights: pinnedRowHeights } = pinnedRowOffsets;

  usePinnedHeightVariables(props.viewportRef, pinnedRowHeights);

  // What each rendered col holds; a full-width cell (detail panel, loader) spans them all, spacer
  // cols and the filler col included.
  const columnIds = displayedColumns(table).map(column => column.id);
  const cols = props.renderListRow === undefined
    ? renderedCols(columnWindow, columnIds, table.getEndVisibleLeafColumns().length, props.filler)
    : renderedListCols(columnIds.filter(id => isInjectedColumn(id)));
  const frame = useRowFrame(props, zones, cols.length);
  // Mount-only guard: if the table mounted with no center rows, rows arriving later must never
  // retroactively jump to `initialScroll` even if `VirtualCenterRows` waits a commit for the probe.
  const [mountedWithCenterRows] = useState(() => centerDisplayRows.length > 0);

  const placing: RowPlacing = {
    headerRowCount: withColumnHeaders ? table.getHeaderGroups().length : 0,
    trailingRowCount: loadMoreRow ? 1 : 0,
    virtualEnabled: virtualization !== null,
    zones
  };
  const totalDisplayRowCount = topDisplayRows.length + centerDisplayRows.length + bottomDisplayRows.length;

  const renderDisplayRow = (displayRow: DisplayRow<any>, options: DisplayRowRenderOptions): ReactNode => {
    const place = placeRow(options, placing);

    return displayRow.kind === "detail"
      ? renderDetailRow(displayRow.row, displayRow.key, place, frame)
      : renderDataRow(displayRow.row, displayRow.key, displayRow.dataIndex, place, frame);
  };

  return (
    <MantineTable.Tbody data-lined-foot={props.linedFoot || undefined} {...getStyles("tbody")}>
      {showsSkeleton
        ? <SkeletonRows ariaRowIndexStart={placing.virtualEnabled ? placing.headerRowCount + 1 : undefined} cols={cols} rowCount={props.skeletonRowCount} />
        : topDisplayRows.map((displayRow, displayIndex) => renderDisplayRow(displayRow, {
            displayIndex,
            measureRef: pinnedRowOffsets.registerTopRow(displayIndex),
            pinnedOffset: pinnedRowOffsets.offsets.top[displayIndex],
            pinnedPosition: "top"
          }))}

      {virtualization === null
        ? !showsSkeleton && centerDisplayRows.map((displayRow, displayIndex) => renderDisplayRow(displayRow, { displayIndex }))
        : virtualization.estimateSettled && (
          <VirtualCenterRows
            centerDisplayRows={centerDisplayRows}
            // The bar lies over the viewport's bottom edge, where the rows pinned there stand.
            coveredHeight={pinnedRowHeights.top + Math.max(pinnedRowHeights.bottom, props.barRoom)}
            estimateHeight={virtualization.estimateHeight}
            hidden={showsSkeleton}
            initialScroll={mountedWithCenterRows ? props.initialScroll : null}
            listView={props.renderListRow !== undefined}
            overscan={virtualization.overscan}
            renderDisplayRow={renderDisplayRow}
            viewportRef={props.viewportRef}
            onVirtualizerChange={props.onVirtualizerChange}
            onWindowDrawn={props.onWindowDrawn}
          />
        )}

      {!showsSkeleton && bottomDisplayRows.map((displayRow, displayIndex) => renderDisplayRow(displayRow, {
        displayIndex,
        measureRef: pinnedRowOffsets.registerBottomRow(displayIndex),
        pinnedOffset: pinnedRowOffsets.offsets.bottom[displayIndex],
        pinnedPosition: "bottom"
      }))}

      {!showsSkeleton && loadMoreRow && (
        <LoadMoreRowView
          ariaRowIndex={placing.virtualEnabled ? placing.headerRowCount + totalDisplayRowCount + 1 : undefined}
          colSpan={cols.length}
          loadMoreRow={loadMoreRow}
        />
      )}
    </MantineTable.Tbody>
  );
}
