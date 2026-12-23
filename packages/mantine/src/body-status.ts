import type { RowData } from "@tanstack/react-table";

import type { DataTableBaseProps } from "./data-table-props";
import type { LoadMoreRetry } from "./load-more-retry";
import type { TableInstance } from "./types";

/**
 * The body's status (docs/rows.md#loading-empty-and-error-states, docs/accessibility.md): what it
 * shows — rows, skeletons, the empty or the error panel — and how the ARIA table counts the rows.
 */
import { visibleFooterGroups } from "./table-footer";

/**
 * What the body shows, and how the ARIA table counts its rows.
 */
export interface BodyStatus {
  rowsLength: number;
  /**
   * Rows are on their way and none are here: skeleton rows stand for them.
   */
  showsSkeleton: boolean;
  errorActive: boolean;
  isEmpty: boolean;
  /**
   * Zero rows with an active filter is "nothing matched", not "no data" — a different message.
   */
  filtersActive: boolean;
  paginationEnabled: boolean;
  skeletonRowCount: number;
  /**
   * No header region means no header rows — every aria-rowindex downstream counts from 0.
   */
  headerRowCount: number;
  bodyAriaRowCount: number;
  ariaRowCount: number;
  footerAriaRowIndexStart: number;
}

export function bodyStatus<TData extends RowData>(
  table: TableInstance<TData>,
  presentation: DataTableBaseProps<TData>,
  displayRowCount: number,
  loadMoreRetry: LoadMoreRetry
): BodyStatus {
  const { loading, error } = presentation;
  const tableState = table.state;
  const rowsLength = table.getRowModel().rows.length;
  const errorActive = Boolean(error) && !loading;
  const isEmpty = !loading && !errorActive && rowsLength === 0;
  const showsSkeleton = loading === true && displayRowCount === 0;
  const skeletonRowCount = Math.min(Math.max(tableState.pagination.pageSize, 3), 12);
  const headerRowCount = presentation.withColumnHeaders === false ? 0 : table.getHeaderGroups().length;
  // The empty and error panels are a row of their own, after the body's last.
  const bodyAriaRowCount
    = showsSkeleton
      ? skeletonRowCount
      : displayRowCount + (loadMoreRetry.row ? 1 : 0) + (isEmpty || errorActive ? 1 : 0);
  // The rendered rows, not every mirrored header level — `aria-rowcount` must match the DOM.
  const footerRowCount = visibleFooterGroups(table).length;

  return {
    rowsLength,
    showsSkeleton,
    errorActive,
    isEmpty,
    filtersActive: tableState.columnFilters.length > 0 || tableState.globalFilter !== "",
    paginationEnabled: table.options.meta?.ledger?.enablePagination === true,
    skeletonRowCount,
    headerRowCount,
    bodyAriaRowCount,
    ariaRowCount: headerRowCount + bodyAriaRowCount + footerRowCount,
    footerAriaRowIndexStart: headerRowCount + bodyAriaRowCount + 1
  };
}
