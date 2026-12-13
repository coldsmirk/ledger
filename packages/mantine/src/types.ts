/**
 * The public type surface (docs/api.md), plus the declaration merging that gives every
 * consumer typed `meta` on TanStack's `ColumnDef` and the `meta.ledger` extension point
 * (docs/state.md) without importing anything extra.
 *
 * TanStack v9 threads a `TFeatures` generic through every type; ledger pre-binds it to the
 * canonical `LedgerFeatures` set here, so the re-exported types keep their v8 arity
 * (`ColumnDef<TData, TValue>`, `Row<TData>`, …) — the feature set is an implementation
 * detail of the package, never a parameter consumers manage.
 */
import type { ComboboxData, MantineBreakpoint, MantineSize, TableTdProps, TableThProps } from "@mantine/core";
import type {
  CellData,
  ColumnFiltersState,
  ColumnOrderState,
  ColumnPinningState,
  ColumnSizingState,
  ColumnVisibilityState,
  ExpandedState,
  FilterFn,
  FilterFnOption,
  GroupingState,
  PaginationState,
  ReactTable,
  RowData,
  RowPinningState,
  RowSelectionState,
  SortingState,
  TableFeatures,
  Cell as TanStackCell,
  Column as TanStackColumn,
  ColumnDef as TanStackColumnDef,
  Header as TanStackHeader,
  HeaderGroup as TanStackHeaderGroup,
  Row as TanStackRow,
  TableOptions as TanStackTableOptions
} from "@tanstack/react-table";
import type { ReactNode } from "react";

import type { DataTableElementProps } from "./element-props";
import type { LedgerFeatures } from "./ledger-features";
import type { DataTableScrollSnapshot } from "./scroll-snapshot";

/**
 * TanStack's table instance (the enriched React shape: `state`, `Subscribe`, `FlexRender`),
 * feature-bound and renamed so it never collides with Mantine's `Table` in consumer imports.
 */
export type TableInstance<TData extends RowData> = ReactTable<LedgerFeatures, TData>;

// Feature-bound aliases for the TanStack object types ledger re-exports (docs/api.md). The
// `enableResizing` and `enableOrdering` knobs are re-attached to `ColumnDef` by hand: ledger owns
// both interactions, so TanStack's `columnResizingFeature` is deliberately unregistered and
// TanStack has no per-column ordering switch of its own.
export type ColumnDef<TData extends RowData, TValue extends CellData = CellData>
  = TanStackColumnDef<LedgerFeatures, TData, TValue> & {
    enableResizing?: boolean;
    enableOrdering?: boolean;
  };
export type Column<TData extends RowData, TValue extends CellData = CellData>
  = TanStackColumn<LedgerFeatures, TData, TValue>;
export type Row<TData extends RowData> = TanStackRow<LedgerFeatures, TData>;
export type Cell<TData extends RowData, TValue extends CellData = CellData>
  = TanStackCell<LedgerFeatures, TData, TValue>;
/**
 * The subject of `meta.headerCellProps` / `meta.footerCellProps`, so it is re-exported too.
 */
export type Header<TData extends RowData, TValue extends CellData = CellData>
  = TanStackHeader<LedgerFeatures, TData, TValue>;
export type HeaderGroup<TData extends RowData> = TanStackHeaderGroup<LedgerFeatures, TData>;

// ------------------------------------------------------------------------------------------------
// Filtering
// ----------------------------------------------------------------------------------------------

export type DataTableFilterVariant = "text" | "select" | "multi-select" | "range" | "date-range";

/**
 * Per-variant configuration, discriminated by `variant`: each member carries exactly the keys its
 * control reads. A union rather than one optional-everything object because the alternative type-
 * checks configurations the renderer then ignores — `{ variant: "text", options }` has nowhere to
 * put the options, and `{ variant: "range", placeholder }` no input to put one on (the bounds
 * carry `filterRangeMin` / `filterRangeMax` instead).
 */
export type DataTableFilterConfig
  = | { variant: "text"; placeholder?: string }
    | {
      variant: "select" | "multi-select";
      /**
       * Omitted in client mode → derived from faceted values; server mode requires it.
       */
      options?: ComboboxData;
      placeholder?: string;
    }
    | { variant: "range" | "date-range" };

// ------------------------------------------------------------------------------------------------
// Inline editing
// ----------------------------------------------------------------------------------------------

/**
 * Renders a session editor into an editing cell. The host owns the session around it — the
 * draft, the keyboard map, blur commit, pending state, and the whole lifecycle — the renderer
 * only supplies the control (docs/editing.md#editors). The shipped `textEditor` / `numberEditor`
 * / `selectEditor` helpers are renderers of exactly this shape.
 */
export type DataTableEditRenderer<TData extends RowData, TValue>
  = (ctx: DataTableEditContext<TData, TValue>) => ReactNode;

/**
 * Renders an instant-apply control living in the cell itself — no session and no trigger: each
 * change the control reports through `ctx.commit(value)` is one commit
 * (docs/editing.md#instant-editing). The shipped `checkboxEditor` helper is one of these.
 */
export type DataTableInstantEditRenderer<TData extends RowData, TValue>
  = (ctx: DataTableInstantEditContext<TData, TValue>) => ReactNode;

interface DataTableEditConfigBase<TData extends RowData, TValue> {
  /**
   * Per-row gate on top of the table-level `enableEditing`.
   */
  enabled?: (row: Row<TData>) => boolean;
  /**
   * A non-null message blocks the commit and is shown on the editor.
   */
  validate?: (value: TValue, row: Row<TData>) => string | null;
}

/**
 * A session editor with its gates. The bare renderer form is this config with neither gate.
 */
export interface DataTableEditConfig<TData extends RowData, TValue> extends DataTableEditConfigBase<TData, TValue> {
  render: DataTableEditRenderer<TData, TValue>;
}

/**
 * An instant-apply control with its gates. Discriminated from the session config by its key:
 * `instant` and `render` carry different contexts, so which one a column declares is which
 * interaction model its cells get.
 */
export interface DataTableInstantEditConfig<TData extends RowData, TValue> extends DataTableEditConfigBase<TData, TValue> {
  instant: DataTableInstantEditRenderer<TData, TValue>;
}

export interface DataTableEditContext<TData extends RowData, TValue> {
  row: Row<TData>;
  column: Column<TData, TValue>;
  value: TValue;
  setValue: (value: TValue) => void;
  /**
   * Returns whether validation and the application commit succeeded. Async commits resolve to
   * the same result; rejection is presented as an editor error rather than rethrown. In row
   * mode, `commit` and `cancel` operate on the whole row, matching the keyboard map.
   */
  commit: () => boolean | Promise<boolean>;
  cancel: () => void;
  error: string | null;
  /**
   * A write for this editor is still out — the cell's in cell mode, the whole row's in row mode.
   * The host cannot know what to disable, so the renderer reads the flag and decides for itself
   * (docs/editing.md#editors).
   */
  pending: boolean;
  /**
   * Which session hosts the editor. A renderer may adapt — the select helper opens its dropdown
   * immediately and commits on pick only in cell mode, where one cell is the whole session.
   */
  mode: DataTableEditMode;
  /**
   * Whether this editor should take focus as it mounts: always in cell mode; in row mode only
   * the column the session was started from.
   */
  autoFocus: boolean;
  /**
   * Localized accessible name for the control (`labels.editColumn` over the column title) — an
   * editor is one of many identical controls in the grid, told apart by the column it edits.
   */
  label: string;
  /**
   * The Mantine size the cell's controls are drawn at — the table's `size` a step down
   * (docs/styling.md#size) — so an editor fits the row it opens in.
   */
  size: MantineSize;
}

export interface DataTableInstantEditContext<TData extends RowData, TValue> {
  row: Row<TData>;
  column: Column<TData, TValue>;
  /**
   * The value the cell holds as far as the application knows: the value this cell has already
   * written while the data has not caught up with it, else the data's own.
   */
  value: TValue;
  /**
   * Commits `value` in one act — validation, the application handler, pending, and failure
   * presentation all run exactly as a session commit's would. In row mode the control joins the
   * row like any other editor: the call stages the value in the row draft, and the atomic row
   * commit owns the write.
   */
  commit: (value: TValue) => boolean | Promise<boolean>;
  /**
   * This cell's own write is still out; the control should disable itself so a second change
   * cannot race the first.
   */
  pending: boolean;
  error: string | null;
  /**
   * Localized accessible name for the control (`labels.editColumn` over the column title).
   */
  label: string;
  /**
   * The Mantine size the cell's controls are drawn at (docs/styling.md#size).
   */
  size: MantineSize;
}

export interface DataTableEditCommit<TData extends RowData> {
  row: Row<TData>;
  column: Column<TData, unknown>;
  value: unknown;
  previousValue: unknown;
}

export interface DataTableEditingCell {
  rowId: string;
  columnId: string;
}

/**
 * A completed row drag (docs/rows.md#row-ordering). Indexes address the `data` array — row
 * order is data order — with `arrayMove` semantics: remove the row at `fromIndex`, insert it
 * at `toIndex`.
 */
export interface DataTableRowReorder<TData extends RowData> {
  row: Row<TData>;
  fromIndex: number;
  toIndex: number;
}

/**
 * Where a dragged tree row lands relative to its target row (docs/rows.md#tree-data).
 */
export type DataTableTreeDropPosition = "before" | "inside" | "after";

/**
 * A completed tree row drop (docs/rows.md#tree-data). When `targetRow` is `null` (from the
 * `enableTreeRootDrop` top-level zone), the row moves to the root level.
 */
export interface DataTableTreeRowDrop<TData extends RowData> {
  row: Row<TData>;
  targetRow: Row<TData> | null;
  position: DataTableTreeDropPosition;
}

/**
 * Tree position metadata exposed to assistive technology (`aria-posinset` / `aria-setsize`) for
 * a row whose server-side sibling set extends past the currently loaded rows.
 */
export interface DataTableTreeRowMeta {
  posInSet?: number;
  setSize?: number;
}

/**
 * Where the row expander button sits: in its own injected leading column (`"column"`, default) or
 * inline at the start of the first data column (`"inline"`).
 */
export type DataTableExpanderPlacement = "column" | "inline";

/**
 * Which axes the table body may scroll on (docs/sizing.md#horizontal-only-scrolling): `"xy"`
 * (default) uses an internal `ScrollArea` for both axes; `"x"` grows the table to its rows' full
 * height and scrolls sideways alone.
 */
export type DataTableScrollbars = "xy" | "x";

export type DataTableEditTrigger = "double-click" | "click";

/**
 * `"cell"` (default) edits one cell at a time, committing per cell; `"row"` opens every
 * editable cell of a row at once and commits the row atomically (docs/editing.md#row-mode).
 */
export type DataTableEditMode = "cell" | "row";

export interface DataTableRowEditCommit<TData extends RowData> {
  row: Row<TData>;
  /**
   * Current values for every editable column of the row, keyed by column id — drafts where the
   * user typed, unchanged accessor values elsewhere.
   */
  values: Record<string, unknown>;
  previousValues: Record<string, unknown>;
}

// ------------------------------------------------------------------------------------------------
// CSV export
// ----------------------------------------------------------------------------------------------

export interface DataTableExportMeta<TData extends RowData> {
  /**
   * Column title in the exported header line; defaults to the string `header` (or the id).
   */
  header?: string;
  /**
   * Cell value for the export; defaults to the accessor value. Runs before serialization, so
   * anything `toCsv` can serialize (string, number, Date, object) is a valid return.
   */
  value?: (row: Row<TData>) => unknown;
}

// ------------------------------------------------------------------------------------------------
// State persistence
// ----------------------------------------------------------------------------------------------

export type DataTablePersistableSlice
  = | "sorting"
    | "columnFilters"
    | "globalFilter"
    | "pagination"
    | "columnVisibility"
    | "columnPinning"
    | "columnOrder"
    | "columnSizing"
    | "grouping";

export interface DataTablePersistState {
  /**
   * Storage key; one table per key.
   */
  key: string;
  /**
   * Which slices persist; defaults to the layout set: sizing, visibility, order, pinning.
   */
  slices?: DataTablePersistableSlice[];
  /**
   * Storage backend; defaults to `localStorage` (guarded — persistence is a no-op without it).
   */
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
}

// ------------------------------------------------------------------------------------------------
// Behavior options — the useDataTable surface (docs/api.md)
// ----------------------------------------------------------------------------------------------

export interface UseDataTableOptions<TData extends RowData> {
  data: TData[];
  columns: Array<ColumnDef<TData, any>>;
  getRowId?: (originalRow: TData, index: number, parent?: Row<TData>) => string;
  /**
   * Human-readable label for a row in screen-reader announcements (active-row navigation and row
   * reordering) and on its drag handle. When omitted or blank, ledger reads the leading data column if it holds a
   * non-empty string or finite number, else falls back to `labels.rowLabel(displayIndex + 1)`.
   */
  getRowLabel?: (row: Row<TData>) => string;

  /* Feature switches — TanStack 9.x names wherever one exists */
  enableSorting?: boolean;
  enableMultiSort?: boolean;
  enableSortingRemoval?: boolean;
  enableColumnFilters?: boolean;
  enableGlobalFilter?: boolean;
  enablePagination?: boolean;
  enableRowSelection?: boolean | ((row: Row<TData>) => boolean);
  enableMultiRowSelection?: boolean;
  /**
   * Ledger-owned switch (TanStack's name): the resize interaction is ledger's own pointer
   * session, so no TanStack option backs it (docs/sizing.md).
   */
  enableColumnResizing?: boolean;
  enableColumnPinning?: boolean;
  enableColumnOrdering?: boolean;
  enableHiding?: boolean;
  enableEditing?: boolean;
  enableGrouping?: boolean;
  enableRowPinning?: boolean;
  /**
   * Cells may merge via the defs' `spanRows` / `spanColumns` (TanStack v9
   * `cellSpanningFeature`). On by default; spanning is ignored while `virtualizedRows` (a
   * merged cell breaks the one-`<tr>`-per-virtual-item invariant) or `virtualizedColumns` (it
   * would reach across the windowed colgroup).
   */
  enableCellSpanning?: boolean;

  /* Hierarchy / master–detail */
  getSubRows?: (originalRow: TData) => TData[] | undefined;
  /**
   * Per-row expandability (TanStack v9 `getRowCanExpand`). Lets lazy trees mark unloaded branch
   * rows expandable even before `getSubRows` holds children. Defaults to every row when
   * `renderDetailPanel` is set, or `row.subRows.length > 0` for trees.
   */
  getRowCanExpand?: (row: Row<TData>) => boolean;
  /**
   * Marks an expandable row as currently loading its children or detail content: replaces the
   * chevron with a compact spinner and sets `aria-busy` on the row and toggle while keeping focus.
   */
  getRowLoading?: (row: Row<TData>) => boolean;
  /**
   * Optional override of `aria-posinset` / `aria-setsize` on tree rows when the server knows a
   * branch's full sibling count beyond the currently loaded rows.
   */
  getRowTreeMeta?: (row: Row<TData>) => DataTableTreeRowMeta | undefined;
  /**
   * Renders the expand-all / collapse-all toggle in the expander column header for tree tables.
   * Defaults to `true` when `getSubRows` is set; set to `false` on lazy trees where branches load
   * on demand.
   */
  enableExpandAll?: boolean;
  /**
   * Where the row expander sits: its own injected column (`"column"`, default) or inline at the
   * start of the leading data column beside the row's tree indentation (`"inline"`).
   */
  expanderPlacement?: DataTableExpanderPlacement;
  renderDetailPanel?: (row: Row<TData>) => ReactNode;

  /* Injected columns — ordinary defs, merged over ledger's (docs/selection.md, docs/rows.md) */
  /**
   * Overrides the injected selection column: its `cell` / `header` renderers, `size`, alignment,
   * anything a `ColumnDef` carries. The reserved `id` is not overridable — it is how ledger
   * recognizes its own column.
   */
  selectionColumn?: Partial<ColumnDef<TData, unknown>>;
  /**
   * Overrides the injected expander column, on the same terms as `selectionColumn`.
   */
  expanderColumn?: Partial<ColumnDef<TData, unknown>>;

  /* Client/server split — all default "client" */
  sortingMode?: "client" | "server";
  filterMode?: "client" | "server";
  paginationMode?: "client" | "server";
  /**
   * Server-mode total row count; `pageCount` is derived internally.
   */
  rowCount?: number;

  /* Editing */
  editTrigger?: DataTableEditTrigger;
  editMode?: DataTableEditMode;
  onEditCommit?: (change: DataTableEditCommit<TData>) => void | Promise<void>;
  /**
   * Row-mode atomic commit: every editable column's value, changed or not. Only consulted
   * while `editMode: "row"`.
   */
  onRowEditCommit?: (change: DataTableRowEditCommit<TData>) => void | Promise<void>;

  /**
   * A single keyboard-reachable current row (row click or ↑/↓/Home/End on the focused body;
   * Enter fires `onRowActivate`), independent from checkbox selection. Off by default. A
   * predicate keeps the rows it rejects out of the cursor's reach — the keys pass over them and
   * a click leaves the current row where it was — and so out of activation too: what the
   * keyboard cannot reach, a click does not activate ([rows.md](../docs/rows.md#active-row)).
   */
  enableActiveRow?: boolean | ((row: Row<TData>) => boolean);

  /* Row ordering (docs/rows.md#row-ordering) */
  /**
   * Drag-and-drop row ordering through an injected handle column. On flat data, pairs with
   * `onRowReorder` (`arrayMove` semantics, disabled while sorting/filters/search/grouping control
   * order). On tree data (`getSubRows`), pairs with `onTreeRowDrop` (3-zone reparenting and
   * sibling ordering). Accepts a per-row predicate to hide/disable handles on immovable rows.
   */
  enableRowOrdering?: boolean | ((row: Row<TData>) => boolean);
  /**
   * A completed flat-table drag: apply the move to `data` (`arrayMove` semantics, `fromIndex` → `toIndex`).
   * Without this handler the flat switch is inert and no handle column is injected.
   */
  onRowReorder?: (reorder: DataTableRowReorder<TData>) => void;
  /**
   * A completed tree-table drop (`getSubRows` set): move `row` before, inside, or after
   * `targetRow` (or to the top level when `targetRow` is `null`).
   */
  onTreeRowDrop?: (drop: DataTableTreeRowDrop<TData>) => void;
  /**
   * Optional predicate controlling whether a tree drop placement is allowed (runs in addition to
   * ledger's built-in self/descendant cycle guard).
   */
  canDropTreeRow?: (drop: DataTableTreeRowDrop<TData>) => boolean;
  /**
   * Enables `"before"` / `"after"` sibling drop zones alongside `"inside"` reparenting on tree
   * tables. Defaults to `true`; set to `false` when the hierarchy has no explicit sibling order.
   */
  enableTreeSiblingOrdering?: boolean;
  /**
   * Reveals a top-level drop zone at the top of the table body while dragging a nested tree row
   * (`depth > 0`), reachable by pointer and keyboard. Off by default.
   */
  enableTreeRootDrop?: boolean;
  /**
   * Overrides the injected drag-handle column, on the same terms as `selectionColumn`.
   */
  rowDragColumn?: Partial<ColumnDef<TData, unknown>>;

  /* State — one independent trio per slice; callbacks receive resolved values */
  sorting?: SortingState;
  defaultSorting?: SortingState;
  onSortingChange?: (value: SortingState) => void;
  columnFilters?: ColumnFiltersState;
  defaultColumnFilters?: ColumnFiltersState;
  onColumnFiltersChange?: (value: ColumnFiltersState) => void;
  globalFilter?: string;
  defaultGlobalFilter?: string;
  onGlobalFilterChange?: (value: string) => void;
  pagination?: PaginationState;
  defaultPagination?: PaginationState;
  onPaginationChange?: (value: PaginationState) => void;
  rowSelection?: RowSelectionState;
  defaultRowSelection?: RowSelectionState;
  onRowSelectionChange?: (value: RowSelectionState) => void;
  expanded?: ExpandedState;
  defaultExpanded?: ExpandedState;
  onExpandedChange?: (value: ExpandedState) => void;
  columnVisibility?: ColumnVisibilityState;
  defaultColumnVisibility?: ColumnVisibilityState;
  onColumnVisibilityChange?: (value: ColumnVisibilityState) => void;
  columnPinning?: ColumnPinningState;
  defaultColumnPinning?: ColumnPinningState;
  onColumnPinningChange?: (value: ColumnPinningState) => void;
  columnOrder?: ColumnOrderState;
  defaultColumnOrder?: ColumnOrderState;
  onColumnOrderChange?: (value: ColumnOrderState) => void;
  columnSizing?: ColumnSizingState;
  defaultColumnSizing?: ColumnSizingState;
  onColumnSizingChange?: (value: ColumnSizingState) => void;
  grouping?: GroupingState;
  defaultGrouping?: GroupingState;
  onGroupingChange?: (value: GroupingState) => void;
  rowPinning?: RowPinningState;
  defaultRowPinning?: RowPinningState;
  onRowPinningChange?: (value: RowPinningState) => void;
  /**
   * Non-TanStack slice (like editing); the value is the active row's id.
   */
  activeRowId?: string | null;
  defaultActiveRowId?: string | null;
  onActiveRowIdChange?: (value: string | null) => void;

  /**
   * Non-TanStack slice; editing has no meaningful default.
   */
  editingCell?: DataTableEditingCell | null;
  onEditingCellChange?: (value: DataTableEditingCell | null) => void;
  /**
   * Row-mode counterpart of `editingCell` (the editing row's id).
   */
  editingRowId?: string | null;
  onEditingRowIdChange?: (value: string | null) => void;

  /* Persistence */
  persistState?: DataTablePersistState;

  defaultColumn?: Partial<ColumnDef<TData, unknown>>;
  /**
   * Custom filter functions, registered by id on the table's feature set so their names are
   * valid `filterFn` / `globalFilterFn` strings (TanStack v9 registry slots). Merged over the
   * built-ins; ledger's two reserved ids win with a dev warning. Read once at mount — the
   * registry wires code, not reactive state.
   */
  filterFns?: Record<string, FilterFn<any, any>>;
  /**
   * Full escape hatch, merged first; ledger-managed keys override with a dev warning (docs/state.md).
   * `globalFilterFn` additionally accepts any string so ids registered through `filterFns`
   * stay usable without a cast — unregistered ids fail at runtime with TanStack's dev warning.
   */
  tableOptions?: Omit<Partial<TanStackTableOptions<LedgerFeatures, TData>>, "globalFilterFn"> & {
    globalFilterFn?: FilterFnOption<LedgerFeatures, TData> | (string & {});
  };
}

// ------------------------------------------------------------------------------------------------
// Imperative handle
// ----------------------------------------------------------------------------------------------

export interface DataTableScrollOptions {
  align?: "start" | "center" | "end" | "auto";
  behavior?: "auto" | "smooth";
}

export interface DataTableHandle<TData extends RowData> {
  table: TableInstance<TData>;
  /**
   * The ScrollArea viewport element.
   */
  viewport: HTMLDivElement | null;
  /**
   * Scrolls the row with this id into view. Separate from `scrollToIndex` rather than one
   * parameter accepting both: `getRowId` may well return digits, and a table whose ids read
   * `"5"` could not say which of the two it meant.
   */
  scrollToRow: (rowId: string, options?: DataTableScrollOptions) => void;
  /**
   * Scrolls the row at this position in the page's own row model into view.
   */
  scrollToIndex: (index: number, options?: DataTableScrollOptions) => void;
  /**
   * Scrolls the column with this id into view — width-engine math, so a column a virtual
   * window is not rendering is still reachable. Pinned columns are already in view; a no-op.
   */
  scrollToColumn: (columnId: string, options?: DataTableScrollOptions) => void;
  /**
   * Captures an opaque, plain-data snapshot of the table's scroll offsets and measured virtualized
   * row heights for restoration via `<DataTable initialScroll={snapshot} />`
   * ([virtualization.md](../docs/virtualization.md#restoring-scroll-position)).
   *
   * Call while the table is still mounted — for example before navigating away, or in a parent
   * component's `useLayoutEffect` cleanup (a passive `useEffect` cleanup runs after the table's
   * DOM has already unmounted, where this returns `null`). On remount, `initialScroll` is applied
   * once to the rows the table mounts with; rows that arrive later are not scrolled to.
   */
  getScrollSnapshot: () => DataTableScrollSnapshot | null;
  /**
   * Cell mode requires `columnId`; row mode takes the id of any editable column to focus, or
   * none.
   */
  startEditing: (rowId: string, columnId?: string) => void;
  stopEditing: (options?: { commit?: boolean }) => void;
}

// ------------------------------------------------------------------------------------------------
// meta.ledger — ledger-private state carried on TanStack's sanctioned extension point
// ----------------------------------------------------------------------------------------------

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
   * Human-readable row label accessor for announcements (`UseDataTableOptions.getRowLabel`).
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

declare module "@tanstack/react-table" {
  // eslint-disable-next-line unused-imports/no-unused-vars -- declaration merging requires TanStack's exact type parameter list
  interface ColumnMeta<in out TFeatures extends TableFeatures, in out TData extends RowData, TValue extends CellData = CellData> {
    /**
     * Plain-text column name for the chrome that cannot render the `header` — the columns panel,
     * CSV headers, filter and editor field names. Defaults to the string `header`, then the
     * column id; a column whose `header` is a render function should declare one.
     */
    label?: string;
    /**
     * Logical text alignment — RTL-correct by construction.
     */
    align?: "start" | "center" | "end";
    /**
     * Single-line truncation with a title tooltip (host vocabulary: `Text.truncate`).
     */
    truncate?: boolean;
    /**
     * Fit the column to its rendered content and keep it fitted as the content changes: the
     * header, the rendered cells and the footer, each whole (docs/sizing.md#autosize). The fit is
     * the column's width — a user's resize still wins over it, `minSize`/`maxSize` still bound it,
     * and `size` holds the place until the first fit. A `truncate` column fits its typical content
     * and leaves the outliers to the ellipsis.
     */
    autosize?: boolean;
    /**
     * Never narrower than the column's header — its label, its sort mark, the room its filter
     * button takes and its padding, measured as `autosize` measures a header and kept measured
     * (docs/sizing.md#a-header-held-whole). The measured header raises the column's `minSize`;
     * a user's resize still wins over it, and `maxSize` still caps it. Overrides the table's
     * `columnMinSizeFromHeader` either way.
     */
    minSizeFromHeader?: boolean;
    /**
     * Header filter UI: a variant shorthand, a config, or a fully custom renderer.
     */
    filter?:
      | DataTableFilterVariant
      | DataTableFilterConfig
      | ((column: Column<TData, TValue>) => ReactNode);
    /**
     * Inline cell editing: a session-editor renderer (bare or in a config with gates), or an
     * instant-apply control (docs/editing.md). Rendering always belongs to the application —
     * the shipped `textEditor` / `numberEditor` / `selectEditor` / `checkboxEditor` helpers are
     * renderers built on the same public contexts.
     */
    edit?:
      | DataTableEditRenderer<TData, TValue>
      | DataTableEditConfig<TData, TValue>
      | DataTableInstantEditConfig<TData, TValue>;
    /**
     * DOM props for this column's body cells — static, or per cell.
     */
    cellProps?: DataTableElementProps<Omit<TableTdProps, "ref">, Cell<TData, TValue>>;
    /**
     * DOM props for this column's header cell — static, or per header (group headers included).
     */
    headerCellProps?: DataTableElementProps<Omit<TableThProps, "ref">, Header<TData, TValue>>;
    /**
     * DOM props for this column's footer cell — static, or per footer.
     */
    footerCellProps?: DataTableElementProps<Omit<TableTdProps, "ref">, Header<TData, TValue>>;
    /**
     * `toCsv` column control: `false` excludes the column; an object overrides the exported
     * header text or derives the exported value.
     */
    export?: false | DataTableExportMeta<TData>;
    /**
     * `DataTable.ColumnsPanel` inclusion: `false` omits the column from the panel (for chrome
     * columns such as a fixed trailing actions column that users never hide, reorder, or resize).
     */
    columnsPanel?: boolean;
    /**
     * Removes the column at and above the breakpoint (host vocabulary: `Box.hiddenFrom`).
     * Breakpoint values follow the Mantine theme.
     */
    hiddenFrom?: MantineBreakpoint;
    /**
     * Shows the column only at and above the breakpoint (host vocabulary: `Box.visibleFrom`).
     */
    visibleFrom?: MantineBreakpoint;
  }

  // eslint-disable-next-line unused-imports/no-unused-vars -- declaration merging requires TanStack's exact type parameter list
  interface TableMeta<in out TFeatures extends TableFeatures, in out TData extends RowData> {
    ledger?: LedgerMeta<TData>;
  }
}
