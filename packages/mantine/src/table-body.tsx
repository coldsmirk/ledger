import type { RowData } from "@tanstack/react-table";
import type { Virtualizer } from "@tanstack/react-virtual";
import type { MouseEvent, ReactNode, RefObject } from "react";

import type { LoadMoreRow } from "./load-more-retry";
import type { RowNaming } from "./row-name";
import type { RowReorderTarget } from "./row-order";
import type { RowReorderChannel, RowReorderSource } from "./row-reorder";
import type { ScrollSnapshotData } from "./scroll-snapshot";
import type {
  Cell,
  ColumnDef,
  DataTableInstantEditRenderer,
  DataTableTreeDropPosition,
  Row,
  TableInstance
} from "./types";
import type { ColumnWindowView, RenderedCol } from "./use-column-window";

/**
 * The body: display-row synthesis (detail panels become synthetic rows so every <tr> is exactly
 * one virtual item), spacer-row virtualization in normal table flow, sticky pinned rows, grouped
 * and aggregated cells, tree indentation, skeleton and loader rows. Rows are memoized on
 * explicit volatile props — resizing never re-renders them (widths and pinned offsets are CSS
 * variables).
 */
import { ActionIcon, Button, Loader, Table as MantineTable, Skeleton } from "@mantine/core";
import { flexRender } from "@tanstack/react-table";
import { measureElement, useVirtualizer } from "@tanstack/react-virtual";
import { memo, useCallback, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";

import { columnHeaderText, EXPANDER_COLUMN_ID, isInternalColumn, ROW_DRAG_COLUMN_ID, SELECTION_COLUMN_ID } from "./build-columns";
import { canEditCell, CellEditor, RowCellEditor } from "./cell-editor";
import { useDataTableContext } from "./context";
import { cellValue, normalizeEdit } from "./edit-meta";
import { mergeElementProps, resolveElementProps } from "./element-props";
import { warnOnce } from "./env";
import { ExpanderCell } from "./expander";
import { endsTextSelection, isOwnEvent } from "./interactive";
import { pinnedCellStyle, pinnedEdge } from "./pinning";
import { nameRow } from "./row-name";
import { liftedBy, RowNameContext } from "./row-reorder";
import { resolveInitialVirtualRestore } from "./scroll-snapshot";
import { MIN_TARGET_SIZE, SIZES } from "./size";
import { computeTreePositions } from "./tree-positions";
import { syncTruncationTitle } from "./truncate";
import { renderedCols, windowRowCells, withFillerCell } from "./use-column-window";
import { usePinnedRowOffsets } from "./use-pinned-row-offsets";
import { columnWidthVar, useEventCallback } from "./utils";

const TREE_INDENT_PX = 20;

/**
 * A row's height as layout has it, fractions included. TanStack Virtual rounds every measurement
 * to the pixel, and a row is seldom a whole number of pixels tall (Mantine's line height is 1.55):
 * each measured row then counted up to half a pixel wrong, the virtualizer's idea of where a row
 * starts drifted from the DOM by that much per row, and `scrollToRow` landed its row a few pixels
 * under the header. The resize entry's border box is exact. Without an entry (a row mounting) the
 * default answers from its cache or the element, and the entry that follows corrects it.
 */
const measureRow: typeof measureElement = (element, entry, instance) => entry?.borderBoxSize[0]?.blockSize
  ?? measureElement(element, entry, instance);

export interface VirtualizationConfig {
  estimateHeight: number;
  estimateSettled: boolean;
  overscan: number;
}

export type DisplayRow<TData extends RowData>
  = | { kind: "data"; key: string; row: Row<TData>; dataIndex: number }
    | { kind: "detail"; key: string; row: Row<TData> };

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
 * One stable identity for an unoccupied pinned zone, so the display-row memos can hold.
 */
const NO_ROWS: Array<Row<any>> = [];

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

// ------------------------------------------------------------------------------------------------
// Cells
// ------------------------------------------------------------------------------------------------

/**
 * Grouped cell: expander, the grouped value, and the group size.
 */
function GroupCell({ cell }: { cell: Cell<any, unknown> }) {
  const {
    labels,
    icons,
    expansion,
    size
  } = useDataTableContext();
  const { row } = cell;
  const expandedGroup = row.getIsExpanded();
  const canExpandGroup = row.getCanExpand();

  return (
    <span data-group-cell>
      <ActionIcon
        aria-expanded={expandedGroup}
        aria-label={expandedGroup ? labels.collapseRow : labels.expandRow}
        data-expanded={expandedGroup || undefined}
        size={SIZES[size].action}
        variant="subtle"
        onClick={event => {
          event.stopPropagation();
          expansion?.toggle(row.id, expandedGroup, canExpandGroup);
        }}
      >
        <icons.expandRow size={SIZES[size].glyph} />
      </ActionIcon>

      {flexRender(cell.column.columnDef.cell, cell.getContext())}

      <span data-group-count>
        (
        {row.subRows.length}
        )
      </span>
    </span>
  );
}

/**
 * The instant-apply host (docs/editing.md#instant-editing): a change in the cell *is* the
 * commit, so no session ever opens. A view of its target in the controller, like the editor
 * hosts are views of their session — what a commit leaves behind must survive the column being
 * hidden, a breakpoint removing it, or a virtual scroll taking the row off screen, none of
 * which are the write landing. The column's own renderer supplies the control; the host owns
 * the chrome around it — the pending loader, the failure alert, and the click fences that keep
 * `onRowClick` out.
 */
function InstantCell({ cell, render }: { cell: Cell<any, unknown>; render: DataTableInstantEditRenderer<any, unknown> }) {
  const {
    labels,
    getStyles,
    size
  } = useDataTableContext();
  const { table } = cell.getContext();
  const instant = table.options.meta?.ledger?.editing.instant;
  const rowId = cell.row.id;
  const columnId = cell.column.id;

  const [, redraw] = useReducer((token: number) => token + 1, 0);
  const redrawFromTarget = useEventCallback(() => redraw());
  const register = instant?.register;

  // Layout, not passive: the registry is what "on screen right now" means to the target, and a
  // commit that unmounts this control is followed by microtasks — a settling write among them.
  useLayoutEffect(
    () => register?.(rowId, columnId, { redraw: redrawFromTarget }),
    [register, rowId, columnId, redrawFromTarget]
  );

  if (!instant) {
    return null;
  }

  const value = instant.value(rowId, columnId, cellValue(cell));
  const pending = instant.pending(rowId, columnId);
  const error = instant.error(rowId, columnId);

  return (
    <span
      aria-busy={pending || undefined}
      data-pending={pending || undefined}
      onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      {...getStyles("instantCell")}
    >
      {render({
        row: cell.row,
        column: cell.column,
        value,
        commit: next => instant.commit(rowId, columnId, next),
        pending,
        error,
        label: labels.editColumn(columnHeaderText(cell.column)),
        size: SIZES[size].control
      })}

      {/* Out of flow (`instantSpinner`): the control must not move while its write is out. */}
      {pending && <Loader aria-label={labels.editPending} size={12} {...getStyles("instantSpinner")} />}
      {error && <span role="alert">{error}</span>}
    </span>
  );
}

interface DataCellProps {
  cell: Cell<any, unknown>;
  editing: boolean;
  /**
   * The whole row is in row-mode editing — every editable cell hosts its editor.
   */
  rowEditing: boolean;
  isFirstDataCell: boolean;
  canExpand: boolean;
  rowLoading: boolean;
  depth: number;
  /**
   * Merged-cell extents (1 = no span); covered cells are skipped by the row, never rendered.
   */
  rowSpan: number;
  /**
   * This cell's bottom edge is the body's bottom edge — the last row's cells, or a `spanRows`
   * run that reaches it — so it draws no row separator (docs/styling.md#borders).
   */
  last: boolean;
  colSpan: number;
  /**
   * Set only under a column window: the cell's 1-based position among ALL visible leaf columns,
   * windowed-out ones included.
   */
  ariaColIndex: number | undefined;
}

function DataCell({
  cell,
  editing,
  rowEditing,
  isFirstDataCell,
  canExpand,
  rowLoading,
  depth,
  rowSpan,
  colSpan,
  ariaColIndex,
  last
}: DataCellProps) {
  const { getStyles, cellRole } = useDataTableContext();
  const { column, row } = cell;
  const { table } = cell.getContext();
  const ledger = table.options.meta?.ledger;
  const editMode = ledger?.editing.mode ?? "cell";
  const { meta } = column.columnDef;

  const grouped = cell.getIsGrouped();
  // A group row is not a data row: it holds its grouping cell and the aggregates of the columns
  // that have one. Every other data cell in it is empty — the column's leaf renderer would draw a
  // value the group does not have (an empty badge, a "NaN") — and none is editable (edit-meta.ts).
  const groupRow = row.getIsGrouped();
  // getIsAggregated() is true for ANY row with subRows — a grouping concept that leaks into
  // trees (getSubRows) and would swallow the expander button and the author's cell renderer
  // on every parent row. Aggregated rendering only exists on real grouping rows.
  const aggregated = cell.getIsAggregated() && groupRow;
  // Nothing to show: TanStack's placeholder (a grouped column's cell in a row of its group), or a
  // group row's data cell with no aggregate.
  const empty = cell.getIsPlaceholder() || (groupRow && !grouped && !aggregated && !isInternalColumn(column.id));
  // The gate, asked in the render that has to answer it. Ending a session whose eligibility is
  // gone is a side effect, so reconciliation runs after the paint — but whether an editor is on
  // the screen is this render's own question, and this render already knows the gate is shut. Ask
  // it later and the commit that shuts the gate still paints a live editor for one frame, which
  // is a frame the user can type into.
  const gateOpen = !empty && canEditCell(cell, row);
  const editable = !editing && gateOpen;
  // `editing` / `rowEditing` are the other half: they already mean a live *session*, not merely a
  // slice that names this target — a gate that shut ends the session even when a controlled
  // application declines to close it, and neither editor may become interactive again if that
  // gate reopens (docs/architecture.md).
  const cellEditorActive = editing && gateOpen;
  const rowEditorActive = rowEditing && gateOpen;
  const normalizedEdit = normalizeEdit(meta?.edit);
  const instantEdit = normalizedEdit?.kind === "instant" ? normalizedEdit : null;

  let content: ReactNode;

  if (grouped) {
    content = <GroupCell cell={cell} />;
  } else if (aggregated) {
    // Never undefined: TanStack's aggregation feature defaults every column's `aggregatedCell` to
    // the aggregate as text.
    content = flexRender(column.columnDef.aggregatedCell, cell.getContext());
  } else if (empty) {
    content = null;
  } else if (cellEditorActive) {
    content = <CellEditor cell={cell} />;
  } else if (rowEditorActive) {
    content = <RowCellEditor cell={cell} />;
  } else if (editable && instantEdit && editMode === "cell") {
    content = <InstantCell cell={cell} render={instantEdit.render} />;
  } else {
    content = flexRender(column.columnDef.cell, cell.getContext());

    if (meta?.truncate) {
      content = (
        <span data-truncate onPointerEnter={syncTruncationTitle}>
          {content}
        </span>
      );
    }
  }

  const startEditing
    = editable && !rowEditorActive && (editMode === "row" || !instantEdit) && ledger
      ? (event: MouseEvent) => {
          event.stopPropagation();

          if (editMode === "row") {
            ledger.editing.row.start(row.id, { focusColumnId: column.id });
          } else {
            ledger.editing.start({ rowId: row.id, columnId: column.id });
          }
        }
      : undefined;

  const inlineExpander = ledger?.expansionConfig.placement === "inline"
    && Boolean(table.options.getSubRows || ledger.renderDetailPanel);

  if (isFirstDataCell && inlineExpander && !groupRow) {
    content = (
      <div data-tree-cell style={depth > 0 ? { paddingInlineStart: depth * TREE_INDENT_PX } : undefined}>
        {canExpand
          ? <ExpanderCell loading={rowLoading} row={row} />
          : <span aria-hidden data-expander-spacer />}

        <div data-tree-cell-content>{content}</div>
      </div>
    );
  } else if (isFirstDataCell && depth > 0) {
    content = <div style={{ paddingInlineStart: depth * TREE_INDENT_PX }}>{content}</div>;
  }

  const selector
    = column.id === SELECTION_COLUMN_ID
      ? "selectionCell"
      : column.id === EXPANDER_COLUMN_ID
        ? "expanderCell"
        : column.id === ROW_DRAG_COLUMN_ID
          ? "rowDragCell"
          : "cell";
  // An injected column is a control column: nothing in it activates the row (docs/rows.md). The
  // built-in checkbox and chevron stop their own events, but the column's renderer is
  // overridable (`selectionColumn` / `expanderColumn`), and whatever an application puts there
  // cannot be expected to know that rule — so the host cell holds it instead. A `cellProps`
  // handler still runs: ledger's own is chained ahead of it, not in place of it.
  const stopActivation = isInternalColumn(column.id)
    ? (event: MouseEvent) => event.stopPropagation()
    : undefined;

  // Two merges, not one spread. The Styles API answer is a consumer like `cellProps` is — it
  // may carry `attributes` handlers, and those have to run *with* ledger's, not instead of
  // them, while `role` and the structural data-attributes stay ledger's. Spreading the answer
  // into the owned object would let an `attributes.selectionCell.onClick` replace the handler
  // that keeps a control column from activating its row, and rewrite `role` besides.
  const owned = mergeElementProps(getStyles(selector, { style: pinnedCellStyle(column) }), {
    "aria-colindex": ariaColIndex,
    "aria-colspan": colSpan > 1 ? colSpan : undefined,
    "aria-rowspan": rowSpan > 1 ? rowSpan : undefined,
    colSpan: colSpan > 1 ? colSpan : undefined,
    "data-align": meta?.align,
    "data-editable": editable || undefined,
    "data-editing": cellEditorActive || rowEditorActive || undefined,
    "data-last": last || undefined,
    "data-leading": column.getIsFirstColumn() || undefined,
    "data-ledger-column-id": column.id,
    "data-pinned": column.getIsPinned() || undefined,
    "data-pinned-edge": pinnedEdge(column),
    role: cellRole,
    rowSpan: rowSpan > 1 ? rowSpan : undefined,
    onClick: stopActivation ?? (ledger?.editTrigger === "click" ? startEditing : undefined),
    onDoubleClick: stopActivation ?? (ledger?.editTrigger === "double-click" ? startEditing : undefined)
  });

  return (
    <MantineTable.Td
      {...mergeElementProps(resolveElementProps(meta?.cellProps, cell), owned)}
    >
      {content}
    </MantineTable.Td>
  );
}

// ------------------------------------------------------------------------------------------------
// Rows
// ------------------------------------------------------------------------------------------------

interface DataRowProps {
  row: Row<any>;
  dataIndex: number;
  /**
   * The body's final display row: its cells draw no separator (docs/styling.md#borders).
   */
  last: boolean;
  /**
   * Display rows below this one, supplied only while merged cells are active — a `spanRows`
   * run ending on the last row shares its bottom edge.
   */
  rowsBelow: number | undefined;
  editingColumnId: string | null;
  /**
   * Row-mode editing targets this row — every editable cell mounts its editor.
   */
  editingRow: boolean;
  /**
   * The channel of the live reorder that lifted this row (docs/rows.md#row-ordering): under a
   * pointer it dims in place, under the keyboard it stays whole on the held plane.
   */
  dragging: RowReorderChannel | undefined;
  /**
   * The lifted row would land on this edge (or inside) of this row — the drop indicator.
   */
  dropSide: DataTableTreeDropPosition | null;
  selected: boolean;
  active: boolean;
  /**
   * The row's spoken name, which its drag handle is named by — set only while rows can be dragged.
   */
  name: string | undefined;
  /**
   * The row can be the current row, and so be activated (`enableActiveRow`'s predicate).
   */
  activatable: boolean;
  expanded: boolean;
  canExpand: boolean;
  rowLoading: boolean;
  depth: number;
  treeLevel?: number;
  treePosInSet?: number;
  treeSetSize?: number;
  fullWidthColSpan: number;
  fullWidthContent: ReactNode | null;
  pinKey: string;
  columnsKey: string;
  /**
   * Merged cells active for this table (never under virtualization).
   */
  spanning: boolean;
  /**
   * Per-row span signature — spans depend on NEIGHBOR rows, which this row's own props cannot
   * see, so the signature busts the memo when an adjacent change reshapes the merge.
   */
  spanKey: string;
  /**
   * Stable memo token for column definitions and editing behavior that cells read indirectly
   * through the stable TanStack table instance.
   */
  renderVersion: object;
  /**
   * The live column window — `null` renders every visible cell. Window shifts change its
   * identity, which is exactly when a row must redraw.
   */
  columnWindow: ColumnWindowView | null;
  /**
   * The columns stop short of the viewport, and the row carries the filler's cell before its
   * end-pinned cells (docs/sizing.md#the-filler).
   */
  filler: boolean;
  pinnedPosition?: "top" | "bottom";
  /**
   * Sticky offset for pinned rows — measured cumulative height of the pinned rows before it.
   */
  pinnedOffset?: number;
  virtualIndex?: number;
  measureRef?: (element: Element | null) => void;
  ariaRowIndex?: number;
}

function DataRowImpl({
  row,
  dataIndex,
  last,
  rowsBelow,
  editingColumnId,
  editingRow,
  dragging,
  dropSide,
  selected,
  active,
  name,
  activatable,
  expanded,
  canExpand,
  rowLoading,
  depth,
  treeLevel,
  treePosInSet,
  treeSetSize,
  fullWidthColSpan,
  fullWidthContent,
  spanning,
  columnWindow,
  filler,
  pinnedPosition,
  pinnedOffset,
  virtualIndex,
  measureRef,
  ariaRowIndex
}: DataRowProps) {
  const {
    getStyles,
    cellRole,
    isTree,
    onRowClick,
    onRowActivate,
    onRowDoubleClick,
    onRowContextMenu,
    rowProps,
    activeRowEnabled,
    setActiveRow
  } = useDataTableContext();

  const cells = row.getVisibleCells();
  const firstDataCellIndex = cells.findIndex(cell => !isInternalColumn(cell.column.id));

  /* The body scroller holds no header, so top offsets start at the scroller's own edge. */
  const pinnedStyle
    = pinnedPosition === "top"
      ? { top: `${pinnedOffset ?? 0}px` }
      : pinnedPosition === "bottom"
        ? { bottom: `${pinnedOffset ?? 0}px` }
        : undefined;

  // The row's pointer handlers answer the row itself (docs/rows.md#row-interaction): never a link,
  // button or other control inside it, which owns its click, nor a portal's event bubbling through
  // React; and a click or a context menu never at the end of a text selection made in the row.
  const handler = (callback: ((row: Row<any>, event: MouseEvent) => void) | undefined, selecting: boolean) => callback
    ? (event: MouseEvent) => {
        if (isOwnEvent(event, event.currentTarget) && !(selecting && endsTextSelection(event.currentTarget))) {
          callback(row, event);
        }
      }
    : undefined;

  // Activation follows the cursor: with the active row on, a row its predicate keeps out of the
  // keyboard's reach is not activated by a click either, so pointer and keyboard can do the same.
  const activates = !activeRowEnabled || activatable;

  // A click makes the row current before the consumer's own handlers see it. A click is also an
  // activation, so both fire here — `onRowClick` first, as the more specific of the two.
  const handleClick = handler(
    onRowClick || (onRowActivate && activates) || (activeRowEnabled && activatable)
      ? (_, event) => {
          if (activeRowEnabled && activatable) {
            setActiveRow?.(row.id);
          }

          onRowClick?.(row, event);

          if (activates) {
            onRowActivate?.(row, event);
          }
        }
      : undefined,
    true
  );

  const isFullWidth = fullWidthContent !== null && fullWidthContent !== undefined;
  const fullWidthPadding = isFullWidth
    ? fullWidthPaddingInlineStart(
        isTree,
        depth,
        cells,
        firstDataCellIndex,
        row.table.options.meta?.ledger?.expansionConfig.placement
      )
    : undefined;

  return (
    <MantineTable.Tr
      ref={measureRef}
      {...mergeElementProps(resolveElementProps(rowProps, row), {
        "aria-busy": rowLoading || undefined,
        "aria-current": active || undefined,
        "aria-expanded": isTree && canExpand ? expanded : undefined,
        "aria-level": treeLevel,
        "aria-posinset": treePosInSet,
        "aria-rowindex": ariaRowIndex,
        "aria-selected": selected || undefined,
        "aria-setsize": treeSetSize,
        "data-active": active || undefined,
        "data-clickable": handleClick ? true : undefined,
        "data-dragging": dragging,
        "data-drop-side": dropSide ?? undefined,
        "data-editing-row": editingRow || undefined,
        "data-expanded": expanded || undefined,
        "data-full-width-row": isFullWidth || undefined,
        "data-index": virtualIndex,
        "data-last": last || undefined,
        "data-parity": dataIndex >= 0 ? dataIndex % 2 === 0 ? "odd" : "even" : undefined,
        "data-pinned-row": pinnedPosition,
        "data-row-id": row.id,
        "data-selected": selected || undefined,
        role: "row",
        onClick: handleClick,
        onContextMenu: handler(onRowContextMenu, true),
        onDoubleClick: handler(onRowDoubleClick, false),
        ...getStyles("row", { style: pinnedStyle })
      })}
    >
      {isFullWidth
        ? (
            <MantineTable.Td
              data-leading
              colSpan={fullWidthColSpan}
              data-last={last || undefined}
              role={cellRole}
              {...getStyles("cell")}
            >
              <div data-full-width-content style={fullWidthPadding === undefined ? undefined : { paddingInlineStart: fullWidthPadding }}>
                {fullWidthContent}
              </div>
            </MantineTable.Td>
          )
        : <RowNameContext value={name}>{renderRowCells()}</RowNameContext>}
    </MantineTable.Tr>
  );

  // Cells against the column window: pinned segments in full, the windowed center slice, and
  // spacer cells over the spacer cols (docs/virtualization.md#column-virtualization), then the
  // filler's cell before the end-pinned ones (docs/sizing.md#the-filler). Spanning never
  // coexists with a window (the body gates it), so the two branches stay disjoint.
  function renderRowCells(): ReactNode {
    const renderCell = (cell: Cell<any, unknown>, displayIndex: number) => {
      if (spanning && cell.getIsCovered()) {
        return null;
      }

      return (
        <DataCell
          key={cell.id}
          ariaColIndex={columnWindow === null ? undefined : displayIndex + 1}
          canExpand={canExpand}
          cell={cell}
          colSpan={spanning ? cell.getColSpan() : 1}
          depth={depth}
          editing={editingColumnId === cell.column.id}
          isFirstDataCell={displayIndex === firstDataCellIndex}
          last={rowsBelow === undefined ? last : cell.getRowSpan() - 1 === rowsBelow}
          rowEditing={editingRow}
          rowLoading={rowLoading}
          rowSpan={spanning ? cell.getRowSpan() : 1}
        />
      );
    };

    const placed = (cell: Cell<any, unknown>, displayIndex: number) => {
      return { node: renderCell(cell, displayIndex), endZone: cell.column.getIsPinned() === "end" };
    };

    const fillerCell = filler ? "td" : null;

    if (columnWindow === null) {
      return withFillerCell(cells.map((cell, index) => placed(cell, index)), fillerCell);
    }

    const segments = windowRowCells(cells, columnWindow);
    const windowedStart = columnWindow.pinnedStartCount + columnWindow.start;
    const trailingStart = cells.length - columnWindow.pinnedEndCount;

    return withFillerCell([
      ...segments.leading.map((cell, index) => placed(cell, index)),
      ...columnWindow.start > 0 ? [spacerCell("leading")] : [],
      ...segments.windowed.map((cell, index) => placed(cell, windowedStart + index)),
      ...columnWindow.end < columnWindow.centerCount ? [spacerCell("trailing")] : [],
      ...segments.trailing.map((cell, index) => placed(cell, trailingStart + index))
    ], fillerCell);
  }
}

function fullWidthPaddingInlineStart(
  isTree: boolean,
  depth: number,
  cells: ReadonlyArray<Cell<any, unknown>>,
  firstDataCellIndex: number,
  expanderPlacement: "column" | "inline" | undefined
): string | undefined {
  if (!isTree) {
    return depth > 0 ? `${depth * TREE_INDENT_PX}px` : undefined;
  }

  const parts: string[] = [];

  if (firstDataCellIndex > 0) {
    for (const cell of cells.slice(0, firstDataCellIndex)) {
      parts.push(`var(${columnWidthVar(cell.column.id)}, 0px)`);
    }
  }

  if (depth > 0) {
    parts.push(`${depth * TREE_INDENT_PX}px`);
  }

  if (expanderPlacement === "inline") {
    parts.push("var(--ledger-expander-size, 0px)", "4px");
  }

  if (parts.length === 0) {
    return undefined;
  }

  return parts.length === 1 ? parts[0] : `calc(${parts.join(" + ")})`;
}

const DataRow = memo(DataRowImpl) as typeof DataRowImpl;

/**
 * A spacer's cell over a spacer col (docs/virtualization.md#column-virtualization), placed in its
 * row as the scrolling columns' — never the end zone's.
 */
function spacerCell(edge: "leading" | "trailing") {
  return { node: <td key={`ledger:spacer-${edge}`} aria-hidden data-ledger-spacer />, endZone: false };
}

interface DetailRowProps {
  row: Row<any>;
  /**
   * The panel renderer of the render that put this row on screen. A prop rather than a context
   * field because an application writes it inline: taking its identity into the context value
   * would rebuild the context on every render and leave nothing below memoized (context.ts).
   */
  renderDetailPanel?: (row: Row<any>) => ReactNode;
  colSpan: number;
  /**
   * The panel is marked with its lifted parent, and carries the "after the pair" drop indicator
   * (docs/rows.md#row-ordering).
   */
  dragging: RowReorderChannel | undefined;
  dropSide: "after" | null;
  /**
   * The body's final display row — no separator under it (docs/styling.md#borders).
   */
  last: boolean;
  pinnedPosition?: "top" | "bottom";
  pinnedOffset?: number;
  virtualIndex?: number;
  measureRef?: (element: Element | null) => void;
  ariaRowIndex?: number;
}

function DetailRow({
  row,
  renderDetailPanel,
  colSpan,
  dragging,
  dropSide,
  last,
  pinnedPosition,
  pinnedOffset,
  virtualIndex,
  measureRef,
  ariaRowIndex
}: DetailRowProps) {
  const { getStyles, cellRole } = useDataTableContext();
  const pinnedStyle
    = pinnedPosition === "top"
      ? { top: `${pinnedOffset ?? 0}px` }
      : pinnedPosition === "bottom"
        ? { bottom: `${pinnedOffset ?? 0}px` }
        : undefined;

  return (
    <MantineTable.Tr
      ref={measureRef}
      data-detail-row
      aria-rowindex={ariaRowIndex}
      data-dragging={dragging}
      data-drop-side={dropSide ?? undefined}
      data-index={virtualIndex}
      data-last={last || undefined}
      data-pinned-row={pinnedPosition}
      role="row"
      {...getStyles("row", { style: pinnedStyle })}
    >
      {/* Every full-width cell starts the row, so it draws no column border (`data-leading`).
          The inner box sticks to the scrollport's start edge and caps at `--ledger-viewport-width`
          so horizontal overflow neither clips the panel's trailing edge nor scrolls it out. */}
      <MantineTable.Td data-leading colSpan={colSpan} role={cellRole} {...getStyles("detailPanel")}>
        <div data-detail-content>{renderDetailPanel?.(row)}</div>
      </MantineTable.Td>
    </MantineTable.Tr>
  );
}

// ------------------------------------------------------------------------------------------------
// Loading rows
// ------------------------------------------------------------------------------------------------

function SkeletonRows({
  rowCount,
  cols,
  ariaRowIndexStart
}: {
  rowCount: number;
  /**
   * The rendered cols: a bar over each column, and the spacers and the filler as every row
   * draws them — empty, out of the accessibility tree.
   */
  cols: readonly RenderedCol[];
  ariaRowIndexStart?: number;
}) {
  const { getStyles, cellRole } = useDataTableContext();

  return (
    <>
      {Array.from({ length: rowCount }, (_, rowIndex) => (
        <MantineTable.Tr
          key={rowIndex}
          aria-rowindex={ariaRowIndexStart === undefined ? undefined : ariaRowIndexStart + rowIndex}
          data-last={rowIndex === rowCount - 1 || undefined}
          role="row"
          {...getStyles("row")}
        >
          {cols.map((col, colIndex) => col === "column"
            ? (
                <MantineTable.Td key={colIndex} data-leading={colIndex === 0 || undefined} role={cellRole} {...getStyles("cell")}>
                  {/* One line tall, like the text the row will hold: a bare 10px bar made every
                      skeleton row a line shorter than a data row, and the table jumped when the data
                      arrived. */}
                  <Skeleton height={10} my="calc((1lh - 10px) / 2)" radius="sm" />
                </MantineTable.Td>
              )
            : col === "spacer"
              ? <td key={colIndex} aria-hidden data-ledger-spacer />
              : <td key={colIndex} aria-hidden data-ledger-filler />)}
        </MantineTable.Tr>
      ))}
    </>
  );
}

function LoaderRow({ colSpan, ariaRowIndex }: { colSpan: number; ariaRowIndex?: number }) {
  const {
    getStyles,
    labels,
    cellRole
  } = useDataTableContext();

  return (
    <MantineTable.Tr aria-rowindex={ariaRowIndex} role="row" {...getStyles("loaderRow")}>
      <MantineTable.Td data-leading colSpan={colSpan} role={cellRole}>
        <div {...getStyles("loaderRowContent")}>
          {/* dots, not the oval arc: the arc's ink orbits its box, so at rest sizes it reads as
              misaligned against the text in any single frame; the dots' mass never moves. */}
          <Loader size="xs" type="dots" />
          <span>{labels.loadingMore}</span>
        </div>
      </MantineTable.Td>
    </MantineTable.Tr>
  );
}

function LoadMoreRetryRow({
  colSpan,
  ariaRowIndex,
  failure,
  held,
  retry,
  release
}: Omit<Extract<LoadMoreRow, { kind: "retry" }>, "kind"> & {
  colSpan: number;
  ariaRowIndex?: number;
}) {
  const {
    getStyles,
    labels,
    icons,
    cellRole
  } = useDataTableContext();
  const retryButton = useRef<HTMLButtonElement>(null);

  // The row goes as the page is answered; a retry holding the focus then would leave it to the
  // page's body, so the rows take it (`release`). Read in the cleanup, which runs before the row
  // leaves the document, while the retry still holds the focus it had.
  useLayoutEffect(() => {
    const button = retryButton.current;

    return () => {
      if (button && button.ownerDocument.activeElement === button) {
        release();
      }
    };
  }, [release]);

  return (
    <MantineTable.Tr
      aria-rowindex={ariaRowIndex}
      data-error={!held || undefined}
      data-pending={held || undefined}
      role="row"
      {...getStyles("loaderRow")}
    >
      {/* The live regions live on the message, never on the cell: a live role would replace
          `role="cell"` and leave the row with no cell in the accessibility tree. */}
      <MantineTable.Td data-leading colSpan={colSpan} role={cellRole}>
        <div {...getStyles("loaderRowContent")}>
          {/* A page asked for again is a status, said politely; a failure is an alert. The status
              stands from the row's first draw, so what it comes to say is announced — a polite
              region inserted already filled is not, reliably — and the alert is inserted with
              the failure, which is how an alert is announced. One box, one flex item. */}
          <span>
            <span role="status">{held && labels.loadingMore}</span>
            {!held && <span role="alert">{failure === true ? labels.loadMoreError : failure}</span>}
          </span>

          {retry && (
            // Held, never disabled: a disabled or removed button drops the focus to the page
            // (WAI-ARIA APG, "Persistence of focus"), which is why Mantine's `loading`, which
            // disables, is not used. `data-disabled` is Mantine's own unavailable look for a
            // button that stays focusable; a press while held asks nothing (`retry`). The turning
            // mark takes the label's colour, so the two dim together as that look dims the label.
            <Button
              ref={retryButton}
              {...getStyles("loaderRowRetry")}
              aria-busy={held || undefined}
              aria-disabled={held || undefined}
              color="gray"
              data-disabled={held || undefined}
              mih={MIN_TARGET_SIZE}
              size="compact-xs"
              variant="subtle"
              leftSection={held
                ? <Loader aria-hidden color="currentColor" size={14} />
                : <icons.retry size={14} />}
              onClick={retry}
            >
              {labels.retry}
            </Button>
          )}
        </div>
      </MantineTable.Td>
    </MantineTable.Tr>
  );
}

// ------------------------------------------------------------------------------------------------
// Body
// ------------------------------------------------------------------------------------------------

interface DisplayRowRenderOptions {
  displayIndex: number;
  pinnedPosition?: "top" | "bottom";
  pinnedOffset?: number;
  virtualIndex?: number;
  measureRef?: (element: Element | null) => void;
}

interface VirtualCenterRowsProps {
  centerDisplayRows: ReadonlyArray<DisplayRow<any>>;
  estimateHeight: number;
  overscan: number;
  initialScroll: ScrollSnapshotData | null;
  viewportRef: RefObject<HTMLDivElement | null>;
  hidden: boolean;
  onVirtualizerChange: (virtualizer: Virtualizer<HTMLDivElement, Element> | null) => void;
  renderDisplayRow: (displayRow: DisplayRow<any>, options: DisplayRowRenderOptions) => ReactNode;
}

/**
 * Owns TanStack Virtual for the center zone. Mounted only once `estimateSettled` is true, so a
 * CSS-variable `rowHeight` probe settles on commit 1 before `resolveInitialVirtualRestore` and
 * `useVirtualizer` run for the first time — preserving `initialScroll` offsets, measurements, and
 * unmeasured-row estimates without a spurious `measure()` pass, while still isolating scroll-tick
 * re-renders from the rest of `TableBody`.
 */
function VirtualCenterRows({
  centerDisplayRows,
  estimateHeight,
  overscan,
  initialScroll,
  viewportRef,
  hidden,
  onVirtualizerChange,
  renderDisplayRow
}: VirtualCenterRowsProps) {
  /**
   * `getItemKey` sits in virtual-core's `getMeasurementOptions` memo **by reference**, and that
   * memo feeds `getMeasurements`. A fresh closure per render therefore invalidates the whole
   * measurement pass, which then walks every item from index 0 — an O(rows) sweep on each of
   * the re-renders the virtualizer itself triggers while scrolling. It stays stable for as long
   * as the display rows do, which is exactly when the measurements are still valid.
   */
  const getItemKey = useCallback(
    (index: number) => centerDisplayRows[index]?.key ?? index,
    [centerDisplayRows]
  );
  const estimateSize = useCallback(() => estimateHeight, [estimateHeight]);
  const [initialRestore] = useState(() => resolveInitialVirtualRestore(
    initialScroll,
    centerDisplayRows.map(row => row.key),
    estimateHeight
  ));

  const virtualizer = useVirtualizer({
    count: centerDisplayRows.length,
    enabled: true,
    estimateSize,
    getItemKey,
    getScrollElement: () => viewportRef.current,
    ...initialRestore !== null && {
      initialMeasurementsCache: initialRestore.measurements,
      initialOffset: initialRestore.offset,
      ...initialRestore.rect !== undefined && { initialRect: initialRestore.rect }
    },
    measureElement: measureRow,
    overscan,
    // The upstream React 19 compatibility setting: with it on, a row measured as its ref
    // attaches (a scrollToIndex landing in unmeasured territory) has the virtualizer calling
    // flushSync inside React's commit — React noops it to a batched update and warns, so the
    // sync flush never actually happened on that path anyway.
    useFlushSync: false
  });

  // Layout effect so the parent's imperative handle sees the live virtualizer before any parent
  // `useLayoutEffect` runs on mount, and still sees it while a parent `useLayoutEffect` cleanup
  // captures a scroll snapshot on unmount.
  useLayoutEffect(() => {
    onVirtualizerChange(virtualizer);

    return () => onVirtualizerChange(null);
  }, [virtualizer, onVirtualizerChange]);

  // When `estimateHeight` changes after mount (e.g. `rowHeight`, a CSS variable switched by an
  // ancestor attribute such as `data-density`, or `size`), clear cached offscreen measurements so
  // unmounted rows adopt the new estimate and mounted rows re-measure.
  const previousEstimateRef = useRef(estimateHeight);

  useLayoutEffect(() => {
    if (previousEstimateRef.current === estimateHeight) {
      return;
    }

    previousEstimateRef.current = estimateHeight;
    virtualizer.measure();
  }, [estimateHeight, virtualizer]);

  if (hidden) {
    return null;
  }

  const items = virtualizer.getVirtualItems();
  const firstItem = items[0];
  const lastItem = items.at(-1);
  const topSpace = firstItem ? firstItem.start : 0;
  // A viewport with no height yet windows nothing, so the rows' estimated height has to stand
  // in for them: under a max height (`mah`) or an indefinite parent the table grows into the
  // space they claim and the window then fills it. Without the reservation the body would
  // measure empty, the viewport would never get a height, and the table would stay empty.
  const bottomSpace = lastItem ? virtualizer.getTotalSize() - lastItem.end : virtualizer.getTotalSize();

  return (
    <>
      {topSpace > 0 && <tr aria-hidden data-ledger-spacer style={{ height: topSpace }} />}

      {items.map(item => {
        const displayRow = centerDisplayRows[item.index];

        return displayRow
          ? renderDisplayRow(displayRow, {
              displayIndex: item.index,
              virtualIndex: item.index,
              measureRef: virtualizer.measureElement
            })
          : null;
      })}

      {bottomSpace > 0 && <tr aria-hidden data-ledger-spacer style={{ height: bottomSpace }} />}
    </>
  );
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
  viewportRef: RefObject<HTMLDivElement | null>;
  loading: boolean;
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
   * What the rows are named by, for their drag handles — `null` while rows cannot be dragged.
   */
  rowNaming: RowNaming<any> | null;
  renderFullWidthRow?: (row: Row<any>) => ReactNode | null | undefined;
  skeletonRowCount: number;
  onVirtualizerChange: (virtualizer: Virtualizer<HTMLDivElement, Element> | null) => void;
}

export function TableBody({
  table,
  virtualization,
  initialScroll,
  columnWindow,
  filler,
  viewportRef,
  loading,
  loadMoreRow,
  reorderSource,
  reorderTarget,
  rowNaming,
  renderFullWidthRow,
  skeletonRowCount,
  onVirtualizerChange
}: TableBodyProps) {
  const {
    getStyles,
    withColumnHeaders,
    isTree
  } = useDataTableContext();
  const ledger = table.options.meta?.ledger;

  const withDetailPanels = Boolean(ledger?.renderDetailPanel);
  const spanningDeclared = useMemo(() => hasSpanningColumns(ledger?.columns), [ledger?.columns]);
  const spanningActive
    = spanningDeclared
      && virtualization === null
      && columnWindow === null
      && !withDetailPanels
      && table.options.enableCellSpanning !== false;

  if (spanningDeclared && virtualization !== null) {
    warnOnce(
      "spanning-virtualized",
      "spanRows/spanColumns are ignored while virtualizedRows — a merged cell breaks the one-<tr>-per-virtual-item invariant."
    );
  }

  if (spanningDeclared && columnWindow !== null) {
    warnOnce(
      "spanning-virtualized-columns",
      "spanRows/spanColumns are ignored while virtualizedColumns — a merged cell would reach across the windowed colgroup."
    );
  }

  if (spanningDeclared && withDetailPanels) {
    // Spans are computed over data rows only, but a detail panel inserts a synthetic <tr>
    // between them: an unmodified rowSpan would reach across the panel while the covered cell
    // below it is still dropped, tearing the column structure apart.
    warnOnce(
      "spanning-detail-panel",
      "spanRows/spanColumns are ignored while renderDetailPanel is set — a detail row lands inside the span a merged cell would reach across."
    );
  }

  const rowPinningActive = table.options.enableRowPinning === true;
  // A fresh `[]` per render would defeat the memos below; the empty zone is one stable array.
  const topRows = rowPinningActive ? table.getTopRows() : NO_ROWS;
  const bottomRows = rowPinningActive ? table.getBottomRows() : NO_ROWS;
  const centerRows = rowPinningActive ? table.getCenterRows() : table.getRowModel().rows;

  // Every zone uses the same synthesis: an expanded pinned row owns a detail item just like a
  // center row, and the sticky offset engine measures both items independently. Memoized because
  // the virtualizer re-renders this component on every scroll range change: rebuilding the
  // display rows there would make each scroll step O(rows) in a table sized for virtualization.
  // The row arrays are a sufficient key even though the synthesis reads `row.getIsExpanded()`:
  // v9's expanded row model returns the pre-expanded array while nothing is expanded and a
  // freshly built one as soon as something is, so every `expanded` transition changes identity.
  const topDisplayRows = useMemo(() => buildDisplayRows(topRows, withDetailPanels), [topRows, withDetailPanels]);
  const centerDisplayRows = useMemo(() => buildDisplayRows(centerRows, withDetailPanels), [centerRows, withDetailPanels]);
  const bottomDisplayRows = useMemo(() => buildDisplayRows(bottomRows, withDetailPanels), [bottomRows, withDetailPanels]);
  const pinnedRowOffsets = usePinnedRowOffsets(topDisplayRows.length, bottomDisplayRows.length);

  /* aria-rowindex numbers header rows first (docs/virtualization.md) — none when they are off. */
  const headerRowCount = withColumnHeaders ? table.getHeaderGroups().length : 0;

  const virtualEnabled = virtualization !== null;
  // Mount-only guard: if the table mounted with no center rows, rows arriving later must never
  // retroactively jump to `initialScroll` even if `VirtualCenterRows` waits a commit for the probe.
  const [mountedWithCenterRows] = useState(() => centerDisplayRows.length > 0);
  const effectiveInitialScroll = mountedWithCenterRows ? initialScroll : null;

  // What each rendered col holds; a full-width cell (detail panel, loader) spans them all, spacer
  // cols and the filler col included.
  const cols = renderedCols(
    columnWindow,
    table.getVisibleLeafColumns().length,
    table.getEndVisibleLeafColumns().length,
    filler
  );
  const fullWidthColSpan = cols.length;
  const totalDisplayRowCount = topDisplayRows.length + centerDisplayRows.length + bottomDisplayRows.length;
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
  const getRowTreeMeta = ledger?.expansionConfig.getRowTreeMeta;
  const treePositions = useMemo(
    () => isTree
      ? computeTreePositions(rowPinningActive ? [...topRows, ...centerRows, ...bottomRows] : centerRows, getRowTreeMeta)
      : null,
    [isTree, rowPinningActive, topRows, centerRows, bottomRows, getRowTreeMeta]
  );
  const renderVersion = useMemo(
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

  const showSkeleton = loading && totalDisplayRowCount === 0;

  /* Memo-busting signatures: rows re-render when pinning or the visible column set changes. */
  const pinning = table.atoms.columnPinning.get();
  const pinKey = JSON.stringify([pinning.start, pinning.end]);
  const columnsKey = JSON.stringify([
    table.getVisibleLeafColumns().map(column => column.id),
    columnWindow === null ? null : [columnWindow.start, columnWindow.end]
  ]);
  const editingCell = ledger?.editing.cell ?? null;
  const editingRowId = ledger?.editing.mode === "row" ? ledger.editing.row.id : null;
  const activeRowId = ledger?.activeRow.enabled ? ledger.activeRow.id : null;

  // The body's bottom edge (docs/styling.md#borders): the last display row across the three
  // zones — or nothing, when a loader or load-more-error row trails the data and is last itself.
  const trailingRowCount = loadMoreRow ? 1 : 0;

  const zoneRows = {
    top: topDisplayRows,
    center: centerDisplayRows,
    bottom: bottomDisplayRows
  };

  const rowsBelowOf = (zone: "top" | "center" | "bottom", displayIndex: number): number => {
    const laterZones = zone === "top"
      ? centerDisplayRows.length + bottomDisplayRows.length
      : zone === "center" ? bottomDisplayRows.length : 0;
    return zoneRows[zone].length - 1 - displayIndex + laterZones + trailingRowCount;
  };

  const renderDisplayRow = (
    displayRow: DisplayRow<any>,
    options: DisplayRowRenderOptions
  ): ReactNode => {
    const zoneStart
      = options.pinnedPosition === "top"
        ? headerRowCount
        : options.pinnedPosition === "bottom"
          ? headerRowCount + topDisplayRows.length + centerDisplayRows.length
          : headerRowCount + topDisplayRows.length;
    const ariaRowIndex = virtualEnabled ? zoneStart + options.displayIndex + 1 : undefined;
    const rowsBelow = rowsBelowOf(options.pinnedPosition ?? "center", options.displayIndex);
    const last = rowsBelow === 0;

    if (displayRow.kind === "detail") {
      return (
        <DetailRow
          key={displayRow.key}
          ariaRowIndex={ariaRowIndex}
          colSpan={fullWidthColSpan}
          dragging={liftedBy(reorderSource, displayRow.row.id)}
          last={last}
          measureRef={options.measureRef}
          pinnedOffset={options.pinnedOffset}
          pinnedPosition={options.pinnedPosition}
          renderDetailPanel={ledger?.renderDetailPanel}
          row={displayRow.row}
          virtualIndex={options.virtualIndex}
          // "After" an expanded row means after the pair — the panel travels with its row, so
          // the panel's bottom edge is where that indicator draws (docs/rows.md#row-ordering).
          dropSide={reorderTarget !== null && reorderTarget.rowId === displayRow.row.id && reorderTarget.side === "after"
            ? "after"
            : null}
        />
      );
    }

    const { row, dataIndex } = displayRow;
    const dropSide
      = reorderTarget !== null
        && reorderTarget.rowId === row.id
        && !(reorderTarget.side === "after" && withDetailPanels && row.getIsExpanded())
        ? reorderTarget.side
        : null;
    const spanKey = spanningActive
      ? row.getVisibleCells()
          .map(cell => cell.getIsCovered() ? "x" : `${cell.getRowSpan()}:${cell.getColSpan()}`)
          .join(" ")
      : "";
    const treeMeta = treePositions?.get(row.id);
    const fullWidthContent = renderFullWidthRow?.(row) ?? null;
    // The row's place among the rows on screen, pinned ones first — what a nameless row is called by.
    const rowsBefore = options.pinnedPosition === "top"
      ? 0
      : options.pinnedPosition === "bottom" ? topRows.length + centerRows.length : topRows.length;

    return (
      <DataRow
        key={displayRow.key}
        activatable={ledger?.activeRow.canActivate(row) ?? true}
        active={activeRowId === row.id}
        ariaRowIndex={ariaRowIndex}
        canExpand={row.getCanExpand()}
        columnsKey={columnsKey}
        columnWindow={columnWindow}
        dataIndex={options.pinnedPosition ? -1 : dataIndex}
        depth={row.depth}
        dragging={liftedBy(reorderSource, row.id)}
        dropSide={dropSide}
        editingRow={editingRowId === row.id && (ledger?.editing.row.active(row.id) ?? false)}
        expanded={row.getIsExpanded()}
        filler={filler}
        fullWidthColSpan={fullWidthColSpan}
        fullWidthContent={fullWidthContent}
        last={last}
        measureRef={options.measureRef}
        name={rowNaming === null ? undefined : nameRow(row, rowsBefore + dataIndex, rowNaming)}
        pinKey={pinKey}
        pinnedOffset={options.pinnedOffset}
        pinnedPosition={options.pinnedPosition}
        renderVersion={renderVersion}
        row={row}
        rowLoading={ledger?.expansionConfig.getRowLoading?.(row) ?? false}
        rowsBelow={spanningActive ? rowsBelow : undefined}
        selected={row.getIsSelected()}
        spanKey={spanKey}
        spanning={spanningActive}
        treeLevel={treeMeta?.level}
        treePosInSet={treeMeta?.posInSet}
        treeSetSize={treeMeta?.setSize}
        virtualIndex={options.virtualIndex}
        editingColumnId={editingCell?.rowId === row.id && (ledger?.editing.active(row.id, editingCell.columnId) ?? false)
          ? editingCell.columnId
          : null}
      />
    );
  };

  return (
    <MantineTable.Tbody {...getStyles("tbody")}>
      {showSkeleton
        ? (
            <SkeletonRows
              ariaRowIndexStart={virtualEnabled ? headerRowCount + 1 : undefined}
              cols={cols}
              rowCount={skeletonRowCount}
            />
          )
        : topDisplayRows.map((displayRow, displayIndex) => renderDisplayRow(displayRow, {
            displayIndex,
            measureRef: pinnedRowOffsets.registerTopRow(displayIndex),
            pinnedOffset: pinnedRowOffsets.offsets.top[displayIndex],
            pinnedPosition: "top"
          }))}

      {virtualEnabled
        ? virtualization.estimateSettled && (
          <VirtualCenterRows
            centerDisplayRows={centerDisplayRows}
            estimateHeight={virtualization.estimateHeight}
            hidden={showSkeleton}
            initialScroll={effectiveInitialScroll}
            overscan={virtualization.overscan}
            renderDisplayRow={renderDisplayRow}
            viewportRef={viewportRef}
            onVirtualizerChange={onVirtualizerChange}
          />
        )
        : !showSkeleton && centerDisplayRows.map((displayRow, displayIndex) => renderDisplayRow(displayRow, { displayIndex }))}

      {!showSkeleton && bottomDisplayRows.map((displayRow, displayIndex) => renderDisplayRow(displayRow, {
        displayIndex,
        measureRef: pinnedRowOffsets.registerBottomRow(displayIndex),
        pinnedOffset: pinnedRowOffsets.offsets.bottom[displayIndex],
        pinnedPosition: "bottom"
      }))}

      {!showSkeleton && (loadMoreRow?.kind === "retry"
        ? (
            <LoadMoreRetryRow
              ariaRowIndex={virtualEnabled ? headerRowCount + totalDisplayRowCount + 1 : undefined}
              colSpan={fullWidthColSpan}
              failure={loadMoreRow.failure}
              held={loadMoreRow.held}
              release={loadMoreRow.release}
              retry={loadMoreRow.retry}
            />
          )
        : loadMoreRow?.kind === "loading" && (
          <LoaderRow
            ariaRowIndex={virtualEnabled ? headerRowCount + totalDisplayRowCount + 1 : undefined}
            colSpan={fullWidthColSpan}
          />
        ))}
    </MantineTable.Tbody>
  );
}
