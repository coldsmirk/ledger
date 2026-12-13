import type {
  ColumnFiltersState,
  ColumnOrderState,
  ColumnPinningState,
  ColumnSizingState,
  ExpandedState,
  GroupingState,
  PaginationState,
  RowData,
  RowPinningState,
  RowSelectionState,
  SortingState,
  TableState,
  Updater
} from "@tanstack/react-table";

import type { LedgerFeatures } from "./ledger-features";
import type { LedgerMeta } from "./ledger-meta";
import type { PersistedState } from "./persist";
import type { DataTableEditingCell, UseDataTableOptions } from "./types";
import type { SliceSetter } from "./use-slice";

/**
 * The table's state slices (docs/state.md), each held in the controlled/uncontrolled trio: its
 * value, its setter, and the default a reset restores.
 */
import { functionalUpdate } from "@tanstack/react-table";
import { useCallback, useState } from "react";

import { readPersistedState } from "./persist";
import { useSlice } from "./use-slice";

/* Stable fallbacks — a fresh identity per render would defeat TanStack's memoization. */
const NO_SORTING: SortingState = [];
const NO_COLUMN_FILTERS: ColumnFiltersState = [];
const NO_ROW_SELECTION: RowSelectionState = {};
const NO_EXPANDED: ExpandedState = {};
const NO_VISIBILITY: Record<string, boolean> = {};
const NO_PINNING: ColumnPinningState = { start: [], end: [] };
const NO_COLUMN_ORDER: ColumnOrderState = [];
const NO_COLUMN_SIZING: ColumnSizingState = {};
const NO_GROUPING: GroupingState = [];
const NO_ROW_PINNING: RowPinningState = { top: [], bottom: [] };
const DEFAULT_PAGINATION: PaginationState = { pageIndex: 0, pageSize: 20 };

/**
 * The slices that decide which rows are asked for: their order, their filters and their page.
 */
interface QuerySlices {
  sorting: SortingState;
  setSorting: SliceSetter<SortingState>;
  columnFilters: ColumnFiltersState;
  setColumnFilters: SliceSetter<ColumnFiltersState>;
  globalFilter: string;
  /**
   * Takes whatever TanStack's global filter hands it and keeps a string: anything else clears it.
   */
  setGlobalFilter: (updater: Updater<unknown>) => void;
  pagination: PaginationState;
  setPagination: SliceSetter<PaginationState>;
  /**
   * Every resolved set of the two filter slices, a no-op one included, for the debounced controls
   * that must see an external reset to the value they already hold.
   */
  filtering: LedgerMeta<RowData>["filtering"];
}

/**
 * The slices that lay the columns out — what a persisted layout restores.
 */
interface LayoutSlices {
  columnVisibility: Record<string, boolean>;
  setColumnVisibility: SliceSetter<Record<string, boolean>>;
  columnPinning: ColumnPinningState;
  setColumnPinning: SliceSetter<ColumnPinningState>;
  columnOrder: ColumnOrderState;
  setColumnOrder: SliceSetter<ColumnOrderState>;
  columnSizing: ColumnSizingState;
  setColumnSizing: SliceSetter<ColumnSizingState>;
  grouping: GroupingState;
  setGrouping: SliceSetter<GroupingState>;
}

/**
 * The slices that mark rows: chosen, opened, pinned, or the one the cursor rests on.
 */
interface RowSlices {
  rowSelection: RowSelectionState;
  setRowSelection: SliceSetter<RowSelectionState>;
  expanded: ExpandedState;
  setExpanded: SliceSetter<ExpandedState>;
  rowPinning: RowPinningState;
  setRowPinning: SliceSetter<RowPinningState>;
  activeRowId: string | null;
  setActiveRowId: (id: string | null) => void;
}

/**
 * The slices that name what is being edited: a cell in cell mode, a row in row mode.
 */
interface EditingSlices {
  editingCell: DataTableEditingCell | null;
  setEditingCell: SliceSetter<DataTableEditingCell | null>;
  editingRowId: string | null;
  setEditingRowId: SliceSetter<string | null>;
}

export type TableSlices = QuerySlices & LayoutSlices & RowSlices & EditingSlices;

/**
 * Who hears a slice set. Made once per table, so `subscribe` keeps its identity.
 */
interface Broadcast<T> {
  announce: (value: T) => void;
  subscribe: (listener: (value: T) => void) => () => void;
}

function broadcast<T>(): Broadcast<T> {
  const listeners = new Set<(value: T) => void>();

  return {
    announce: value => {
      for (const listener of listeners) {
        listener(value);
      }
    },
    subscribe: listener => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    }
  };
}

function filterBroadcasts() {
  return {
    columnFilters: broadcast<ColumnFiltersState>(),
    globalFilter: broadcast<string>()
  };
}

function useQuerySlices<TData extends RowData>(
  options: UseDataTableOptions<TData>,
  persisted: PersistedState
): QuerySlices {
  const [broadcasts] = useState(filterBroadcasts);
  const [filtering] = useState(() => {
    return {
      subscribeColumnFilters: broadcasts.columnFilters.subscribe,
      subscribeGlobalFilter: broadcasts.globalFilter.subscribe
    };
  });
  const [sorting, setSorting] = useSlice({
    value: options.sorting,
    defaultValue: (persisted.sorting as SortingState | undefined) ?? options.defaultSorting,
    onChange: options.onSortingChange,
    fallback: NO_SORTING
  });
  const [columnFilters, setColumnFilters] = useSlice({
    value: options.columnFilters,
    defaultValue: (persisted.columnFilters as ColumnFiltersState | undefined) ?? options.defaultColumnFilters,
    onChange: options.onColumnFiltersChange,
    onSet: broadcasts.columnFilters.announce,
    fallback: NO_COLUMN_FILTERS
  });
  const [globalFilter, setAnyGlobalFilter] = useSlice({
    value: options.globalFilter,
    defaultValue: (persisted.globalFilter as string | undefined) ?? options.defaultGlobalFilter,
    onChange: options.onGlobalFilterChange,
    onSet: broadcasts.globalFilter.announce,
    fallback: ""
  });
  const [pagination, setPagination] = useSlice({
    value: options.pagination,
    defaultValue: (persisted.pagination as PaginationState | undefined) ?? options.defaultPagination,
    onChange: options.onPaginationChange,
    fallback: DEFAULT_PAGINATION
  });
  const setGlobalFilter = useCallback((updater: Updater<unknown>) => {
    setAnyGlobalFilter(previous => {
      const next = functionalUpdate(updater, previous);

      return typeof next === "string" ? next : "";
    });
  }, [setAnyGlobalFilter]);

  return {
    sorting,
    setSorting,
    columnFilters,
    setColumnFilters,
    globalFilter,
    setGlobalFilter,
    pagination,
    setPagination,
    filtering
  };
}

function useLayoutSlices<TData extends RowData>(
  options: UseDataTableOptions<TData>,
  persisted: PersistedState
): LayoutSlices {
  const [columnVisibility, setColumnVisibility] = useSlice({
    value: options.columnVisibility,
    defaultValue: (persisted.columnVisibility as Record<string, boolean> | undefined) ?? options.defaultColumnVisibility,
    onChange: options.onColumnVisibilityChange,
    fallback: NO_VISIBILITY
  });
  const [columnPinning, setColumnPinning] = useSlice({
    value: options.columnPinning,
    defaultValue: (persisted.columnPinning as ColumnPinningState | undefined) ?? options.defaultColumnPinning,
    onChange: options.onColumnPinningChange,
    fallback: NO_PINNING
  });
  const [columnOrder, setColumnOrder] = useSlice({
    value: options.columnOrder,
    defaultValue: (persisted.columnOrder as ColumnOrderState | undefined) ?? options.defaultColumnOrder,
    onChange: options.onColumnOrderChange,
    fallback: NO_COLUMN_ORDER
  });
  const [columnSizing, setColumnSizing] = useSlice({
    value: options.columnSizing,
    defaultValue: (persisted.columnSizing as ColumnSizingState | undefined) ?? options.defaultColumnSizing,
    onChange: options.onColumnSizingChange,
    fallback: NO_COLUMN_SIZING
  });
  const [grouping, setGrouping] = useSlice({
    value: options.grouping,
    defaultValue: (persisted.grouping as GroupingState | undefined) ?? options.defaultGrouping,
    onChange: options.onGroupingChange,
    fallback: NO_GROUPING
  });

  return {
    columnVisibility,
    setColumnVisibility,
    columnPinning,
    setColumnPinning,
    columnOrder,
    setColumnOrder,
    columnSizing,
    setColumnSizing,
    grouping,
    setGrouping
  };
}

function useRowSlices<TData extends RowData>(options: UseDataTableOptions<TData>): RowSlices {
  const [rowSelection, setRowSelection] = useSlice({
    value: options.rowSelection,
    defaultValue: options.defaultRowSelection,
    onChange: options.onRowSelectionChange,
    fallback: NO_ROW_SELECTION
  });
  const [expanded, setExpanded] = useSlice({
    value: options.expanded,
    defaultValue: options.defaultExpanded,
    onChange: options.onExpandedChange,
    fallback: NO_EXPANDED
  });
  const [rowPinning, setRowPinning] = useSlice({
    value: options.rowPinning,
    defaultValue: options.defaultRowPinning,
    onChange: options.onRowPinningChange,
    fallback: NO_ROW_PINNING
  });
  const [activeRowId, setActiveRowSlice] = useSlice<string | null>({
    value: options.activeRowId,
    defaultValue: options.defaultActiveRowId,
    onChange: options.onActiveRowIdChange,
    fallback: null
  });
  const setActiveRowId = useCallback(
    (id: string | null) => setActiveRowSlice(id),
    [setActiveRowSlice]
  );

  return {
    rowSelection,
    setRowSelection,
    expanded,
    setExpanded,
    rowPinning,
    setRowPinning,
    activeRowId,
    setActiveRowId
  };
}

function useEditingSlices<TData extends RowData>(options: UseDataTableOptions<TData>): EditingSlices {
  const [editingCell, setEditingCell] = useSlice<DataTableEditingCell | null>({
    value: options.editingCell,
    defaultValue: undefined,
    onChange: options.onEditingCellChange,
    fallback: null
  });
  const [editingRowId, setEditingRowId] = useSlice<string | null>({
    value: options.editingRowId,
    defaultValue: undefined,
    onChange: options.onEditingRowIdChange,
    fallback: null
  });

  return {
    editingCell,
    setEditingCell,
    editingRowId,
    setEditingRowId
  };
}

/**
 * Every slice of the table: controlled `x` / uncontrolled `defaultX` / observer `onXChange`, the
 * uncontrolled layout and query slices hydrated from persistence once, synchronously.
 */
export function useTableSlices<TData extends RowData>(options: UseDataTableOptions<TData>): TableSlices {
  const [persisted] = useState(() => readPersistedState(options.persistState));

  return {
    ...useQuerySlices(options, persisted),
    ...useLayoutSlices(options, persisted),
    ...useRowSlices(options),
    ...useEditingSlices(options)
  };
}

/**
 * What TanStack's slice reset APIs restore (`table.initialState`). The live state stays fully
 * controlled; this exists only to keep ledger's `defaultX`/fallback contract. Persisted values
 * stay out of it, so a reset still means something after hydration.
 */
export function resetTargets<TData extends RowData>(
  options: UseDataTableOptions<TData>
): Partial<TableState<LedgerFeatures>> {
  return {
    sorting: options.defaultSorting ?? NO_SORTING,
    columnFilters: options.defaultColumnFilters ?? NO_COLUMN_FILTERS,
    globalFilter: options.defaultGlobalFilter ?? "",
    pagination: options.defaultPagination ?? DEFAULT_PAGINATION,
    rowSelection: options.defaultRowSelection ?? NO_ROW_SELECTION,
    expanded: options.defaultExpanded ?? NO_EXPANDED,
    columnVisibility: options.defaultColumnVisibility ?? NO_VISIBILITY,
    columnPinning: options.defaultColumnPinning ?? NO_PINNING,
    columnOrder: options.defaultColumnOrder ?? NO_COLUMN_ORDER,
    columnSizing: options.defaultColumnSizing ?? NO_COLUMN_SIZING,
    grouping: options.defaultGrouping ?? NO_GROUPING,
    rowPinning: options.defaultRowPinning ?? NO_ROW_PINNING
  };
}
