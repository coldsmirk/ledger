import type { MantineSize } from "@mantine/core";
import type { RowData } from "@tanstack/react-table";
import type { CSSProperties } from "react";

import type { DataTableLabels } from "./labels";
import type { TableInstance } from "./types";

/**
 * The pagination bar: summary on the start side, rows-per-page and page controls on the end
 * side. One core rendering, two skins — the built-in bar (inside <DataTable>, styled through the
 * Styles API) and the standalone `DataTable.Pagination` compound for custom placement.
 * TanStack's 0-based `pageIndex` converts to Mantine `Pagination`'s 1-based `value` here and
 * nowhere else.
 */
import { Group, Pagination, Select, Text, useProps } from "@mantine/core";
import clsx from "clsx";
import { useId } from "react";

import { useDataTableContext } from "./context";
import { resolveLabels } from "./labels";
import { SIZES } from "./size";

export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

const CONTROL_LABELS = {
  first: "firstPage",
  previous: "previousPage",
  next: "nextPage",
  last: "lastPage"
} as const satisfies Record<string, keyof DataTableLabels>;

interface PaginationBarCoreProps<TData extends RowData> {
  table: TableInstance<TData>;
  labels: DataTableLabels;
  pageSizeOptions: number[];
  /**
   * The table's size: the words at its type, the controls at its control size (`size.ts`).
   */
  size: MantineSize;
  className?: string;
  style?: CSSProperties;
}

function PaginationBarCore<TData extends RowData>({
  table,
  labels,
  pageSizeOptions,
  size,
  className,
  style
}: PaginationBarCoreProps<TData>) {
  const pageSizeLabelId = useId();
  const { pageIndex, pageSize } = table.atoms.pagination.get();
  // `options.rowCount` (server mode) wins inside TanStack; client mode counts pre-paginated rows.
  const total = table.getRowCount();
  const pageCount = Math.max(1, table.getPageCount());
  const from = total === 0 ? 0 : pageIndex * pageSize + 1;
  const to = Math.min(total, (pageIndex + 1) * pageSize);
  // The size on screen is always offerable, whoever set it: a controlled `pagination` (or a
  // persisted one) may hold a size the author never listed, and a Select whose value is absent
  // from its data renders blank. Always de-duplicated and ascending, so the list a reader sees
  // does not depend on how the current size got there.
  const sizeOptions = [...new Set([...pageSizeOptions, pageSize])].toSorted((left, right) => left - right);

  return (
    <Group className={className} gap="md" justify="space-between" style={style} wrap="wrap">
      <Text c="var(--ledger-color-dimmed)" size={size}>
        {labels.paginationSummary(from, to, total)}
      </Text>

      {/* Narrow, the bar breaks between its blocks — the summary, the page size, the pager — and
          never inside one: unwrapped, the page-size label broke over two lines and the pager
          spilled its last page onto a line of its own. */}
      <Group gap="md" justify="flex-end" wrap="wrap">
        <Group gap="xs" wrap="nowrap">
          {/* The visible text IS the label — pointing at it beats duplicating it into an
              aria-label, which would let the two drift apart (WCAG 2.5.3, label in name). */}
          <Text key="label" c="var(--ledger-color-dimmed)" id={pageSizeLabelId} size={size} style={{ whiteSpace: "nowrap" }}>
            {labels.rowsPerPage}
          </Text>

          <Select
            allowDeselect={false}
            aria-labelledby={pageSizeLabelId}
            data={sizeOptions.map(String)}
            size={SIZES[size].control}
            value={String(pageSize)}
            w={84}
            onChange={value => value !== null && table.setPageSize(Number(value))}
          />
        </Group>

        <Pagination
          // The arrows are glyphs only, so each is named; the page buttons are named by their
          // numbers. All four, since a theme may turn the edge arrows on (`withEdges`), and this
          // prop replaces any `getControlProps` the theme gives Pagination.
          getControlProps={control => { return { "aria-label": labels[CONTROL_LABELS[control]] }; }}
          size={SIZES[size].pagination}
          total={pageCount}
          value={pageIndex + 1}
          onChange={page => table.setPageIndex(page - 1)}
        />
      </Group>
    </Group>
  );
}

/**
 * The built-in bar rendered by <DataTable> (context-styled).
 */
export function PaginationBar<TData extends RowData>({ table, pageSizeOptions }: { table: TableInstance<TData>; pageSizeOptions: number[] }) {
  const {
    labels,
    getStyles,
    size
  } = useDataTableContext();
  const { className, style } = getStyles("paginationBar");

  return (
    <PaginationBarCore
      className={className}
      labels={labels}
      pageSizeOptions={pageSizeOptions}
      size={size}
      style={style}
      table={table}
    />
  );
}

export interface DataTablePaginationProps<TData extends RowData> {
  table: TableInstance<TData>;
  pageSizeOptions?: number[];
  labels?: Partial<DataTableLabels>;
  /**
   * The size of the table the bar stands under (docs/styling.md#size); `sm`, the table's own
   * default, unless said.
   */
  size?: MantineSize;
  className?: string;
  style?: CSSProperties;
}

const paginationDefaultProps = { size: "sm" } satisfies Partial<DataTablePaginationProps<RowData>>;

/**
 * Standalone compound (`DataTable.Pagination`) — place it anywhere, theme it via defaultProps.
 */
export function DataTablePagination<TData extends RowData>(props: DataTablePaginationProps<TData>) {
  const {
    table,
    pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
    labels,
    size,
    className,
    style
  } = useProps("DataTablePagination", paginationDefaultProps, props);

  return (
    <PaginationBarCore
      className={clsx("ledger-pagination-bar", className)}
      labels={resolveLabels(labels)}
      pageSizeOptions={pageSizeOptions}
      size={size}
      style={style}
      table={table}
    />
  );
}
