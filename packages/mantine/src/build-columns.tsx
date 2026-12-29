/**
 * Column preprocessing for `useDataTable`: inject the selection and expander columns (pinned
 * left, fixed width, excluded from every data feature) and derive `filterFn`s from
 * `meta.filter` variants for columns that declare none themselves.
 */
import type { RowData } from "@tanstack/react-table";

import type { Column, ColumnDef, TableInstance } from "./types";

import { ExpanderCell, ExpanderHeaderCell } from "./expander";
import { filterFnByVariant } from "./filter-fns";
import { RowDragCell } from "./row-drag-handle";
import { SelectionCell, SelectionHeaderCell } from "./selection";

export const ROW_DRAG_COLUMN_ID = "ledger:row-drag";
export const SELECTION_COLUMN_ID = "ledger:select";
export const EXPANDER_COLUMN_ID = "ledger:expander";

/**
 * Whether `columnId` is one ledger injects — the drag handle, the selection box, the expander — which a
 * host that reads a row's cells leaves to ledger (docs/columns.md#injected-columns).
 */
export function isInjectedColumn(columnId: string): boolean {
  return columnId === ROW_DRAG_COLUMN_ID || columnId === SELECTION_COLUMN_ID || columnId === EXPANDER_COLUMN_ID;
}

/**
 * Human-readable column title for every plain-text surface — the columns panel, CSV headers,
 * filter and editor field names. An explicit `meta.label` wins; otherwise the string `header`;
 * a render-function header falls back to the column id, which is why such columns should
 * declare a `meta.label`.
 */
export function columnHeaderText<TData extends RowData>(column: Column<TData, unknown>): string {
  const { header, meta } = column.columnDef;

  return meta?.label ?? (typeof header === "string" ? header : column.id);
}

export interface BuildColumnsInput<TData extends RowData> {

  columns: Array<ColumnDef<TData, any>>;
  withRowDrag: boolean;
  withSelection: boolean;
  withExpander: boolean;
  rowDragColumn?: Partial<ColumnDef<TData, unknown>>;
  selectionColumn?: Partial<ColumnDef<TData, unknown>>;
  expanderColumn?: Partial<ColumnDef<TData, unknown>>;
}

/**
 * Author-declared sizing, snapshotted per leaf definition BEFORE TanStack merges its default
 * column def (size 150, minSize 20) into every `column.columnDef` — after that merge, "the
 * author declared no size" is indistinguishable from "the author chose 150". The width engine
 * (docs/sizing.md) reads this registry through the per-column meta clone created below.
 */
export interface RawColumnSizing {
  size: number | undefined;
  minSize: number | undefined;
  maxSize: number | undefined;
}

const rawSizingByMeta = new WeakMap<object, RawColumnSizing>();

export function rawColumnSizing(columnDef: { meta?: object }): RawColumnSizing | undefined {
  return columnDef.meta ? rawSizingByMeta.get(columnDef.meta) : undefined;
}

/**
 * The injected columns whose cells are ledger's own, by their meta clone.
 */
const ownCellsByMeta = new WeakSet<object>();

/**
 * Whether a column's cells may say where their row stands, and so are drawn again as it moves
 * (docs/columns.md#when-a-cell-is-drawn-again): those of a display column, which has no value to draw and may as
 * well draw the row's number. The cell of any other column draws its row's value, wherever the row stands, and
 * ledger's own controls say nothing of it either.
 */
export function followsPlace<TData extends RowData>({ accessorFn, columnDef }: Column<TData, unknown>): boolean {
  return accessorFn === undefined && (columnDef.meta === undefined || !ownCellsByMeta.has(columnDef.meta));
}

/**
 * The per-column `enableResizing` knob rides ledger's `ColumnDef` alias — the TanStack module
 * that would declare it (`columnResizingFeature`) is deliberately unregistered — so reads off
 * the resolved instance definition narrow here.
 */
export function columnEnableResizing(columnDef: object): boolean | undefined {
  return (columnDef as { enableResizing?: boolean }).enableResizing;
}

/**
 * The per-column `enableOrdering` knob rides ledger's `ColumnDef` alias — TanStack owns the
 * `columnOrder` state slice but no switch for the reorder affordance — so reads off the resolved
 * instance definition narrow here.
 */
export function columnEnableOrdering(columnDef: object): boolean | undefined {
  return (columnDef as { enableOrdering?: boolean }).enableOrdering;
}

/**
 * Whether `column` participates in drag reordering (header drag and `DataTable.ColumnsPanel`).
 * Injected columns and columns declaring `enableOrdering: false` stay fixed in their slot.
 */
export function isColumnOrderable<TData extends RowData>(column: Column<TData, unknown>): boolean {
  return !isInjectedColumn(column.id) && columnEnableOrdering(column.columnDef) !== false;
}

/**
 * An injected column is an ordinary def, so an override is an ordinary merge — the author's keys
 * win over ledger's defaults. The id alone is reserved: `isInjectedColumn` is how the render
 * layer recognizes these columns (centered content, stop-propagation, excluded from CSV and the
 * columns panel), so it is reapplied last.
 */
function injectedColumn<TData extends RowData>(
  defaults: ColumnDef<TData, any>,
  override: Partial<ColumnDef<TData, unknown>> | undefined
): ColumnDef<TData, any> {
  const column = processLeaf(
    override
      ? {
          ...defaults,
          ...override,
          id: defaults.id
        } as ColumnDef<TData, any>
      : defaults
  );

  if (override?.cell === undefined) {
    ownCellsByMeta.add(column.meta!);
  }

  return column;
}

export function buildColumns<TData extends RowData>({
  columns,
  withRowDrag,
  withSelection,
  withExpander,
  rowDragColumn,
  selectionColumn,
  expanderColumn
}: BuildColumnsInput<TData>): Array<ColumnDef<TData, any>> {
  const result: Array<ColumnDef<TData, any>> = [];

  if (withRowDrag) {
    // The injected columns declare no sizing: the width engine sizes them by the table's
    // `size` (docs/sizing.md), and an override's own bounds win bound by bound.
    result.push(injectedColumn<TData>({
      id: ROW_DRAG_COLUMN_ID,
      enableSorting: false,
      enableHiding: false,
      enableResizing: false,
      enableOrdering: false,
      enableColumnFilter: false,
      enableGlobalFilter: false,
      enableGrouping: false,
      // A header with nothing to say: the handles below explain themselves, and the drag
      // column offers no all-rows action the way selection's header checkbox does.
      header: () => null,
      cell: ({ row, table }) => <RowDragCell row={row} table={table as TableInstance<TData>} />
    }, rowDragColumn));
  }

  if (withSelection) {
    result.push(injectedColumn<TData>({
      id: SELECTION_COLUMN_ID,
      enableSorting: false,
      enableHiding: false,
      enableResizing: false,
      enableOrdering: false,
      enableColumnFilter: false,
      enableGlobalFilter: false,
      enableGrouping: false,
      // Contexts carry the core `Table` type, but the runtime object IS the adapter-augmented
      // instance — the assertion narrows the type to what actually exists.
      header: ({ table }) => <SelectionHeaderCell table={table as TableInstance<TData>} />,
      cell: ({ row }) => <SelectionCell row={row} />
    }, selectionColumn));
  }

  if (withExpander) {
    result.push(injectedColumn<TData>({
      id: EXPANDER_COLUMN_ID,
      enableSorting: false,
      enableHiding: false,
      enableResizing: false,
      enableOrdering: false,
      enableColumnFilter: false,
      enableGlobalFilter: false,
      enableGrouping: false,
      header: ({ table }) => <ExpanderHeaderCell table={table as TableInstance<TData>} />,
      cell: ({ row, table }) => (
        <ExpanderCell
          loading={(table as TableInstance<TData>).options.meta?.ledger?.expansionConfig.getRowLoading?.(row) ?? false}
          row={row}
        />
      )
    }, expanderColumn));
  }

  for (const column of columns) {
    result.push(processColumn(column));
  }

  return result;
}

/**
 * Group definitions recurse so every LEAF gets processed — its raw sizing registered and its
 * `meta.filter` variant mapped.
 */
function processColumn<TData extends RowData>(column: ColumnDef<TData, any>): ColumnDef<TData, any> {
  if ("columns" in column && Array.isArray(column.columns)) {
    return { ...column, columns: column.columns.map(child => processColumn(child)) };
  }

  return processLeaf(column);
}

function processLeaf<TData extends RowData>(column: ColumnDef<TData, any>): ColumnDef<TData, any> {
  // A fresh meta clone per leaf keys the raw-sizing registry (and survives TanStack's merge).
  const meta = { ...column.meta };
  rawSizingByMeta.set(meta, {
    size: column.size,
    minSize: column.minSize,
    maxSize: column.maxSize
  });

  return withVariantFilterFn({ ...column, meta });
}

function withVariantFilterFn<TData extends RowData>(column: ColumnDef<TData, any>): ColumnDef<TData, any> {
  const filter = column.meta?.filter;

  if (!filter || typeof filter === "function" || column.filterFn) {
    return column;
  }

  const variant = typeof filter === "string" ? filter : filter.variant;

  return { ...column, filterFn: filterFnByVariant[variant] };
}
