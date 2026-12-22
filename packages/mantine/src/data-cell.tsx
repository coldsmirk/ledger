import type { MouseEvent, ReactNode } from "react";

import type { Cell, DataTableInstantEditRenderer } from "./types";

/**
 * A data row's cell: the column's value, or what stands in its place — a group's head, an
 * aggregate, an instant control or an open editor — with the row's tree indent before the first.
 */
import { ActionIcon, Loader, Table as MantineTable } from "@mantine/core";
import { flexRender } from "@tanstack/react-table";
import { use, useLayoutEffect, useReducer } from "react";

import { columnHeaderText, EXPANDER_COLUMN_ID, isInternalColumn, ROW_DRAG_COLUMN_ID, SELECTION_COLUMN_ID } from "./build-columns";
import { canEditCell, CellEditor, RowCellEditor } from "./cell-editor";
import { useDataTableContext } from "./context";
import { cellValue, normalizeEdit } from "./edit-meta";
import { mergeElementProps, resolveElementProps } from "./element-props";
import { ExpanderCell } from "./expander";
import { pinnedCellStyle, pinnedEdge } from "./pinning";
import { RowNameContext } from "./row-name";
import { SIZES } from "./size";
import { syncTruncationTitle } from "./truncate";
import { useEventCallback } from "./utils";

export const TREE_INDENT_PX = 20;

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
  const name = use(RowNameContext);
  const { row } = cell;
  const expandedGroup = row.getIsExpanded();
  const canExpandGroup = row.getCanExpand();

  return (
    <span data-group-cell>
      <ActionIcon
        aria-expanded={expandedGroup}
        aria-label={expandedGroup ? labels.collapseRow(name) : labels.expandRow(name)}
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

/**
 * What a cell is in the render that draws it: what it holds, and which editor, if any, it hosts.
 */
interface CellKind {
  grouped: boolean;
  aggregated: boolean;
  /**
   * Nothing to show: TanStack's placeholder (a grouped column's cell in a row of its group), or a
   * group row's data cell with no aggregate.
   */
  empty: boolean;
  /**
   * No editor is open in the cell, and its gate would let one open.
   */
  editable: boolean;
  cellEditorActive: boolean;
  rowEditorActive: boolean;
  /**
   * The column's instant control, where its `meta.edit` declares one.
   */
  instantRender: DataTableInstantEditRenderer<any, unknown> | null;
}

function readCellKind(cell: Cell<any, unknown>, editing: boolean, rowEditing: boolean): CellKind {
  const { column, row } = cell;
  const grouped = cell.getIsGrouped();
  // A group row is not a data row: it holds its grouping cell and the aggregates of the columns
  // that have one. Every other data cell in it is empty — the column's leaf renderer would draw a
  // value the group does not have (an empty badge, a "NaN") — and none is editable (edit-meta.ts).
  const groupRow = row.getIsGrouped();
  // getIsAggregated() is true for ANY row with subRows — a grouping concept that leaks into
  // trees (getSubRows) and would swallow the expander button and the author's cell renderer
  // on every parent row. Aggregated rendering only exists on real grouping rows.
  const aggregated = cell.getIsAggregated() && groupRow;
  const empty = cell.getIsPlaceholder() || (groupRow && !grouped && !aggregated && !isInternalColumn(column.id));
  // The gate, asked in the render that has to answer it. Ending a session whose eligibility is
  // gone is a side effect, so reconciliation runs after the paint — but whether an editor is on
  // the screen is this render's own question, and this render already knows the gate is shut. Ask
  // it later and the commit that shuts the gate still paints a live editor for one frame, which
  // is a frame the user can type into.
  const gateOpen = !empty && canEditCell(cell, row);
  const normalizedEdit = normalizeEdit(column.columnDef.meta?.edit);

  return {
    aggregated,
    // `editing` / `rowEditing` are the other half: they already mean a live *session*, not merely
    // a slice that names this target — a gate that shut ends the session even when a controlled
    // application declines to close it, and neither editor may become interactive again if that
    // gate reopens (docs/architecture.md).
    cellEditorActive: editing && gateOpen,
    editable: !editing && gateOpen,
    empty,
    grouped,
    instantRender: normalizedEdit?.kind === "instant" ? normalizedEdit.render : null,
    rowEditorActive: rowEditing && gateOpen
  };
}

function cellContent(cell: Cell<any, unknown>, kind: CellKind, editMode: "cell" | "row"): ReactNode {
  const { column } = cell;

  if (kind.grouped) {
    return <GroupCell cell={cell} />;
  }

  if (kind.aggregated) {
    // Never undefined: TanStack's aggregation feature defaults every column's `aggregatedCell` to
    // the aggregate as text.
    return flexRender(column.columnDef.aggregatedCell, cell.getContext());
  }

  if (kind.empty) {
    return null;
  }

  if (kind.cellEditorActive) {
    return <CellEditor cell={cell} />;
  }

  if (kind.rowEditorActive) {
    return <RowCellEditor cell={cell} />;
  }

  if (kind.editable && kind.instantRender && editMode === "cell") {
    return <InstantCell cell={cell} render={kind.instantRender} />;
  }

  const content = flexRender(column.columnDef.cell, cell.getContext());

  return column.columnDef.meta?.truncate
    ? <span data-truncate onPointerEnter={syncTruncationTitle}>{content}</span>
    : content;
}

/**
 * Where a row stands in its tree, as its first data cell draws it.
 */
interface TreePlace {
  depth: number;
  canExpand: boolean;
  rowLoading: boolean;
}

/**
 * The first data cell's content set in its row's tree: indented by depth, after the inline
 * expander — or the space one would take — where the expander stands inline.
 */
function inTree(content: ReactNode, cell: Cell<any, unknown>, place: TreePlace): ReactNode {
  const { table } = cell.getContext();
  const ledger = table.options.meta?.ledger;
  const inlineExpander = ledger?.expansionConfig.placement === "inline"
    && Boolean(table.options.getSubRows || ledger.renderDetailPanel);

  if (inlineExpander && !cell.row.getIsGrouped()) {
    return (
      <div data-tree-cell style={place.depth > 0 ? { paddingInlineStart: place.depth * TREE_INDENT_PX } : undefined}>
        {place.canExpand
          ? <ExpanderCell loading={place.rowLoading} row={cell.row} />
          : <span aria-hidden data-expander-spacer />}

        <div data-tree-cell-content>{content}</div>
      </div>
    );
  }

  return place.depth > 0 ? <div style={{ paddingInlineStart: place.depth * TREE_INDENT_PX }}>{content}</div> : content;
}

function cellSelector(columnId: string): "selectionCell" | "expanderCell" | "rowDragCell" | "cell" {
  switch (columnId) {
    case SELECTION_COLUMN_ID: {
      return "selectionCell";
    }

    case EXPANDER_COLUMN_ID: {
      return "expanderCell";
    }

    case ROW_DRAG_COLUMN_ID: {
      return "rowDragCell";
    }

    default: {
      return "cell";
    }
  }
}

export function DataCell({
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
  const kind = readCellKind(cell, editing, rowEditing);
  const content = cellContent(cell, kind, editMode);

  const startEditing
    = kind.editable && !kind.rowEditorActive && (editMode === "row" || !kind.instantRender) && ledger
      ? (event: MouseEvent) => {
          event.stopPropagation();

          if (editMode === "row") {
            ledger.editing.row.start(row.id, { focusColumnId: column.id });
          } else {
            ledger.editing.start({ rowId: row.id, columnId: column.id });
          }
        }
      : undefined;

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
  const owned = mergeElementProps(getStyles(cellSelector(column.id), { style: pinnedCellStyle(column) }), {
    "aria-colindex": ariaColIndex,
    "aria-colspan": colSpan > 1 ? colSpan : undefined,
    "aria-rowspan": rowSpan > 1 ? rowSpan : undefined,
    colSpan: colSpan > 1 ? colSpan : undefined,
    "data-align": meta?.align,
    "data-editable": kind.editable || undefined,
    "data-editing": kind.cellEditorActive || kind.rowEditorActive || undefined,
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
      {isFirstDataCell
        ? inTree(content, cell, {
            canExpand,
            depth,
            rowLoading
          })
        : content}
    </MantineTable.Td>
  );
}
