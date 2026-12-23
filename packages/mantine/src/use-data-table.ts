import type { ColumnPinningState, RowData, TableOptions, Updater } from "@tanstack/react-table";

import type { LedgerInternalMeta, LedgerSortingController } from "./ledger-commands";
import type { LedgerFeatures } from "./ledger-features";
import type { LedgerEditingController, LedgerMeta } from "./ledger-meta";
import type { TableSlices } from "./table-slices";
import type { TableInstance, UseDataTableOptions } from "./types";
import type { CommittedTable } from "./use-committed-table";
import type { LedgerExpansionController, LedgerSelectionController } from "./use-row-commands";

/**
 * The behavior core (docs/api.md): assembles the canonical v9 feature set (plus consumer
 * `filterFns`), translates `*Mode: "server"` into TanStack's manual flags, injects the
 * selection/expander columns, normalizes every state slice into the controlled/uncontrolled
 * trio, and carries ledger-private state through `table.options.meta.ledger`. Returns the bare
 * TanStack table instance.
 */
import { functionalUpdate, useTable } from "@tanstack/react-table";
import { useCallback, useEffect, useInsertionEffect, useMemo, useRef, useState } from "react";

import { buildColumns, EXPANDER_COLUMN_ID, isInternalColumn, ROW_DRAG_COLUMN_ID, SELECTION_COLUMN_ID } from "./build-columns";
import { isDev, warnOnce } from "./env";
import { ledgerFilterFns } from "./filter-fns";
import { buildLedgerFeatures } from "./ledger-features";
import { usePersistWriter } from "./persist";
import { createReleasedColumns } from "./released-columns";
import { resetTargets, useTableSlices } from "./table-slices";
import { nextSorting } from "./toggle-fns";
import { useCellEditing } from "./use-cell-editing";
import { useCommittedTable } from "./use-committed-table";
import { useInstantEditing } from "./use-instant-editing";
import { useResponsiveColumns } from "./use-responsive-columns";
import { useRowCommands } from "./use-row-commands";
import { useRowEditing } from "./use-row-editing";

/**
 * `enableActiveRow` without a predicate: the cursor can rest on any row.
 */
const everyRow = () => true;

type DefaultedOption
  = | "enableSorting"
    | "enableMultiSort"
    | "enableSortingRemoval"
    | "enableColumnFilters"
    | "enableGlobalFilter"
    | "enablePagination"
    | "enableRowSelection"
    | "enableMultiRowSelection"
    | "enableColumnResizing"
    | "enableColumnPinning"
    | "enableColumnOrdering"
    | "enableHiding"
    | "enableEditing"
    | "enableGrouping"
    | "enableRowPinning"
    | "enableCellSpanning"
    | "expanderPlacement"
    | "sortingMode"
    | "filterMode"
    | "paginationMode"
    | "editTrigger"
    | "editMode"
    | "enableActiveRow"
    | "enableRowOrdering"
    | "enableTreeSiblingOrdering"
    | "enableTreeRootDrop";

/**
 * The options with every documented default applied.
 */
type DataTableSettings<TData extends RowData> = UseDataTableOptions<TData>
  & { [Option in DefaultedOption]-?: NonNullable<UseDataTableOptions<TData>[Option]> };

/**
 * The one home of the options' defaults (docs/api.md).
 */
function withDefaults<TData extends RowData>(options: UseDataTableOptions<TData>): DataTableSettings<TData> {
  return {
    ...options,
    enableSorting: options.enableSorting ?? true,
    enableMultiSort: options.enableMultiSort ?? true,
    enableSortingRemoval: options.enableSortingRemoval ?? true,
    enableColumnFilters: options.enableColumnFilters ?? true,
    enableGlobalFilter: options.enableGlobalFilter ?? false,
    enablePagination: options.enablePagination ?? false,
    enableRowSelection: options.enableRowSelection ?? false,
    enableMultiRowSelection: options.enableMultiRowSelection ?? true,
    enableColumnResizing: options.enableColumnResizing ?? false,
    enableColumnPinning: options.enableColumnPinning ?? true,
    enableColumnOrdering: options.enableColumnOrdering ?? false,
    enableHiding: options.enableHiding ?? true,
    enableEditing: options.enableEditing ?? true,
    enableGrouping: options.enableGrouping ?? false,
    enableRowPinning: options.enableRowPinning ?? false,
    enableCellSpanning: options.enableCellSpanning ?? true,
    expanderPlacement: options.expanderPlacement ?? "column",
    sortingMode: options.sortingMode ?? "client",
    filterMode: options.filterMode ?? "client",
    paginationMode: options.paginationMode ?? "client",
    editTrigger: options.editTrigger ?? "double-click",
    editMode: options.editMode ?? "cell",
    enableActiveRow: options.enableActiveRow ?? false,
    enableRowOrdering: options.enableRowOrdering ?? false,
    enableTreeSiblingOrdering: options.enableTreeSiblingOrdering ?? true,
    enableTreeRootDrop: options.enableTreeRootDrop ?? false
  };
}

/**
 * Whether rows open: onto a detail panel, or onto their sub-rows.
 */
function hasExpander<TData extends RowData>(settings: DataTableSettings<TData>): boolean {
  return Boolean(settings.renderDetailPanel || settings.getSubRows);
}

/* ---- dev guard rails (docs/state.md) ---- */

function warnReservedFilterFns<TData extends RowData>({ filterFns }: UseDataTableOptions<TData>): void {
  if (!isDev || !filterFns) {
    return;
  }

  for (const filterFnId of Object.keys(ledgerFilterFns)) {
    if (Object.hasOwn(filterFns, filterFnId)) {
      warnOnce(
        `filterFns.${filterFnId}`,
        `filterFns.${filterFnId} is reserved by ledger and has been overridden.`
      );
    }
  }
}

function warnRowModeOptions<TData extends RowData>(settings: DataTableSettings<TData>): void {
  if (!isDev || settings.editMode !== "row") {
    return;
  }

  if (settings.editingCell !== undefined || settings.onEditingCellChange) {
    warnOnce("row-mode-editing-cell", "editingCell is a cell-mode slice — editMode: \"row\" tracks editingRowId instead.");
  }

  if (settings.onEditCommit) {
    warnOnce("row-mode-on-edit-commit", "onEditCommit never fires under editMode: \"row\" — use onRowEditCommit.");
  }
}

function warnMissingRowId<TData extends RowData>(settings: DataTableSettings<TData>): void {
  if (isDev && (settings.enableRowSelection || hasExpander(settings)) && !settings.getRowId) {
    warnOnce(
      "missing-get-row-id",
      "Row selection/expansion is enabled without getRowId — index-based row ids corrupt state across refetches."
    );
  }
}

function useColumnsIdentityWarning<TData extends RowData>(columns: UseDataTableOptions<TData>["columns"]): void {
  const churn = useRef({
    renders: 0,
    columnChanges: 0,
    previousColumns: columns
  });

  if (!isDev) {
    return;
  }

  const tracker = churn.current;
  tracker.renders += 1;

  if (columns !== tracker.previousColumns) {
    tracker.columnChanges += 1;
    tracker.previousColumns = columns;
  }

  if (tracker.renders >= 10 && tracker.columnChanges >= tracker.renders - 2) {
    warnOnce(
      "columns-identity",
      "`columns` has a new identity on almost every render — memoize it, or the table re-initializes continuously."
    );
  }
}

function warnManagedOverrides<TData extends RowData>(settings: DataTableSettings<TData>, managed: object): void {
  const { tableOptions } = settings;

  if (!isDev || !tableOptions) {
    return;
  }

  const serverPagination = settings.paginationMode === "server";

  for (const key of Object.keys(tableOptions)) {
    const isConsumedPaginationPolicy = serverPagination
      && (key === "autoResetAll" || key === "autoResetExpanded" || key === "autoResetSorting" || key === "autoResetPageIndex");

    if (key !== "meta" && !isConsumedPaginationPolicy && Object.hasOwn(managed, key)) {
      warnOnce(
        `tableOptions.${key}`,
        `tableOptions.${key} is managed by ledger and has been overridden — use the first-class option instead.`
      );
    }
  }
}

/**
 * The editing controller (docs/editing.md). Each of its three sessions lives in its own module:
 * everything an editor shows, and everything its commit decides with, has to outlive an editor
 * that a hidden column or a virtual scroll can unmount at any moment (docs/architecture.md).
 */
function useEditingController<TData extends RowData>(
  settings: DataTableSettings<TData>,
  committed: CommittedTable,
  slices: TableSlices
): LedgerEditingController {
  const { editMode, onEditCommit } = settings;
  const { editingCell, editingRowId } = slices;
  const cellSession = useCellEditing<TData>({
    committed,
    editingCell,
    onEditCommit,
    setEditingCell: slices.setEditingCell
  });
  // An instant column commits on change instead of opening an editor, but what a commit leaves
  // behind — a write still out, its failure, the value the application now holds — outlives the
  // control just as a session outlives its editor.
  const instantSession = useInstantEditing<TData>({
    committed,
    onEditCommit
  });
  // editMode: "row" (docs/editing.md#row-mode): the row's editors and its atomic commit.
  const rowSession = useRowEditing<TData>({
    committed,
    editingRowId,
    onRowEditCommit: settings.onRowEditCommit,
    setEditingRowId: slices.setEditingRowId
  });

  warnRowModeOptions(settings);

  return useMemo<LedgerEditingController>(
    () => {
      return {
        mode: editMode,
        cell: editingCell,
        active: cellSession.active,
        start: cellSession.start,
        stop: cellSession.stop,
        clear: cellSession.clear,
        commit: cellSession.commit,
        cancel: cellSession.cancel,
        moveTo: cellSession.moveTo,
        drafts: {
          error: cellSession.error,
          pending: cellSession.pending,
          read: cellSession.read,
          write: cellSession.write
        },
        register: cellSession.register,
        firstEditable: cellSession.firstEditable,
        instant: instantSession,
        // The slice is the hook's, the session is the controller's — spread so the two cannot
        // drift out of the shape `LedgerRowEditingController` declares.
        row: { id: editingRowId, ...rowSession }
      };
    },
    [editMode, editingCell, cellSession, instantSession, editingRowId, rowSession]
  );
}

/**
 * The row-ordering gate (docs/rows.md#row-ordering). The static half decides the handle column:
 * the switch is on and the handler fits the data — `onRowReorder` for flat data, `onTreeRowDrop`
 * for tree data (`getSubRows`). The live half decides whether the handles work.
 */
function useRowOrdering<TData extends RowData>(
  settings: DataTableSettings<TData>,
  slices: TableSlices
): LedgerMeta<TData>["rowOrdering"] {
  const {
    enableRowOrdering,
    getSubRows,
    onRowReorder,
    onTreeRowDrop,
    canDropTreeRow,
    enableTreeSiblingOrdering,
    enableTreeRootDrop
  } = settings;
  const rowDragEnabled = enableRowOrdering !== false;
  const treeOrdering = rowDragEnabled && onTreeRowDrop !== undefined && Boolean(getSubRows);
  const flatOrdering = rowDragEnabled && onRowReorder !== undefined && !getSubRows;
  const enabled = flatOrdering || treeOrdering;
  const mode: "flat" | "tree" = treeOrdering ? "tree" : "flat";
  const canDragRow = typeof enableRowOrdering === "function" ? enableRowOrdering : everyRow;
  // On flat data, while something else controls the visible order a reorder has no data-order
  // meaning; on tree data, grouping alone blocks tree drags while the consumer controls
  // sorting/filtering eligibility via `enableRowOrdering` and `enableTreeSiblingOrdering`.
  const orderable = flatOrdering
    ? slices.sorting.length === 0
    && slices.columnFilters.length === 0
    && !slices.globalFilter
    && slices.grouping.length === 0
    : treeOrdering && slices.grouping.length === 0;

  if (isDev && rowDragEnabled && getSubRows && onRowReorder && !onTreeRowDrop) {
    warnOnce("row-ordering-tree", "onRowReorder supports flat data only — pass onTreeRowDrop with getSubRows (docs/rows.md#row-ordering).");
  }

  return useMemo(
    () => {
      return {
        enabled,
        mode,
        orderable,
        canDragRow,
        onRowReorder,
        onTreeRowDrop,
        canDropTreeRow,
        enableTreeSiblingOrdering,
        enableTreeRootDrop
      };
    },
    [enabled, mode, orderable, canDragRow, onRowReorder, onTreeRowDrop, canDropTreeRow, enableTreeSiblingOrdering, enableTreeRootDrop]
  );
}

interface InjectedColumns<TData extends RowData> {
  columns: LedgerMeta<TData>["columns"];
  /**
   * The consumer's pinning with the injected columns pinned first.
   */
  columnPinning: ColumnPinningState;
  /**
   * `onColumnPinningChange` as TanStack calls it: the consumer's slice never sees an injected id.
   */
  setColumnPinning: (updater: Updater<ColumnPinningState>) => void;
}

/**
 * The columns TanStack is handed: the consumer's, filtered by breakpoint, with the row-drag,
 * selection and expander columns injected — always pinned to the start, invisibly merged over the
 * consumer's pinning slice.
 */
function useInjectedColumns<TData extends RowData>(
  settings: DataTableSettings<TData>,
  withRowDrag: boolean,
  slices: TableSlices
): InjectedColumns<TData> {
  const {
    enableRowSelection,
    rowDragColumn,
    selectionColumn,
    expanderColumn
  } = settings;
  const { columnPinning, setColumnPinning } = slices;
  const responsiveColumns = useResponsiveColumns(settings.columns);
  const withExpanderColumn = hasExpander(settings) && settings.expanderPlacement !== "inline";
  const columns = useMemo(
    () => buildColumns({
      columns: responsiveColumns,
      withRowDrag,
      withSelection: Boolean(enableRowSelection),
      withExpander: withExpanderColumn,
      rowDragColumn,
      selectionColumn,
      expanderColumn
    }),
    [responsiveColumns, withRowDrag, enableRowSelection, withExpanderColumn, rowDragColumn, selectionColumn, expanderColumn]
  );
  const mergedColumnPinning = useMemo<ColumnPinningState>(() => {
    const internal: string[] = [];

    if (withRowDrag) {
      internal.push(ROW_DRAG_COLUMN_ID);
    }

    if (enableRowSelection) {
      internal.push(SELECTION_COLUMN_ID);
    }

    if (withExpanderColumn) {
      internal.push(EXPANDER_COLUMN_ID);
    }

    const start = columnPinning.start.filter(id => !internal.includes(id));

    return { start: [...internal, ...start], end: columnPinning.end };
  }, [columnPinning, withRowDrag, enableRowSelection, withExpanderColumn]);
  // The write side of that invisibility: `column.pin()` resolves against the merged state, so a
  // call on (or alongside) an injected column would land a `ledger:*` id in the consumer's slice
  // — and from there in `onColumnPinningChange` and persisted layout. Internal ids are stripped
  // from the resolved value instead; a write that stripping turns into a no-op keeps the old
  // value's identity, so the uncontrolled state never re-renders for it.
  const setPublicColumnPinning = useCallback((updater: Updater<ColumnPinningState>) => {
    setColumnPinning(old => {
      const next = functionalUpdate(updater, old);
      const start = next.start.filter(id => !isInternalColumn(id));
      const end = next.end.filter(id => !isInternalColumn(id));

      if (start.length === next.start.length && end.length === next.end.length) {
        return next;
      }

      const unchanged = start.length === old.start.length
        && end.length === old.end.length
        && start.every((id, index) => id === old.start[index])
        && end.every((id, index) => id === old.end[index]);

      return unchanged ? old : { end, start };
    });
  }, [setColumnPinning]);

  return {
    columns,
    columnPinning: mergedColumnPinning,
    setColumnPinning: setPublicColumnPinning
  };
}

/**
 * The header's sort toggle, resolved against the sorting slice's own pending value.
 */
function useSortingController(setSorting: TableSlices["setSorting"]): LedgerSortingController {
  return useMemo<LedgerSortingController>(
    () => {
      return {
        toggle: (spec, multi) => setSorting(previous => nextSorting(previous, spec, multi))
      };
    },
    [setSorting]
  );
}

interface LedgerParts<TData extends RowData> {
  activeRow: LedgerMeta<TData>["activeRow"];
  columns: LedgerMeta<TData>["columns"];
  sorting: LedgerSortingController;
  editing: LedgerEditingController;
  selection: LedgerSelectionController;
  expansion: LedgerExpansionController;
  rowOrdering: LedgerMeta<TData>["rowOrdering"];
  releasedColumns: LedgerMeta<TData>["releasedColumns"];
}

/**
 * The keyboard-reachable current row (docs/rows.md#active-row), as the render layer reads it.
 */
function useActiveRow<TData extends RowData>(
  { enableActiveRow }: DataTableSettings<TData>,
  { activeRowId, setActiveRowId }: TableSlices
): LedgerMeta<TData>["activeRow"] {
  return useMemo(
    () => {
      return {
        enabled: enableActiveRow !== false,
        id: activeRowId,
        set: setActiveRowId,
        canActivate: typeof enableActiveRow === "function" ? enableActiveRow : everyRow
      };
    },
    [enableActiveRow, activeRowId, setActiveRowId]
  );
}

/**
 * Ledger's private state, carried to the render layer through `table.options.meta.ledger`.
 */
function useLedgerMeta<TData extends RowData>(
  settings: DataTableSettings<TData>,
  { filtering }: TableSlices,
  {
    activeRow,
    columns,
    sorting,
    editing,
    selection,
    expansion,
    rowOrdering,
    releasedColumns
  }: LedgerParts<TData>
): LedgerInternalMeta<TData> {
  const {
    editTrigger,
    enableEditing,
    onEditCommit,
    onRowEditCommit,
    renderDetailPanel,
    expanderPlacement,
    enableExpandAll,
    getRowLoading,
    getRowTreeMeta,
    getRowLabel,
    enableColumnOrdering,
    enableColumnResizing,
    enablePagination
  } = settings;
  const selectAllScope: "page" | "all"
    = enablePagination || settings.paginationMode === "server" ? "page" : "all";

  return useMemo(
    () => {
      return {
        columns,
        sorting,
        selection,
        expansion,
        editing,
        filtering,
        releasedColumns,
        editTrigger,
        enableEditing,
        onEditCommit,
        onRowEditCommit,
        renderDetailPanel,
        expansionConfig: {
          placement: expanderPlacement,
          enableExpandAll: enableExpandAll ?? true,
          getRowLoading,
          getRowTreeMeta
        },
        selectAllScope,
        getRowLabel,
        activeRow,
        enableColumnOrdering,
        enableColumnResizing,
        enablePagination,
        rowOrdering
      };
    },
    [
      columns,
      sorting,
      selection,
      expansion,
      editing,
      filtering,
      releasedColumns,
      editTrigger,
      enableEditing,
      onEditCommit,
      onRowEditCommit,
      renderDetailPanel,
      expanderPlacement,
      enableExpandAll,
      getRowLoading,
      getRowTreeMeta,
      selectAllScope,
      getRowLabel,
      activeRow,
      enableColumnOrdering,
      enableColumnResizing,
      enablePagination,
      rowOrdering
    ]
  );
}

/**
 * Server pagination's auto-reset (docs/state.md): a new sort or filter sends the page back to the
 * first, unless `tableOptions` turns the reset off.
 */
function useServerPageReset<TData extends RowData>(settings: DataTableSettings<TData>, slices: TableSlices): void {
  const {
    columnFilters,
    globalFilter,
    sorting,
    setPagination
  } = slices;
  const serverPagination = settings.paginationMode === "server";
  const shouldAutoResetPageIndex
    = settings.tableOptions?.autoResetAll ?? settings.tableOptions?.autoResetPageIndex ?? true;
  const previousResetInputs = useRef({
    columnFilters,
    globalFilter,
    sorting
  });

  useEffect(() => {
    const previous = previousResetInputs.current;
    const inputsChanged
      = previous.columnFilters !== columnFilters
        || previous.globalFilter !== globalFilter
        || previous.sorting !== sorting;
    previousResetInputs.current = {
      columnFilters,
      globalFilter,
      sorting
    };

    if (!serverPagination || !shouldAutoResetPageIndex || !inputsChanged) {
      return;
    }

    setPagination(previous => previous.pageIndex === 0 ? previous : { ...previous, pageIndex: 0 });
  }, [
    columnFilters,
    globalFilter,
    sorting,
    serverPagination,
    setPagination,
    shouldAutoResetPageIndex
  ]);
}

/**
 * The slices as TanStack takes them: each value in `state`, each setter as its `onXChange`.
 */
function sliceOptions<TData extends RowData>(slices: TableSlices, injected: InjectedColumns<TData>) {
  return {
    state: {
      sorting: slices.sorting,
      columnFilters: slices.columnFilters,
      globalFilter: slices.globalFilter,
      pagination: slices.pagination,
      rowSelection: slices.rowSelection,
      expanded: slices.expanded,
      columnVisibility: slices.columnVisibility,
      columnPinning: injected.columnPinning,
      columnOrder: slices.columnOrder,
      columnSizing: slices.columnSizing,
      grouping: slices.grouping,
      rowPinning: slices.rowPinning
    },
    onSortingChange: slices.setSorting,
    onColumnFiltersChange: slices.setColumnFilters,
    onGlobalFilterChange: slices.setGlobalFilter,
    onPaginationChange: slices.setPagination,
    onRowSelectionChange: slices.setRowSelection,
    onExpandedChange: slices.setExpanded,
    onColumnVisibilityChange: slices.setColumnVisibility,
    onColumnPinningChange: injected.setColumnPinning,
    onColumnOrderChange: slices.setColumnOrder,
    onColumnSizingChange: slices.setColumnSizing,
    onGroupingChange: slices.setGrouping,
    onRowPinningChange: slices.setRowPinning
  } satisfies Partial<TableOptions<LedgerFeatures, TData>>;
}

interface ManagedParts<TData extends RowData> {
  features: LedgerFeatures;
  slices: TableSlices;
  injected: InjectedColumns<TData>;
  ledger: LedgerInternalMeta<TData>;
}

/**
 * The options ledger manages, laid over `tableOptions` (docs/state.md): what ledger owns, and the
 * client/server translation into TanStack's manual flags.
 */
function managedOptions<TData extends RowData>(
  settings: DataTableSettings<TData>,
  {
    features,
    slices,
    injected,
    ledger
  }: ManagedParts<TData>
) {
  const {
    data,
    getRowId,
    defaultColumn,
    getSubRows,
    getRowCanExpand,
    renderDetailPanel,
    rowCount,
    tableOptions
  } = settings;
  const serverPagination = settings.paginationMode === "server";
  /**
   * v9 runs the paginated row model unless the factory is absent or `manualPagination` is set
   * (`getRowModel` → `getPrePaginatedRowModel`). The factory is part of the canonical feature
   * set and features are read once at mount, so the switch that stays reactive is this one:
   * with pagination off every row has to reach the body, which is the same short-circuit the
   * server mode takes. It is inert elsewhere — `paginateExpandedRows` defaults to `true`, so
   * the expanded row model is unaffected, and the upstream page-reset default it also gates is
   * meaningless while there are no pages.
   */
  const bypassPaginatedRowModel = serverPagination || !settings.enablePagination;

  return {
    data,
    columns: injected.columns,
    features,
    ...getRowId && { getRowId },
    ...defaultColumn && { defaultColumn },
    initialState: resetTargets(settings),
    ...sliceOptions(slices, injected),
    enableSorting: settings.enableSorting,
    enableMultiSort: settings.enableMultiSort,
    enableSortingRemoval: settings.enableSortingRemoval,
    enableColumnFilters: settings.enableColumnFilters,
    enableGlobalFilter: settings.enableGlobalFilter,
    enableRowSelection: settings.enableRowSelection,
    enableMultiRowSelection: settings.enableMultiRowSelection,
    enableColumnPinning: settings.enableColumnPinning,
    enableHiding: settings.enableHiding,
    enableGrouping: settings.enableGrouping,
    enableRowPinning: settings.enableRowPinning,
    enableCellSpanning: settings.enableCellSpanning,
    enableExpanding: hasExpander(settings) || settings.enableGrouping,
    ...getSubRows && { getSubRows },
    ...(getRowCanExpand ?? (renderDetailPanel ? everyRow : undefined)) && {
      getRowCanExpand: getRowCanExpand ?? everyRow
    },
    manualSorting: settings.sortingMode === "server",
    manualFiltering: settings.filterMode === "server",
    manualPagination: bypassPaginatedRowModel,
    ...serverPagination && rowCount !== undefined && { rowCount },
    ...serverPagination && {
      // `autoResetAll` outranks `autoResetPageIndex` inside TanStack. Consume it here so the
      // deterministic server reset remains authoritative, while preserving its only other
      // upstream effects through the feature-specific options.
      autoResetAll: undefined,
      autoResetExpanded: tableOptions?.autoResetAll ?? tableOptions?.autoResetExpanded,
      autoResetSorting: tableOptions?.autoResetAll ?? tableOptions?.autoResetSorting,
      autoResetPageIndex: false
    },
    meta: { ...tableOptions?.meta, ledger }
  } satisfies Partial<TableOptions<LedgerFeatures, TData>>;
}

export function useDataTable<TData extends RowData>(options: UseDataTableOptions<TData>): TableInstance<TData> {
  const settings = withDefaults(options);
  // The feature set: canonical modules + the consumer's filterFns, fixed at mount.
  const [features] = useState<LedgerFeatures>(() => buildLedgerFeatures(options.filterFns));

  warnReservedFilterFns(options);

  const slices = useTableSlices(options);
  // Rows, definitions and the gate as the render that reached the screen left them: everything the
  // editing paths decide with is resolved from here, never from the shared core, which carries
  // whatever pass ran last — a discarded one included (see `use-committed-table.ts`).
  const [committed, captureCommitted] = useCommittedTable<TData>();
  const editing = useEditingController(settings, committed, slices);
  const [selection, expansion, captureRows] = useRowCommands<TData>(slices.setRowSelection, slices.setExpanded);
  const sorting = useSortingController(slices.setSorting);
  const rowOrdering = useRowOrdering(settings, slices);
  const injected = useInjectedColumns(settings, rowOrdering.enabled, slices);
  const [releasedColumns] = useState(createReleasedColumns);
  const activeRow = useActiveRow(settings, slices);
  const ledger = useLedgerMeta(settings, slices, {
    activeRow,
    columns: injected.columns,
    sorting,
    editing,
    selection,
    expansion,
    rowOrdering,
    releasedColumns
  });

  warnMissingRowId(settings);
  useColumnsIdentityWarning(options.columns);
  useServerPageReset(settings, slices);

  const managed = managedOptions(settings, {
    features,
    slices,
    injected,
    ledger
  });

  warnManagedOverrides(settings, managed);

  const table = useTable<LedgerFeatures, TData>({ ...options.tableOptions, ...managed } as TableOptions<LedgerFeatures, TData>);

  /**
   * What the editing paths and the row commands answer from. v9's `useTable` returns a fresh
   * wrapper whenever options or state change — `useMemo(() => ({ ...table, options, state }))` —
   * so neither that wrapper nor the shared core beneath it can be read at event time: a
   * transition React renders and then throws away leaves the core holding options nothing on
   * screen is using, and a commit would then be gated by an `enableEditing` the user never saw.
   *
   * Taken in the insertion phase, which is the commit — a render React throws away never reaches
   * one, so it never gets to say what the editing paths saw — and before every layout effect, so
   * a session boundary or an editor registration already sees this render's answers.
   */
  useInsertionEffect(() => {
    captureCommitted(table, {
      enableEditing: settings.enableEditing,
      hasCommitHandler: Boolean(settings.editMode === "row" ? settings.onRowEditCommit : settings.onEditCommit)
    });
    captureRows(table);
  });

  usePersistWriter(options.persistState, {
    sorting: slices.sorting,
    columnFilters: slices.columnFilters,
    globalFilter: slices.globalFilter,
    pagination: slices.pagination,
    columnVisibility: slices.columnVisibility,
    columnPinning: slices.columnPinning,
    columnOrder: slices.columnOrder,
    columnSizing: slices.columnSizing,
    grouping: slices.grouping
  });

  return table;
}
