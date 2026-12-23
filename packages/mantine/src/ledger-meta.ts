/**
 * `meta.ledger` — the ledger-private state carried on TanStack's sanctioned extension point
 * (docs/state.md): `LedgerMeta`, and the editing controller the render layer drives through it
 * with the editors that register with that controller. `types.ts` merges it into TanStack's
 * `TableMeta`, where every consumer's types reach it.
 */
import type { ColumnFiltersState, RowData } from "@tanstack/react-table";
import type { ReactNode } from "react";

import type { ReleasedColumns } from "./released-columns";
import type { ColumnDef, DataTableEditCommit, DataTableEditingCell, DataTableEditMode, DataTableEditTrigger, DataTableExpanderPlacement, DataTableRowEditCommit, DataTableRowReorder, DataTableTreeRowDrop, DataTableTreeRowMeta, Row } from "./types";

/**
 * What a mounted cell-mode editor hands the controller. Only what is genuinely per-instance: the
 * editor holds no state of its own, so everything it shows it reads back from the session.
 */
export interface LedgerCellEditor {
  /**
   * Something the editor shows has changed in the session — draw again.
   */
  redraw: () => void;
}

/**
 * What a mounted row-mode editor hands the controller. Only what is genuinely per-instance: the
 * editor holds no state of its own, so everything else it shows it reads back from the session.
 */
export interface LedgerRowEditor {
  focus: () => void;
  /**
   * Something the editor shows has changed in the session — draw again.
   */
  redraw: () => void;
}

export interface LedgerRowEditingController {
  id: string | null;
  /**
   * Whether this row has a live editing session. The slice naming a row is not enough — its gate
   * may have shut while the application declined to close it — and the render layer asks this
   * before putting an interactive editor on screen.
   */
  active: (rowId: string) => boolean;
  /**
   * Starts editing the row; an already-editing other row is committed first (commit, never
   * discard), and the start only proceeds if that commit succeeds. `focusColumnId` marks
   * which cell's editor autofocuses.
   */
  start: (rowId: string, options?: { focusColumnId?: string }) => void;
  /**
   * Commits (default) or cancels the whole row atomically. Imperative: use `commit` when the
   * answer matters.
   */
  stop: (options?: { commit?: boolean }) => void;
  /**
   * Commits the whole row and reports whether it went through — validation and the application's
   * handler both. What an editor renderer's `commit` returns (docs/editing.md#editors).
   */
  commit: () => boolean | Promise<boolean>;
  /**
   * Whether this column's editor should autofocus for the current session.
   */
  shouldFocus: (columnId: string) => boolean;
  /**
   * The row's editing store. It outlives editor unmounts, so a virtualized editing row that
   * scrolls out and back keeps what was typed into it, and it is addressed by row: an editor
   * names the row it belongs to rather than trusting the controller's idea of which row is
   * current, so two rows' editors mounted at once during a switch cannot read each other's
   * values.
   */
  drafts: {
    /**
     * Whether a write for this row is still out. Editors disable themselves on it.
     */
    pending: (rowId: string) => boolean;
    /**
     * The message this column is carrying, if any: a `validate` rejection on that column, or a
     * row-level failure, which lands on the row's first editable column.
     */
    error: (rowId: string, columnId: string) => string | null;
    /**
     * What the editor should show: the pending value if there is one, else what this session has
     * already written, else `source` — the cell's own value, supplied by the render doing the
     * drawing. That render is the authority on what it is drawing; the event-time paths resolve
     * their own values from the committed snapshot instead (docs/architecture.md).
     */
    read: (rowId: string, columnId: string, source: unknown) => unknown;
    write: (rowId: string, columnId: string, value: unknown) => void;
  };
  register: (columnId: string, editor: LedgerRowEditor) => () => void;
}

export interface LedgerEditingController {
  mode: DataTableEditMode;
  cell: DataTableEditingCell | null;
  /**
   * Whether this cell has a live editing session. The slice naming a cell is not enough — its
   * gate may have shut while the application declined to close it — and the render layer asks
   * this before putting an interactive editor on screen.
   */
  active: (rowId: string, columnId: string) => boolean;
  start: (cell: DataTableEditingCell) => void;
  /**
   * Commits (default) or discards what the session holds. A successful commit asks for the slice
   * to close; a failure keeps the session. Imperative — use `commit` when the answer matters.
   */
  stop: (options?: { commit?: boolean }) => void;
  /**
   * Clears the slice directly.
   */
  clear: () => void;
  /**
   * Commits or discards what the session holds. The editors call these for Enter and Escape; the
   * logic itself belongs to the session, because an editor can be unmounted at any moment.
   */
  commit: () => boolean | Promise<boolean>;
  cancel: () => void;
  /**
   * Commits and moves to the row's next (or previous) editable cell — Tab and Shift+Tab. The
   * session answers it, because where the caret goes next depends on the row as the render that
   * reached the screen had it, and an editor could only ask the shared core.
   */
  moveTo: (backwards: boolean) => void;
  /**
   * The cell session's editing store, addressed by cell for the same reason row mode's is
   * addressed by row: two editors for one cell can exist at once while React reconciles a
   * remount, and a settled write must not act on the instance that replaced the one that sent it.
   */
  drafts: {
    pending: (rowId: string, columnId: string) => boolean;
    error: (rowId: string, columnId: string) => string | null;
    /**
     * What the editor should show: the pending value if there is one, else what this session has
     * already written, else `source` — the cell's own value, supplied by the render doing the
     * drawing. That render is the authority on what it is drawing; the event-time paths resolve
     * their own values from the committed snapshot instead (docs/architecture.md).
     */
    read: (rowId: string, columnId: string, source: unknown) => unknown;
    write: (rowId: string, columnId: string, value: unknown) => void;
  };
  /**
   * A mounted editor registers while it is on screen; its departure arms the unmount commit.
   */
  register: (rowId: string, columnId: string, editor: LedgerCellEditor) => () => void;
  /**
   * Where F2 enters a row: its first editable cell in display order, as the render that reached
   * the screen had it — the order, the gate and each column's editing kind all come from there
   * rather than from the shared core, which carries whatever render pass ran last, committed or
   * not (docs/architecture.md). `skipInstant` is the mode: cell mode has no editor to open on an
   * instant column, row mode does.
   */
  firstEditable: (rowId: string, skipInstant: boolean) => string | null;
  /**
   * The instant-apply controls' transient edits. Not a session: a change *is* the commit, so
   * there is nothing to open or close — but the write still out, the failure it came back with
   * and the value the application now holds all outlive the control that sent them, and any
   * number of cells can have one at once (docs/editing.md).
   */
  instant: LedgerInstantEditingController;
  /**
   * Row-mode surface; inert while `mode` is `"cell"`.
   */
  row: LedgerRowEditingController;
}

export interface LedgerInstantEditingController {
  /**
   * What the control shows: the value this cell has written while the data has not moved past
   * it, else the data's own.
   */
  value: (rowId: string, columnId: string, source: unknown) => unknown;
  pending: (rowId: string, columnId: string) => boolean;
  error: (rowId: string, columnId: string) => string | null;
  /**
   * Commits one value in one act, against what the application last knew the cell to hold.
   * Addressed, not handed a `Cell`: the cell would carry the shared core with it, and everything
   * this decides with comes from the render that reached the screen.
   */
  commit: (rowId: string, columnId: string, value: unknown) => boolean | Promise<boolean>;
  register: (rowId: string, columnId: string, editor: LedgerCellEditor) => () => void;
}

export interface LedgerMeta<TData extends RowData> {
  /**
   * The stable processed column definitions — the render layer's memo token. TanStack v9
   * re-resolves `table.options` on every state tick, so `options.columns` identity is not a
   * "definitions changed" signal anymore; this reference is.
   */
  columns: Array<ColumnDef<TData, any>>;
  editing: LedgerEditingController;
  filtering: {
    subscribeColumnFilters: (listener: (value: ColumnFiltersState) => void) => () => void;
    subscribeGlobalFilter: (listener: (value: string) => void) => () => void;
  };
  /**
   * The pinned columns the table on screen has no room to hold (docs/pinning.md#room-for-what-scrolls),
   * for what stands outside it, as the columns panel does.
   */
  releasedColumns: ReleasedColumns;
  editTrigger: DataTableEditTrigger;
  enableEditing: boolean;
  onEditCommit?: (change: DataTableEditCommit<TData>) => void | Promise<void>;
  onRowEditCommit?: (change: DataTableRowEditCommit<TData>) => void | Promise<void>;
  renderDetailPanel?: (row: Row<TData>) => ReactNode;
  /**
   * Expansion chrome configuration shared by tree rows and detail panels.
   */
  expansionConfig: {
    placement: DataTableExpanderPlacement;
    enableExpandAll: boolean;
    getRowLoading?: (row: Row<TData>) => boolean;
    getRowTreeMeta?: (row: Row<TData>) => DataTableTreeRowMeta | undefined;
  };
  /**
   * Header checkbox scope: current page when paginated, all filtered rows otherwise (docs/selection.md).
   */
  selectAllScope: "page" | "all";
  /**
   * Human-readable label for a row in screen-reader announcements and on its drag handle
   * (`UseDataTableOptions.getRowLabel`).
   */
  getRowLabel?: (row: Row<TData>) => string;
  /**
   * The active-row slice (docs/rows.md): a single keyboard-reachable current row.
   */
  activeRow: {
    enabled: boolean;
    id: string | null;
    set: (id: string | null) => void;
    /**
     * Whether a row can be the current row, and so be activated: `enableActiveRow`'s predicate,
     * or every row.
     */
    canActivate: (row: Row<TData>) => boolean;
  };
  /**
   * Header drag-reorder affordance (ledger-owned; TanStack has state but no switch).
   */
  enableColumnOrdering: boolean;
  /**
   * Row drag reordering (docs/rows.md#row-ordering). `enabled` is the static gate — switch on,
   * handler present, flat data — and decides the handle column; `orderable` is the live one —
   * false while sorting, a filter, a search or grouping controls the visible order, which is
   * when the handles disable.
   */
  rowOrdering: {
    enabled: boolean;
    mode: "flat" | "tree";
    orderable: boolean;
    canDragRow: (row: Row<TData>) => boolean;
    onRowReorder?: (reorder: DataTableRowReorder<TData>) => void;
    onTreeRowDrop?: (drop: DataTableTreeRowDrop<TData>) => void;
    canDropTreeRow?: (drop: DataTableTreeRowDrop<TData>) => boolean;
    enableTreeSiblingOrdering: boolean;
    enableTreeRootDrop: boolean;
  };
  /**
   * Pagination master switch (ledger-owned; TanStack expresses it via row-model inclusion).
   */
  enablePagination: boolean;
  /**
   * Resize affordance switch (ledger-owned; the TanStack option belongs to the unregistered
   * `columnResizingFeature`).
   */
  enableColumnResizing: boolean;
}
