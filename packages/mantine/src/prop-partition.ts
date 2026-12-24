/**
 * How a table's props are partitioned (docs/api.md): which are `useDataTable`'s behaviour options
 * in sugar mode, which of the presentation the table itself reads, and what is left for the root
 * element.
 */
import type { BoxProps, ElementProps, StylesApiProps } from "@mantine/core";
import type { RowData } from "@tanstack/react-table";

import type { DataTableBaseProps, DataTableFactory, DataTableProps, WithoutTableOptions } from "./data-table-props";
import type { UseDataTableOptions } from "./types";

import { warnOnce } from "./env";

const OPTION_KEYS = [
  "data",
  "columns",
  "getRowId",
  "getRowLabel",
  "enableSorting",
  "enableMultiSort",
  "enableSortingRemoval",
  "enableColumnFilters",
  "enableGlobalFilter",
  "enablePagination",
  "enableRowSelection",
  "enableMultiRowSelection",
  "enableColumnResizing",
  "enableColumnPinning",
  "enableColumnOrdering",
  "enableHiding",
  "enableEditing",
  "enableGrouping",
  "enableRowPinning",
  "enableCellSpanning",
  "getSubRows",
  "getRowCanExpand",
  "getRowLoading",
  "getRowTreeMeta",
  "enableExpandAll",
  "expanderPlacement",
  "renderDetailPanel",
  "selectionColumn",
  "expanderColumn",
  "enableRowOrdering",
  "onRowReorder",
  "onTreeRowDrop",
  "canDropTreeRow",
  "enableTreeSiblingOrdering",
  "enableTreeRootDrop",
  "rowDragColumn",
  "sortingMode",
  "filterMode",
  "paginationMode",
  "rowCount",
  "editTrigger",
  "editMode",
  "onEditCommit",
  "onRowEditCommit",
  "editingRowId",
  "onEditingRowIdChange",
  "enableActiveRow",
  "activeRowId",
  "defaultActiveRowId",
  "onActiveRowIdChange",
  "sorting",
  "defaultSorting",
  "onSortingChange",
  "columnFilters",
  "defaultColumnFilters",
  "onColumnFiltersChange",
  "globalFilter",
  "defaultGlobalFilter",
  "onGlobalFilterChange",
  "pagination",
  "defaultPagination",
  "onPaginationChange",
  "rowSelection",
  "defaultRowSelection",
  "onRowSelectionChange",
  "expanded",
  "defaultExpanded",
  "onExpandedChange",
  "columnVisibility",
  "defaultColumnVisibility",
  "onColumnVisibilityChange",
  "columnPinning",
  "defaultColumnPinning",
  "onColumnPinningChange",
  "columnOrder",
  "defaultColumnOrder",
  "onColumnOrderChange",
  "columnSizing",
  "defaultColumnSizing",
  "onColumnSizingChange",
  "grouping",
  "defaultGrouping",
  "onGroupingChange",
  "rowPinning",
  "defaultRowPinning",
  "onRowPinningChange",
  "editingCell",
  "onEditingCellChange",
  "persistState",
  "defaultColumn",
  "filterFns",
  "tableOptions"
] as const satisfies ReadonlyArray<keyof UseDataTableOptions<RowData>>;

/**
 * Compile-time exhaustiveness: adding an option without listing it above is a type error.
 */
type MissingOptionKeys = Exclude<keyof UseDataTableOptions<RowData>, (typeof OPTION_KEYS)[number]>;

type AssertNever<T extends never> = T;

// AssertNever<MissingOptionKeys> is `never` while the list is exhaustive; a forgotten key turns
// it into a constraint violation right here.
const OPTION_KEY_SET: ReadonlySet<string> = new Set<AssertNever<MissingOptionKeys> | string>(OPTION_KEYS);

export interface PartitionedProps<TData extends RowData> {
  options: UseDataTableOptions<TData>;
  presentation: DataTableBaseProps<TData>;
}

export function partitionProps<TData extends RowData>(
  props: DataTableBaseProps<TData> & (UseDataTableOptions<TData> | WithoutTableOptions<TData>)
): PartitionedProps<TData> {
  const options: Record<string, unknown> = {};
  const presentation: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(props)) {
    (OPTION_KEY_SET.has(key) ? options : presentation)[key] = value;
  }

  // The partition is exhaustive by construction (see the AssertNever check above).
  return {
    options: options as unknown as UseDataTableOptions<TData>,
    presentation: presentation as DataTableBaseProps<TData>
  };
}

/**
 * Says once, in development, which options of `props` do nothing beside the instance it gives: a
 * type error there, so met only where no type is read.
 */
export function warnOfIdleOptions<TData extends RowData>(props: DataTableProps<TData>): void {
  const idle = OPTION_KEYS.filter(key => props[key] !== undefined);

  if (idle.length > 0) {
    const named = idle.join(", ");

    warnOnce(
      `idle-options: ${named}`,
      `${named} ${idle.length === 1 ? "does" : "do"} nothing beside "table" — give what useDataTable reads to useDataTable (docs/api.md#datatablepropstdata).`
    );
  }
}

/**
 * The presentation props the table reads itself, which never reach a DOM node.
 */
const TABLE_PROP_KEYS = [
  "striped",
  "stripedColor",
  "highlightOnHover",
  "highlightOnHoverColor",
  "withTableBorder",
  "withColumnBorders",
  "withRowBorders",
  "withBottomBorder",
  "borderColor",
  "radius",
  "size",
  "rowHeight",
  "verticalSpacing",
  "horizontalSpacing",
  "tabularNums",
  "tableMinWidth",
  "scrollingMinWidth",
  "scrollbars",
  "columnMinSizeFromHeader",
  "columnGrow",
  "virtualizedRows",
  "virtualizedColumns",
  "initialScroll",
  "onEndReached",
  "endReachedOffset",
  "loadingMore",
  "loadMoreError",
  "loading",
  "loadingRowCount",
  "emptyState",
  "error",
  "onRetry",
  "withColumnHeaders",
  "withPaginationBar",
  "pageSizeOptions",
  "onReleasedColumnsChange",
  "renderFullWidthRow",
  "listView",
  "renderListRow",
  "onRowClick",
  "onRowActivate",
  "onRowDoubleClick",
  "onRowContextMenu",
  "rowProps",
  "headerRowProps",
  "footerRowProps",
  "viewportProps",
  "labels",
  "icons",
  "handleRef"
] as const satisfies ReadonlyArray<keyof DataTableBaseProps<RowData>>;

type TableProps = Omit<
  DataTableBaseProps<RowData>,
  keyof BoxProps | keyof StylesApiProps<DataTableFactory> | keyof ElementProps<"div"> | "ref"
>;

type MissingTablePropKeys = Exclude<keyof TableProps, (typeof TABLE_PROP_KEYS)[number]>;

/**
 * Everything kept off the root element: the table's own props, the Styles API's (resolved into
 * the root's `className` and `style` instead), the root's `ref`, and the ARIA name — the ARIA table
 * is `main`, not the root, and a name left on the root would describe a roleless wrapper and never
 * reach the table.
 */
const NOT_FOR_THE_ROOT: ReadonlySet<string> = new Set<AssertNever<MissingTablePropKeys> | string>([
  ...TABLE_PROP_KEYS,
  "classNames",
  "styles",
  "unstyled",
  "vars",
  "className",
  "style",
  "attributes",
  "ref",
  "aria-label",
  "aria-labelledby",
  "aria-describedby"
]);

/**
 * What the presentation leaves for the root element.
 */
export function rootElementProps<TData extends RowData>(
  presentation: DataTableBaseProps<TData>
): Omit<BoxProps & ElementProps<"div">, "ref"> {
  const props: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(presentation)) {
    if (!NOT_FOR_THE_ROOT.has(key)) {
      props[key] = value;
    }
  }

  return props;
}
