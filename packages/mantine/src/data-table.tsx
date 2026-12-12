import type {
  BoxProps,
  ElementProps,
  Factory,
  MantineColor,
  MantineRadius,
  MantineSize,
  MantineSpacing,
  StylesApiProps,
  TableTrProps
} from "@mantine/core";
import type { RowData } from "@tanstack/react-table";
import type { Virtualizer } from "@tanstack/react-virtual";
import type { ComponentProps, JSX, MouseEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode, Ref } from "react";

import type { DataTableContextValue } from "./context";
import type { DataAttributes, DataTableElementProps } from "./element-props";
import type { DataTableIcons } from "./icons";
import type { DataTableLabels } from "./labels";
import type { DataTableScrollSnapshot } from "./scroll-snapshot";
import type { VirtualizationConfig } from "./table-body";
import type {
  Column,
  DataTableHandle,
  DataTableScrollbars,
  DataTableScrollOptions,
  HeaderGroup,
  Row,
  TableInstance,
  UseDataTableOptions
} from "./types";
import type { ColumnWindowView } from "./use-column-window";

/**
 * The root component (docs/api.md): a generic Mantine factory with full Styles API,
 * adaptive sizing (the root is a flex column that fills its parent; the ScrollArea is the only
 * elastic region), CSS-variable column geometry, infinite loading, pinned-edge shadows, the
 * built-in pagination bar, and the imperative handle.
 *
 * Sugar mode (`data`/`columns` inline) and hook mode (`table`) render through the same core;
 * the split components below keep the hook call unconditional.
 */
import {
  Box,
  Button,
  createVarsResolver,
  EmptyState,
  genericFactory,
  getFontSize,
  getRadius,
  getThemeColor,
  LoadingOverlay,
  Table as MantineTable,
  ScrollArea,
  useProps,
  useStyles,
  VisuallyHidden
} from "@mantine/core";
import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";

import { isInternalColumn } from "./build-columns";
import { isColumnOrderingEnabled } from "./column-order";
import { DataTableColumnsPanel } from "./columns-panel";
import { DataTableProvider } from "./context";
import { DragInstructions, DragLiveRegion, useDragAnnouncer } from "./drag-announcements";
import { mergeElementProps } from "./element-props";
import { warnOnce } from "./env";
import { resolveIcons } from "./icons";
import { isOwnEvent } from "./interactive";
import { resolveLabels } from "./labels";
import { ledgerCommands } from "./ledger-commands";
import { useLoadMoreRetry } from "./load-more-retry";
import { DataTablePagination, DEFAULT_PAGE_SIZE_OPTIONS, PaginationBar } from "./pagination-bar";
import { RowReorderScope, useRowReorder } from "./row-reorder";
import { captureScrollSnapshot, readScrollSnapshot } from "./scroll-snapshot";
import { DataTableSearch } from "./search";
import { DataTableSelectionBar } from "./selection-bar";
import { DEFAULT_SIZE, SIZES } from "./size";
import { buildDisplayRows, countDisplayRows, TableBody } from "./table-body";
import { TableFooter, tableHasFooter, visibleFooterGroups } from "./table-footer";
import { TableHeader } from "./table-header";
import { computeTreePositions } from "./tree-positions";
import { useAutosizeWidths } from "./use-autosize-widths";
import { useColumnWidths } from "./use-column-widths";
import { DEFAULT_COLUMN_OVERSCAN, useColumnWindow } from "./use-column-window";
import { useDataTable } from "./use-data-table";
import { useRowHeight } from "./use-row-height";
import { useStylesRevision } from "./use-styles-revision";
import { useViewportFit } from "./use-viewport-fit";
import { columnAfterVar, columnStartVar, columnWidthVar, toPx, useEventCallback } from "./utils";

// ------------------------------------------------------------------------------------------------
// Styles API surface
// ----------------------------------------------------------------------------------------------

export type DataTableStylesNames
  = | "root"
    | "main"
    | "header"
    | "scroller"
    | "footer"
    | "table"
    | "thead"
    | "tbody"
    | "tfoot"
    | "headerRow"
    | "headerCell"
    | "headerLabel"
    | "headerActions"
    | "sortIndicator"
    | "resizer"
    | "filterPopover"
    | "row"
    | "cell"
    | "selectionCell"
    | "expanderCell"
    | "detailPanel"
    | "cellEditor"
    | "instantCell"
    | "instantSpinner"
    | "rowDragCell"
    | "rowDragOverlay"
    | "footerRow"
    | "footerCell"
    | "empty"
    | "loaderRow"
    | "loaderRowContent"
    | "loaderRowRetry"
    | "paginationBar";

export interface DataTableCssVariables {
  root:
    | "--ledger-striped-color"
    | "--ledger-hover-color"
    | "--ledger-border-color"
    | "--ledger-radius"
    | "--ledger-font-size"
    | "--ledger-row-height";
}

/**
 * Static kebab-case classes — the styling contract's public selector map (docs/styling.md).
 */
const classes: Record<DataTableStylesNames, string> = {
  root: "ledger-root",
  main: "ledger-main",
  header: "ledger-header",
  scroller: "ledger-scroller",
  footer: "ledger-footer",
  table: "ledger-table",
  thead: "ledger-thead",
  tbody: "ledger-tbody",
  tfoot: "ledger-tfoot",
  headerRow: "ledger-header-row",
  headerCell: "ledger-header-cell",
  headerLabel: "ledger-header-label",
  headerActions: "ledger-header-actions",
  sortIndicator: "ledger-sort-indicator",
  resizer: "ledger-resizer",
  filterPopover: "ledger-filter-popover",
  row: "ledger-row",
  cell: "ledger-cell",
  selectionCell: "ledger-selection-cell",
  expanderCell: "ledger-expander-cell",
  detailPanel: "ledger-detail-panel",
  cellEditor: "ledger-cell-editor",
  instantCell: "ledger-instant-cell",
  instantSpinner: "ledger-instant-spinner",
  rowDragCell: "ledger-row-drag-cell",
  rowDragOverlay: "ledger-row-drag-overlay",
  footerRow: "ledger-footer-row",
  footerCell: "ledger-footer-cell",
  empty: "ledger-empty",
  loaderRow: "ledger-loader-row",
  loaderRowContent: "ledger-loader-row-content",
  loaderRowRetry: "ledger-loader-row-retry",
  paginationBar: "ledger-pagination-bar"
};

/**
 * Every selector the Styles API answers for — the comparison set behind the style revision
 * (`use-styles-revision.ts`). Constant, so the cost is per render and never per row.
 */
const STYLE_SELECTORS = Object.keys(classes) as DataTableStylesNames[];

/**
 * Stable identity for an unoccupied pinned zone — a fresh `[]` would re-run the announcement.
 */
const NO_ARIA_ROWS: never[] = [];

// Mantine styles the EmptyState title as a headline (bright, 600) for full-page empties with
// description and actions; a bare table caption reads better dimmed.
const EMPTY_STATE_STYLES = {
  title: { color: "var(--ledger-color-dimmed)", fontWeight: 500 }
} as const;

// ------------------------------------------------------------------------------------------------
// Props
// ----------------------------------------------------------------------------------------------

export interface DataTableBaseProps<TData extends RowData>
  extends BoxProps,
  StylesApiProps<DataTableFactory>,
  ElementProps<"div"> {
  /**
   * Root element ref (React 19 ref-as-prop; genericFactory components receive it here).
   */
  ref?: Ref<HTMLDivElement>;

  // Mantine Table appearance (forwarded names; striped/hover are rendered by ledger itself
  // through the --ledger-row-bg pipeline so pinned cells always cover them)
  striped?: boolean | "odd" | "even";
  stripedColor?: MantineColor;
  highlightOnHover?: boolean;
  highlightOnHoverColor?: MantineColor;
  withTableBorder?: boolean;
  withColumnBorders?: boolean;
  withRowBorders?: boolean;
  /**
   * The closing line on the body's bottom edge — and under a footer — for a table that stands
   * alone without a frame. Mantine's `Table` leaves a last row on that edge open, so this is off
   * by default; the `withTableBorder` frame closes the table itself and ignores it
   * (docs/styling.md#borders).
   */
  withBottomBorder?: boolean;
  borderColor?: MantineColor;
  /**
   * Corner radius of the table box — header, body, and footer as one rounded, clipping box;
   * the `withTableBorder` frame follows it, so a framed table can be its own card (host
   * vocabulary: `Paper.radius`).
   */
  radius?: MantineRadius;
  /**
   * The table's size (docs/styling.md#size): the type, the cell padding, a row's height and
   * the size of every control drawn in a cell, as one Mantine size — `sm` by default, which is
   * Mantine's own `Table`. The two spacing props override the size's padding when set.
   */
  size?: MantineSize;
  /**
   * Minimum height of body rows — a pixel number (`40`) or any CSS length / variable
   * (`"2.5rem"`, `"var(--row-height)"`), written to `--ledger-row-height` on the root and read
   * by both body cells and the row virtualizer's initial estimate (docs/styling.md#row-height).
   * While set (by prop, `vars`, or an ancestor CSS rule), body cells drop `size`'s default
   * vertical padding unless `verticalSpacing` is set explicitly; headers and footers keep their
   * spacing. Precedent: MUI X DataGrid and AG Grid `rowHeight` / `--ag-row-height`.
   */
  rowHeight?: number | string;
  verticalSpacing?: MantineSpacing;
  horizontalSpacing?: MantineSpacing;
  tabularNums?: boolean;

  /* Layout */
  tableMinWidth?: number | string;
  /**
   * Which axes the table body may scroll on ([sizing.md](../docs/sizing.md#horizontal-only-scrolling)):
   * `"xy"` (default) hosts the body inside a `ScrollArea` so the table fills its container with a
   * fixed header; `"x"` grows the table to its rows' full height and scrolls sideways alone,
   * letting an enclosing page scroll vertically without a nested scroll container. With `"x"`,
   * features that require an internal vertical viewport (`virtualizedRows`, `onEndReached`,
   * `enableRowPinning`, vertical `initialScroll`) do not apply.
   */
  scrollbars?: DataTableScrollbars;
  /**
   * Holds every column at least as wide as its header unless its own `meta.minSizeFromHeader`
   * says otherwise (docs/sizing.md#a-header-held-whole).
   */
  columnMinSizeFromHeader?: boolean;

  /* Scale */
  /**
   * Row virtualization ([virtualization.md](../docs/virtualization.md)): the body renders a
   * measured window of rows between two spacer rows.
   */
  virtualizedRows?: boolean | { estimateHeight?: number; overscan?: number };
  /**
   * Column virtualization ([virtualization.md](../docs/virtualization.md#column-virtualization)):
   * the center zone renders a windowed slice of columns between two spacer cols; pinned columns
   * stay mounted. Widths are the width engine's exact pixels, so there is nothing to estimate.
   */
  virtualizedColumns?: boolean | { overscan?: number };
  /**
   * Mount-only scroll snapshot from an earlier table's `handle.getScrollSnapshot()`
   * ([virtualization.md](../docs/virtualization.md#restoring-scroll-position)).
   *
   * Applied once to the rows the table mounts with (rows arriving later are not scrolled to),
   * best-effort and clamped when the dataset is shorter or the shape version does not match.
   */
  initialScroll?: DataTableScrollSnapshot | null;
  onEndReached?: () => void;
  endReachedOffset?: number;
  loadingMore?: boolean;
  /**
   * The last `onEndReached` load failed — replaces the trailing loader row with the message
   * (`true` uses `labels.loadMoreError`) and a retry button that fires `onEndReached` again. The
   * retry is held from its press until the page is answered, keeping the focus, whether this stays
   * set or is cleared while `loadingMore` ([rows.md](../docs/rows.md#asking-for-the-next-page-again)).
   */
  loadMoreError?: boolean | ReactNode;

  /* State presentation */
  loading?: boolean;
  emptyState?: ReactNode;
  /**
   * Loading the data failed — shows an error panel over the body (`true` uses `labels.error`;
   * a node replaces the message). Takes precedence over the empty state.
   */
  error?: boolean | ReactNode;
  /**
   * Renders a retry button in the error panel.
   */
  onRetry?: () => void;

  /* Chrome */
  /**
   * Renders the column header region. Turning it off takes the header's own affordances with
   * it — sort controls, filter popovers, resize handles, drag reordering — so name the table
   * some other way ([accessibility.md](../docs/accessibility.md)).
   */
  withColumnHeaders?: boolean;
  withPaginationBar?: boolean;
  pageSizeOptions?: number[];

  /* Row interaction */
  /**
   * Optional renderer for rows that span the full table width (for example, inline status,
   * retry, or load-more placeholder rows inside an expanded tree branch). Returning `null` or
   * `undefined` falls back to normal column cells.
   */
  renderFullWidthRow?: (row: Row<TData>) => ReactNode | null | undefined;
  /**
   * A literal primary click on the row. Pointer-only by definition — reach for `onRowActivate`
   * when the intent is "the user chose this row", so the keyboard reaches it too.
   */
  onRowClick?: (row: Row<TData>, event: MouseEvent) => void;
  /**
   * The row was activated, whatever the input device: a primary click, or `Enter` on the
   * current row while `enableActiveRow` is on ([rows.md](../docs/rows.md#active-row)).
   */
  onRowActivate?: (row: Row<TData>, event: MouseEvent | ReactKeyboardEvent) => void;
  onRowDoubleClick?: (row: Row<TData>, event: MouseEvent) => void;
  onRowContextMenu?: (row: Row<TData>, event: MouseEvent) => void;

  /* DOM escape hatches (docs/styling.md#dom-props) */
  /**
   * DOM props for every data row — static, or per row. Synthetic rows (detail panels, loader
   * and skeleton rows) have no `Row` subject and never receive them.
   */
  rowProps?: DataTableElementProps<Omit<TableTrProps, "ref">, Row<TData>>;
  /**
   * DOM props for every header row — static, or per header group (grouped columns render one
   * row per level).
   */
  headerRowProps?: DataTableElementProps<Omit<TableTrProps, "ref">, HeaderGroup<TData>>;
  /**
   * DOM props for every footer row — static, or per footer group.
   */
  footerRowProps?: DataTableElementProps<Omit<TableTrProps, "ref">, HeaderGroup<TData>>;
  /**
   * DOM props for the internal scroll viewport — `onScroll`, `data-*`, extra styles. Host
   * vocabulary: `ScrollArea.viewportProps`. ledger owns its scroll listener, its overscroll
   * behavior and (with `enableActiveRow`) its keyboard handling; those compose rather than
   * being replaced.
   */
  viewportProps?: Omit<ComponentProps<"div">, "ref"> & DataAttributes;

  labels?: Partial<DataTableLabels>;

  /**
   * Replacements for the chrome's glyphs, merged over the defaults per slot — `lucide-react`
   * components slot in as-is (docs/styling.md#icons).
   */
  icons?: Partial<DataTableIcons>;

  /**
   * Imperative handle: `{ table, viewport, scrollToRow, scrollToIndex, scrollToColumn, getScrollSnapshot, startEditing, stopEditing }`.
   */
  handleRef?: Ref<DataTableHandle<TData>>;
}

/**
 * Data source — a discriminated pair: a hook-mode instance XOR inline behavior options.
 */
export type DataTableProps<TData extends RowData = RowData> = DataTableBaseProps<TData>
  & (
    | ({ table: TableInstance<TData> } & { data?: never; columns?: never })
    | ({ table?: never } & UseDataTableOptions<TData>)
  );

export type DataTableFactory = Factory<{
  props: DataTableProps;
  ref: HTMLDivElement;
  stylesNames: DataTableStylesNames;
  vars: DataTableCssVariables;
  signature: <TData extends RowData>(props: DataTableProps<TData>) => JSX.Element;
  staticComponents: {
    Search: typeof DataTableSearch;
    ColumnsPanel: typeof DataTableColumnsPanel;
    Pagination: typeof DataTablePagination;
    SelectionBar: typeof DataTableSelectionBar;
  };
}>;

const defaultProps = {
  striped: false,
  highlightOnHover: false,
  withTableBorder: false,
  withColumnBorders: false,
  withRowBorders: true,
  withBottomBorder: false,
  size: DEFAULT_SIZE,
  tabularNums: false,
  scrollbars: "xy" as DataTableScrollbars,
  columnMinSizeFromHeader: false,
  virtualizedRows: false,
  virtualizedColumns: false,
  endReachedOffset: 240,
  loadingMore: false,
  loading: false,
  withColumnHeaders: true,
  withPaginationBar: true,
  pageSizeOptions: DEFAULT_PAGE_SIZE_OPTIONS
} satisfies Partial<DataTableProps>;

function leafCol(column: { id: string }) {
  return <col key={column.id} style={{ width: `var(${columnWidthVar(column.id)})` }} />;
}

const varsResolver = createVarsResolver<DataTableFactory>(
  (theme, {
    stripedColor,
    highlightOnHoverColor,
    borderColor,
    radius,
    size,
    rowHeight
  }) => {
    return {
      root: {
        "--ledger-striped-color": stripedColor ? getThemeColor(stripedColor, theme) : undefined,
        "--ledger-hover-color": highlightOnHoverColor
          ? getThemeColor(highlightOnHoverColor, theme)
          : undefined,
        // The frame border around header + body lives outside both tables (docs/styling.md).
        "--ledger-border-color": borderColor ? getThemeColor(borderColor, theme) : undefined,
        // Rounds root and frame alike (docs/styling.md); absent, the stylesheet's `0` stands.
        "--ledger-radius": radius === undefined ? undefined : getRadius(radius),
        // The size's type, on the root so every table under it inherits it (docs/styling.md#size).
        "--ledger-font-size": getFontSize(size),
        // Explicit row height, read by body cells and the virtualizer's estimate alike (docs/styling.md#row-height).
        "--ledger-row-height": toPx(rowHeight)
      }
    };
  }
);

// ------------------------------------------------------------------------------------------------
// Option-key partition — sugar mode splits behavior options from presentation props
// ----------------------------------------------------------------------------------------------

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

// ------------------------------------------------------------------------------------------------
// Component
// ----------------------------------------------------------------------------------------------

function DataTableRoot<TData extends RowData>(_props: DataTableProps<TData>) {
  const props = useProps("DataTable", defaultProps as Partial<DataTableProps<TData>>, _props);

  if (props.table) {
    const { table, ...presentation } = props;

    return (
      <DataTableCore
        presentation={presentation as DataTableBaseProps<TData>}
        stylesProps={props}
        table={table}
      />
    );
  }

  return <DataTableFromOptions props={props} />;
}

export const DataTable = genericFactory<DataTableFactory>(DataTableRoot);

interface RoutedProps<TData extends RowData> {
  presentation: DataTableBaseProps<TData>;
  /**
   * Everything the component was given, after `useProps`. The Styles API's callbacks are typed
   * with the component's whole props and Mantine hands them exactly that — so the behaviour half,
   * which the partition below routes to `useDataTable` and keeps off the DOM, still has to reach
   * `useStyles`. Only the DOM partition is `presentation`.
   */
  stylesProps: DataTableProps<TData>;
  table: TableInstance<TData>;
}

/**
 * The rows and the naming column of one committed render, in the shape the handlers that answer
 * for the screen need them (docs/architecture.md).
 */
export interface DisplaySnapshot<TData extends RowData> {
  /**
   * Every row on screen, in display order — pinned top, the page, pinned bottom. What the
   * keyboard steps through and what the announcement counts.
   */
  ordered: Array<Row<TData>>;
  /**
   * The unpinned zone alone, which is what the virtualizer indexes.
   */
  centerRows: Array<Row<TData>>;
  topRows: Array<Row<TData>>;
  bottomRows: Array<Row<TData>>;
  /**
   * The page's own row model — what `scrollToIndex` counts through.
   */
  pageRows: Array<Row<TData>>;
  /**
   * The leading data column, whose accessor names a row for the announcement.
   */
  leadingColumn: Column<TData, unknown> | null;
  /**
   * Detail panels are on, so an expanded row owns a synthetic display item of its own.
   */
  withDetailPanels: boolean;
}

/**
 * Resolve a row against the exact list owned by the virtualizer. Pinned rows are mounted outside
 * that list, so they deliberately have no scroll index.
 */
export function resolveVirtualDisplayIndex<TData extends RowData>(
  snapshot: DisplaySnapshot<TData>,
  rowId: string
): number | null {
  const pinned = [...snapshot.topRows, ...snapshot.bottomRows].some(row => row.id === rowId);

  if (pinned) {
    return null;
  }

  const index = buildDisplayRows(snapshot.centerRows, snapshot.withDetailPanels)
    .findIndex(displayRow => displayRow.kind === "data" && displayRow.row.id === rowId);

  return index === -1 ? null : index;
}

/**
 * Resolves the spoken name of a row for active-row and reorder announcements:
 * 1. `getRowLabel(row)` when non-empty after trimming;
 * 2. the leading visible data column's accessor value when it is a non-empty string or finite
 * number — never `String(object)` (`[object Object]`) and never `row.id`;
 * 3. `labels.rowLabel(displayIndex + 1)`.
 */
function resolveRowLabel<TData extends RowData>(
  row: Row<TData>,
  displayIndex: number,
  leadingColumn: Column<TData, unknown> | null,
  getRowLabel: ((row: Row<TData>) => string) | undefined,
  labels: DataTableLabels
): string {
  if (getRowLabel) {
    const explicit = getRowLabel(row).trim();

    if (explicit !== "") {
      return explicit;
    }
  }

  if (leadingColumn?.accessorFn) {
    const value = leadingColumn.accessorFn(row.original, row.index);

    if (typeof value === "string") {
      const trimmed = value.trim();

      if (trimmed !== "") {
        return trimmed;
      }
    } else if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }

  return labels.rowLabel(displayIndex + 1);
}

function DataTableFromOptions<TData extends RowData>({ props }: { props: DataTableProps<TData> }) {
  const options: Record<string, unknown> = {};
  const presentation: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(props)) {
    (OPTION_KEY_SET.has(key) ? options : presentation)[key] = value;
  }

  // The partition is exhaustive by construction (see the AssertNever check above).
  const table = useDataTable(options as unknown as UseDataTableOptions<TData>);

  return (
    <DataTableCore
      presentation={presentation as DataTableBaseProps<TData>}
      stylesProps={props}
      table={table}
    />
  );
}

function DataTableCore<TData extends RowData>({
  presentation,
  stylesProps,
  table
}: RoutedProps<TData>) {
  const {
    striped,
    // Consumed by varsResolver from raw props; destructured only to keep them off the DOM node.
    stripedColor: _stripedColor,
    highlightOnHover,
    highlightOnHoverColor: _highlightOnHoverColor,
    withTableBorder,
    withColumnBorders,
    withRowBorders,
    withBottomBorder,
    borderColor: _borderColor,
    radius: _radius,
    size: sizeProp,
    rowHeight,
    verticalSpacing,
    horizontalSpacing,
    tabularNums,
    tableMinWidth,
    scrollbars: scrollbarsProp,
    columnMinSizeFromHeader,
    virtualizedRows,
    virtualizedColumns,
    initialScroll,
    onEndReached,
    endReachedOffset,
    loadingMore,
    loadMoreError,
    loading,
    emptyState,
    error,
    onRetry,
    withColumnHeaders,
    withPaginationBar,
    pageSizeOptions,
    renderFullWidthRow,
    onRowClick,
    onRowActivate,
    onRowDoubleClick,
    onRowContextMenu,
    rowProps,
    headerRowProps,
    footerRowProps,
    viewportProps,
    labels: labelsProp,
    icons: iconsProp,
    handleRef,
    ref: rootRef,
    classNames,
    styles,
    unstyled,
    vars,
    className,
    style,
    attributes,
    // The ARIA table is `main`, not the root — a name left on the root would describe a
    // roleless wrapper and never reach the table. Routed below, never duplicated.
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledBy,
    "aria-describedby": ariaDescribedBy,
    ...others
  } = presentation;

  const getStyles = useStyles<DataTableFactory>({
    name: "DataTable",
    classes,
    props: stylesProps as DataTableProps,
    className,
    style,
    classNames,
    styles,
    unstyled,
    vars,
    attributes,
    varsResolver
  });

  /**
   * The Styles API, revised rather than mirrored.
   *
   * `useStyles` resolves theme, `classNames`, `styles`, `vars`, `attributes` and the props they
   * read on every render, and hands back a **new** getter each time. Putting that getter straight
   * into the context would rebuild the context value every render and leave nothing in the body
   * memoized; freezing it behind a ref instead — which this used to do — meant a real change never
   * reached the rows at all, and made the ref a render-phase write a discarded transition could
   * poison.
   *
   * So the getter is compared by what it *resolves*: every selector's className, style and
   * attributes, plus the provenance a per-call `options.style` is resolved against (this table
   * passes no other per-call option, and Mantine resolves that one through the theme alone).
   * Same answers, same getter — the rows never hear about it. Different answers, and this render's
   * getter becomes the context value, which is a context change and therefore reaches even a
   * memoized row. `Object.keys(classes)` is a constant 25-odd selectors, so the cost is per render,
   * never per row.
   */
  const stylesRevision = useStylesRevision(getStyles, STYLE_SELECTORS);

  const labels = useMemo(() => resolveLabels(labelsProp), [labelsProp]);
  const icons = useMemo(() => resolveIcons(iconsProp), [iconsProp]);

  /* ---- viewport ---- */
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const assignViewport = useCallback((element: HTMLDivElement | null) => {
    viewportRef.current = element;
    setViewport(element);
  }, []);
  const viewportFit = useViewportFit(viewport);
  // The element the header, body and footer render in — where `meta.autosize` and
  // `meta.minSizeFromHeader` measure.
  const [main, setMain] = useState<HTMLDivElement | null>(null);
  const scrollbars: DataTableScrollbars = scrollbarsProp ?? "xy";
  const horizontalOnly = scrollbars === "x";
  const effectiveVirtualizeRows = !horizontalOnly && Boolean(virtualizedRows);
  const explicitEstimateHeight = typeof virtualizedRows === "object" ? virtualizedRows.estimateHeight : undefined;
  // Zero-width probe inside `.ledger-root` resolving `--ledger-row-height` to pixels on commit 1.
  const rowHeightProbeRef = useRef<HTMLDivElement | null>(null);
  const [initialScrollData] = useState(() => readScrollSnapshot(initialScroll));
  const waitForRowHeightProbe
    = effectiveVirtualizeRows
      && explicitEstimateHeight === undefined
      && (rowHeight !== undefined || initialScrollData !== null);
  const resolvedRowHeight = useRowHeight(rowHeight, rowHeightProbeRef, waitForRowHeightProbe);

  // ---- the width engine (docs/sizing.md) ----
  // Display order is pinned-aware (start + center + end) — header groups and row cells
  // already render in it, so the colgroup and every width/offset must follow the same order
  // (`getVisibleLeafColumns` alone ignores pinning). Stabilized by id signature so downstream
  // memos only recompute when the composition or order actually changes.
  const startLeafColumns = table.getStartVisibleLeafColumns();
  const endLeafColumns = table.getEndVisibleLeafColumns();
  const displayColumns = [
    ...startLeafColumns,
    ...table.getCenterVisibleLeafColumns(),
    ...endLeafColumns
  ];
  // Fresh numbers, never memoized off the signature: pinning the current first column changes
  // neither order nor composition, yet moves the zone boundary.
  const pinnedStartCount = startLeafColumns.length;
  const pinnedEndCount = endLeafColumns.length;
  const displayOrderSignature = JSON.stringify(displayColumns.map(column => column.id));
  const ledgerColumns = table.options.meta?.ledger?.columns;
  // eslint-disable-next-line @eslint-react/exhaustive-deps -- the signature encodes order/composition; meta.ledger.columns identity covers definition swaps (options.columns re-resolves per v9 state tick)
  const visibleLeafColumns = useMemo(() => displayColumns, [displayOrderSignature, ledgerColumns]);
  // `useProps` filled the default; the type alone still says it may be absent.
  const size = sizeProp ?? DEFAULT_SIZE;
  const scale = SIZES[size];
  const effectiveOnEndReached = horizontalOnly ? undefined : onEndReached;
  const autosizeWidths = useAutosizeWidths({
    appearance: size,
    columnSizing: table.state.columnSizing,
    columns: visibleLeafColumns,
    main,
    minSizeFromHeader: columnMinSizeFromHeader === true,
    rows: table.getRowModel().rows,
    viewport,
    virtualized: effectiveVirtualizeRows || Boolean(virtualizedColumns)
  });
  const columnWidths = useColumnWidths(table, {
    autosizeWidths,
    columns: visibleLeafColumns,
    injectedWidth: scale.injectedWidth,
    tableMinWidth,
    viewport
  });

  /* ---- virtualization config ---- */
  const virtualization: VirtualizationConfig | null = effectiveVirtualizeRows
    ? {
        estimateHeight: explicitEstimateHeight ?? resolvedRowHeight.height ?? scale.rowHeight,
        estimateSettled: explicitEstimateHeight !== undefined || resolvedRowHeight.settled,
        overscan: typeof virtualizedRows === "object" && virtualizedRows.overscan !== undefined
          ? virtualizedRows.overscan
          : 8
      }
    : null;
  const virtualEnabled = virtualization !== null;

  /* ---- column window (docs/virtualization.md#column-virtualization) ---- */
  const columnVirtualizationEnabled = virtualizedColumns === true || typeof virtualizedColumns === "object";
  const centerColumnIds = useMemo(
    () => visibleLeafColumns
      .slice(pinnedStartCount, visibleLeafColumns.length - pinnedEndCount)
      .map(column => column.id),
    [visibleLeafColumns, pinnedStartCount, pinnedEndCount]
  );
  let pinnedStartWidth = 0;
  let pinnedEndWidth = 0;

  for (const [index, column] of visibleLeafColumns.entries()) {
    if (index < pinnedStartCount) {
      pinnedStartWidth += columnWidths.byId[column.id] ?? 0;
    } else if (index >= visibleLeafColumns.length - pinnedEndCount) {
      pinnedEndWidth += columnWidths.byId[column.id] ?? 0;
    }
  }

  const columnWindowRange = useColumnWindow({
    centerColumnIds,
    enabled: columnVirtualizationEnabled,
    overscan: typeof virtualizedColumns === "object" && virtualizedColumns.overscan !== undefined
      ? virtualizedColumns.overscan
      : DEFAULT_COLUMN_OVERSCAN,
    pinnedEndWidth,
    pinnedStartWidth,
    viewport,
    widths: columnWidths.byId
  });
  const displayIndexById = useMemo(
    () => new Map(visibleLeafColumns.map((column, index) => [column.id, index])),
    [visibleLeafColumns]
  );
  const columnWindow = useMemo<ColumnWindowView | null>(
    () => columnWindowRange && {
      ...columnWindowRange,
      centerCount: centerColumnIds.length,
      displayIndexById,
      pinnedEndCount,
      pinnedStartCount,
      totalLeafCount: visibleLeafColumns.length
    },
    [columnWindowRange, centerColumnIds.length, displayIndexById, pinnedEndCount, pinnedStartCount, visibleLeafColumns.length]
  );

  /* ---- row interaction handlers with stable identities ---- */
  const rowClickStable = useEventCallback(onRowClick);
  const rowActivateStable = useEventCallback(onRowActivate);
  const rowDoubleClickStable = useEventCallback(onRowDoubleClick);
  const rowContextMenuStable = useEventCallback(onRowContextMenu);

  // The context depends on each handler's EXISTENCE, never its identity — the stable wrappers
  // absorb per-render inline arrows, so a fresh `onRowClick` prop must not rebuild the context
  // value (and with it every memoized row). The `*Props` hooks stay raw below: their return
  // values feed the render, so identity is their honest dependency.
  const contextRowClick = onRowClick ? (rowClickStable as DataTableContextValue["onRowClick"]) : undefined;
  const contextRowActivate = onRowActivate
    ? (rowActivateStable as DataTableContextValue["onRowActivate"])
    : undefined;
  const contextRowDoubleClick = onRowDoubleClick
    ? (rowDoubleClickStable as DataTableContextValue["onRowDoubleClick"])
    : undefined;
  const contextRowContextMenu = onRowContextMenu
    ? (rowContextMenuStable as DataTableContextValue["onRowContextMenu"])
    : undefined;

  // Normalized once: the prop defaults to true, so an absent value must not read as "off" at
  // any of its three use sites (the context, the ARIA row numbering, the render).
  const columnHeadersVisible = withColumnHeaders !== false;

  const filterMode: "client" | "server" = table.options.manualFiltering ? "server" : "client";
  const isTree = Boolean(table.options.getSubRows);
  const cellRole: "cell" | "gridcell" = isTree ? "gridcell" : "cell";

  /* The documented single TData erasure (context.ts) — the render layer below is `any`-bound. */
  const erasedTable = table as TableInstance<any>;

  // Read from THIS render's wrapper, whose `options` is its own object — never from the shared
  // core, and never mirrored into a ref during render. Each of these is stable for as long as
  // the instance lives, so naming them individually is what lets the context value hold while
  // the wrapper identity changes on every state tick (context.ts).
  const ledger = table.options.meta?.ledger;
  const editing = ledger?.editing;
  const activeRowEnabled = ledger?.activeRow.enabled === true;
  const activeRowId = ledger?.activeRow.id ?? null;
  const setActiveRow = ledger?.activeRow.set;
  const subscribeColumnFilters = ledger?.filtering.subscribeColumnFilters;
  const commands = ledgerCommands(ledger);
  const selectionCommands = commands?.selection;
  const expansionCommands = commands?.expansion;

  const instanceId = useId();

  // ---- column geometry: the width engine resolves every column to exact integer pixels,
  // written as CSS variables (a resize updates variables, never re-renders rows) ----
  const tableState = table.state;

  const columnVars = useMemo(() => {
    const varsMap: Record<string, string> = {};
    let leftOffset = 0;

    for (const column of visibleLeafColumns) {
      const width = columnWidths.byId[column.id] ?? 0;
      varsMap[columnWidthVar(column.id)] = `${width}px`;

      if (column.getIsPinned() === "start") {
        varsMap[columnStartVar(column.id)] = `${leftOffset}px`;
        leftOffset += width;
      }
    }

    // Where the scrolling columns begin: what sticks to the start of the scrolling region (a
    // group header's label) sticks here, clear of the pinned block.
    varsMap["--ledger-pinned-start-width"] = `${leftOffset}px`;

    // The visible scrollport width: full-width body cells (`colSpan` detail panels and loader
    // rows) cap and stick their inner content to this width when the table overflows horizontally.
    if (columnWidths.viewportWidth > 0) {
      varsMap["--ledger-viewport-width"] = `${columnWidths.viewportWidth}px`;
    }

    let rightOffset = 0;

    for (let index = visibleLeafColumns.length - 1; index >= 0; index -= 1) {
      const column = visibleLeafColumns[index]!;

      if (column.getIsPinned() === "end") {
        varsMap[columnAfterVar(column.id)] = `${rightOffset}px`;
        rightOffset += columnWidths.byId[column.id] ?? 0;
      }
    }

    return varsMap;
    // getIsPinned reads the pinning slice — columnPinning is its identity in the deps.
    // eslint-disable-next-line @eslint-react/exhaustive-deps -- see comment above
  }, [visibleLeafColumns, columnWidths, tableState.columnPinning]);

  // The one colgroup all three synced tables share. Under a column window the hidden center
  // runs collapse into two spacer cols with the exact widths the missing columns add up to, so
  // the table keeps its full scroll width and the pinned offsets stay honest. Where the columns
  // stop short of the viewport, the filler col takes what they leave, between the scrolling
  // columns and the end-pinned ones (docs/sizing.md#the-filler).
  const filler = columnWidths.filler > 0;
  const fillerCol = filler && <col key="ledger:filler" data-ledger-filler style={{ width: columnWidths.filler }} />;
  const endCols = pinnedEndCount === 0 ? [] : visibleLeafColumns.slice(-pinnedEndCount).map(column => leafCol(column));
  const colElements = columnWindow === null
    ? [
        ...visibleLeafColumns.slice(0, visibleLeafColumns.length - pinnedEndCount).map(column => leafCol(column)),
        fillerCol,
        ...endCols
      ]
    : [
        ...visibleLeafColumns.slice(0, pinnedStartCount).map(column => leafCol(column)),
        columnWindow.start > 0
        && <col key="ledger:spacer-leading" data-ledger-spacer style={{ width: columnWindow.leadingSpace }} />,
        ...visibleLeafColumns
          .slice(pinnedStartCount + columnWindow.start, pinnedStartCount + columnWindow.end)
          .map(column => leafCol(column)),
        columnWindow.end < columnWindow.centerCount
        && <col key="ledger:spacer-trailing" data-ledger-spacer style={{ width: columnWindow.trailingSpace }} />,
        fillerCol,
        ...endCols
      ];

  /* ---- data flags ---- */
  const rowsLength = table.getRowModel().rows.length;
  const errorActive = Boolean(error) && !loading;
  const isEmpty = !loading && !errorActive && rowsLength === 0;
  // Zero rows with an active filter is "nothing matched", not "no data" — a different message.
  const filtersActive = tableState.columnFilters.length > 0 || tableState.globalFilter !== "";
  const paginationEnabled = table.options.meta?.ledger?.enablePagination === true;
  const skeletonRowCount = Math.min(Math.max(tableState.pagination.pageSize, 3), 12);

  /* ---- infinite loading ---- */
  // Keyed on the data's identity, not its length: a server-side filter or sort can hand back a
  // different page of the same size, and a length guard would then never re-arm. Consumers
  // already keep `data` referentially stable per snapshot (docs/api.md), so a new array is
  // exactly "new data".
  const lastEndReachedData = useRef<unknown>(null);
  const currentData = table.options.data;
  const hasEndReachedHandler = Boolean(effectiveOnEndReached);

  const maybeFireEndReached = useEventCallback(() => {
    const element = viewportRef.current;

    // clientHeight 0 = not laid out yet; distance math would fire a phantom page load.
    if (!element || element.clientHeight === 0 || !effectiveOnEndReached || loading || loadingMore) {
      return;
    }

    if (lastEndReachedData.current === currentData) {
      return;
    }

    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;

    if (distance <= (endReachedOffset ?? 240)) {
      lastEndReachedData.current = currentData;
      effectiveOnEndReached();
    }
  });

  useEffect(() => {
    // Next frame: the virtualizer's first measurement commit must settle before the
    // "content shorter than the viewport" check can mean anything.
    const frame = requestAnimationFrame(() => maybeFireEndReached());

    return () => cancelAnimationFrame(frame);
    // Each of these can turn a viewport that could not ask for more into one that can: new data,
    // a viewport that just appeared, a load that finished, or a handler mounted after the fact.
    // Probing only on data length left short content stranded with no way to reach the bottom.
  }, [currentData, viewport, loading, loadingMore, hasEndReachedHandler, maybeFireEndReached]);

  // A retry asks past the once-per-data guard and spends it for this data, as an arrival at the end
  // does: a retry that fails then asks nothing more by itself, and new data re-arms the guard.
  const askForMoreAgain = useEventCallback(() => {
    lastEndReachedData.current = currentData;
    effectiveOnEndReached?.();
  });
  const loadMoreRetry = useLoadMoreRetry({
    data: currentData,
    loadingMore: loadingMore === true,
    loadMoreError: loadMoreError ?? false,
    askAgain: effectiveOnEndReached ? askForMoreAgain : undefined,
    viewportRef
  });

  /* ---- pinned-edge shadows ---- */
  const [scrollEdges, setScrollEdges] = useState({ start: false, end: false });

  const updateScrollEdges = useEventCallback(() => {
    const element = viewportRef.current;

    if (!element) {
      return;
    }

    const max = element.scrollWidth - element.clientWidth;
    const offset = Math.abs(element.scrollLeft);
    const next = { start: offset > 1, end: max > 1 && offset < max - 1 };

    setScrollEdges(previous => previous.start === next.start && previous.end === next.end ? previous : next);
  });

  /* ---- the header and footer viewports mirror the body's horizontal scroll ---- */
  const headerViewportRef = useRef<HTMLDivElement | null>(null);
  const footerViewportRef = useRef<HTMLDivElement | null>(null);
  const hasFooter = tableHasFooter(table);
  // No header region means no header rows — every aria-rowindex downstream counts from 0.
  const headerRowCount = columnHeadersVisible ? table.getHeaderGroups().length : 0;
  const withDetailPanels = Boolean(ledger?.renderDetailPanel);
  const rowPinningActive = table.options.enableRowPinning === true;
  /**
   * The zones this render draws, read once here. Each array is TanStack-memoized, so holding
   * them costs nothing per scroll step — and every handler below answers from them instead of
   * asking the table again when the key is pressed. A row model reached for at event time is
   * the shared core's, which carries whatever pass rendered last, a discarded one included
   * (docs/architecture.md).
   */
  const pageRows = table.getRowModel().rows;
  const topRows = rowPinningActive ? table.getTopRows() : NO_ARIA_ROWS;
  const bottomRows = rowPinningActive ? table.getBottomRows() : NO_ARIA_ROWS;
  const centerRows = rowPinningActive ? table.getCenterRows() : pageRows;
  // Counting, not building: this runs on every render of a component the virtualizer also
  // re-renders, and three throwaway arrays per scroll step is the same O(rows) cost twice over.
  const logicalDisplayRowCount
    = rowPinningActive
      ? countDisplayRows(topRows, withDetailPanels)
      + countDisplayRows(centerRows, withDetailPanels)
      + countDisplayRows(bottomRows, withDetailPanels)
      : countDisplayRows(pageRows, withDetailPanels);

  /**
   * The leading DATA column of the display order — what names a row to a screen reader. The
   * injected columns hold controls, not identity.
   */
  // The first column that can actually name a row: a leading display column (a row number, an
  // actions cluster) has no accessor and would leave every announcement nameless.
  const leadingColumn = useMemo(
    () => visibleLeafColumns.find(column => !isInternalColumn(column.id) && column.accessorFn !== undefined) ?? null,
    [visibleLeafColumns]
  );

  /**
   * One object so a `useEventCallback` closure carries the whole display in a single binding:
   * mirrored in an insertion effect, it is always the snapshot of the render that reached the
   * screen (utils.ts). Keyed on the row models themselves — sorting, filtering or paging moves
   * the current row, changes the total, and can take it off the page altogether.
   */
  const displaySnapshot = useMemo<DisplaySnapshot<TData>>(
    () => {
      return {
        bottomRows,
        centerRows,
        leadingColumn,
        ordered: rowPinningActive ? [...topRows, ...centerRows, ...bottomRows] : centerRows,
        pageRows,
        topRows,
        withDetailPanels
      };
    },
    [topRows, centerRows, bottomRows, pageRows, leadingColumn, rowPinningActive, withDetailPanels]
  );
  // The empty and error panels are a row of their own, after the body's last.
  const bodyAriaRowCount
    = loading && logicalDisplayRowCount === 0
      ? skeletonRowCount
      : logicalDisplayRowCount + (loadMoreRetry.row ? 1 : 0) + (isEmpty || errorActive ? 1 : 0);
  // The rendered rows, not every mirrored header level — `aria-rowcount` must match the DOM.
  const footerRowCount = visibleFooterGroups(table).length;
  const ariaRowCount = headerRowCount + bodyAriaRowCount + footerRowCount;
  const footerAriaRowIndexStart = headerRowCount + bodyAriaRowCount + 1;

  const mirrorBodyScrollLeft = useEventCallback(() => {
    const element = viewportRef.current;

    if (!element) {
      return;
    }

    for (const mirror of [headerViewportRef.current, footerViewportRef.current]) {
      if (mirror && mirror.scrollLeft !== element.scrollLeft) {
        // Assigned inside the scroll event, before paint — all regions move in the same frame.
        mirror.scrollLeft = element.scrollLeft;
      }
    }
  });

  const initialScrollApplied = useRef(false);

  // Mount-only restoration for horizontal scroll (both modes) and non-virtualized vertical scroll.
  // Under `virtualizedRows`, vertical scrollTop is handed to TanStack Virtual via `initialOffset`
  // so the virtual window and viewport start at the same offset in one layout pass.
  useLayoutEffect(() => {
    if (initialScrollApplied.current || initialScrollData === null) {
      return;
    }

    const element = viewportRef.current;

    if (!element) {
      return;
    }

    initialScrollApplied.current = true;

    if (!horizontalOnly && !virtualEnabled && initialScrollData.scrollTop > 0 && rowsLength > 0) {
      element.scrollTop = initialScrollData.scrollTop;
    }

    if (initialScrollData.scrollLeft !== 0) {
      element.scrollLeft = initialScrollData.scrollLeft;
      mirrorBodyScrollLeft();
      updateScrollEdges();
    }
    // eslint-disable-next-line @eslint-react/exhaustive-deps -- intentionally mount-only against the initial rows
  }, []);

  useEffect(() => {
    updateScrollEdges();
    mirrorBodyScrollLeft();
  }, [viewport, columnVars, hasFooter, updateScrollEdges, mirrorBodyScrollLeft]);

  // A dominantly horizontal wheel over the header or footer belongs to the body scroller;
  // vertical-leaning wheels bubble on so the page keeps scrolling naturally.
  useEffect(() => {
    const regions = [headerViewportRef.current, footerViewportRef.current].filter(
      (region): region is HTMLDivElement => region !== null
    );

    if (regions.length === 0) {
      return;
    }

    const forwardWheel = (event: WheelEvent) => {
      const element = viewportRef.current;

      if (!element || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) {
        return;
      }

      element.scrollLeft += event.deltaX;
      // Consumed — without this the delta would also scroll a horizontal ancestor.
      event.preventDefault();
    };

    // React root wheel listeners are passive; preventDefault needs native non-passive ones.
    for (const region of regions) {
      region.addEventListener("wheel", forwardWheel, { passive: false });
    }

    return () => {
      for (const region of regions) {
        region.removeEventListener("wheel", forwardWheel);
      }
    };
  }, [hasFooter]);

  const handleScrollPositionChange = useEventCallback(() => {
    mirrorBodyScrollLeft();
    maybeFireEndReached();
    updateScrollEdges();
  });

  /* ---- imperative handle ---- */
  const virtualizerRef = useRef<Virtualizer<HTMLDivElement, Element> | null>(null);
  const handleVirtualizerChange = useCallback(
    (virtualizer: Virtualizer<HTMLDivElement, Element> | null) => {
      virtualizerRef.current = virtualizer;
    },
    []
  );

  const scrollRowIntoView = useEventCallback(
    (rowId: string, options?: DataTableScrollOptions) => {
      const virtualizer = virtualizerRef.current;

      if (virtualizer) {
        const index = resolveVirtualDisplayIndex(displaySnapshot, rowId);

        if (index !== null) {
          virtualizer.scrollToIndex(index, {
            align: options?.align ?? "auto",
            behavior: options?.behavior
          });
        }

        return;
      }

      const selector = `[data-row-id="${typeof CSS === "undefined" ? rowId.replaceAll("\"", String.raw`\"`) : CSS.escape(rowId)}"]`;
      const rowElement = viewportRef.current?.querySelector<HTMLElement>(`:scope ${selector}`);

      rowElement?.scrollIntoView({
        behavior: options?.behavior,
        block: options?.align === undefined || options.align === "auto" ? "nearest" : options.align
      });
    }
  );

  /**
   * The index counts through the page's own row model — the rows the table holds, before the
   * display order interleaves pinned rows and detail panels around them.
   */
  const scrollIndexIntoView = useEventCallback(
    (index: number, options?: DataTableScrollOptions) => {
      const rowId = displaySnapshot.pageRows[index]?.id;

      if (rowId !== undefined) {
        scrollRowIntoView(rowId, options);
      }
    }
  );

  /**
   * Pure width-engine math, no DOM measurement: the column's center-zone offset from the same
   * prefix numbers the window uses, against the strip the pinned overlays leave visible. Works
   * with or without a column window — the target column need not be rendered to be reachable.
   */
  const scrollColumnIntoView = useEventCallback(
    (columnId: string, options?: DataTableScrollOptions) => {
      const element = viewportRef.current;
      const index = displayIndexById.get(columnId);

      if (!element || index === undefined) {
        return;
      }

      // Pinned columns are sticky — always in view, nothing to scroll.
      if (index < pinnedStartCount || index >= visibleLeafColumns.length - pinnedEndCount) {
        return;
      }

      let offset = 0;

      for (let i = pinnedStartCount; i < index; i += 1) {
        offset += columnWidths.byId[visibleLeafColumns[i]!.id] ?? 0;
      }

      const width = columnWidths.byId[columnId] ?? 0;
      const strip = Math.max(0, element.clientWidth - pinnedStartWidth - pinnedEndWidth);
      const current = Math.abs(element.scrollLeft);
      const align = options?.align ?? "auto";
      let target: number;

      switch (align) {
        case "start": {
          target = offset;

          break;
        }

        case "end": {
          target = offset + width - strip;

          break;
        }

        case "center": {
          target = offset + (width - strip) / 2;

          break;
        }

        default: { if (offset >= current && offset + width <= current + strip) {
          return;
        }

        target = offset < current ? offset : offset + width - strip; }
      }

      target = Math.max(0, target);
      // RTL viewports scroll into negative territory; the math above is direction-agnostic.
      const rtl = getComputedStyle(element).direction === "rtl";
      element.scrollTo({ behavior: options?.behavior, left: rtl ? -target : target });
    }
  );

  const getScrollSnapshot = useCallback(
    () => captureScrollSnapshot(viewportRef.current, virtualizerRef.current),
    []
  );

  useImperativeHandle(
    handleRef,
    () => {
      return {
        table,
        get viewport() {
          return viewportRef.current;
        },
        scrollToRow: scrollRowIntoView,
        scrollToIndex: scrollIndexIntoView,
        scrollToColumn: scrollColumnIntoView,
        getScrollSnapshot,
        startEditing: (rowId, columnId) => {
          const editing = table.options.meta?.ledger?.editing;

          if (!editing) {
            return;
          }

          if (editing.mode === "row") {
            editing.row.start(rowId, columnId === undefined ? undefined : { focusColumnId: columnId });
          } else if (columnId === undefined) {
            warnOnce("start-editing-column", "startEditing needs a columnId in cell mode.");
          } else {
            editing.start({ rowId, columnId });
          }
        },
        stopEditing: options => {
          const editing = table.options.meta?.ledger?.editing;

          if (editing?.mode === "row") {
            editing.row.stop(options);
          } else {
            editing?.stop(options);
          }
        }
      };
    },
    [table, scrollRowIntoView, scrollIndexIntoView, scrollColumnIntoView, getScrollSnapshot]
  );

  /* ---- active row keyboard (docs/rows.md): the body viewport is the focus stop ---- */
  const activeRowAnnouncer = useRef<HTMLSpanElement>(null);
  const rowNavigationHintId = `${instanceId}-row-navigation`;
  // The keyboard model describes the element that actually takes focus — a description is read
  // out for the focused node, and the ARIA table never is one. `aria-describedby` is a global
  // property that any element may carry: `generic` prohibits an accessible *name*, not a
  // description, and referencing an id adds no role and owns nothing. The consumer's own
  // description stays on the table; theirs on the viewport keeps the first read there.
  // A scroll container has to be reachable by keyboard to be scrolled by it (WCAG 2.1.1), while a
  // focus stop over content that fits is a Tab press spent on nothing.
  const overflowsY = !horizontalOnly && viewportFit.overflowsY;
  const underfilled = !horizontalOnly && viewportFit.underfilled;
  const viewportFocusStop = activeRowEnabled || viewportFit.overflowsX || overflowsY;
  const viewportDescribedBy = activeRowEnabled
    ? [viewportProps?.["aria-describedby"], rowNavigationHintId].filter(Boolean).join(" ")
    : viewportProps?.["aria-describedby"];

  // Runs once per change of the current row rather than once per render: the row lookup is a
  // scan, and this component re-renders on every scroll step of a virtualized table.
  const announceActiveRow = useEventCallback(() => {
    const target = activeRowAnnouncer.current;

    if (!target) {
      return;
    }

    if (activeRowId === null) {
      target.textContent = "";

      return;
    }

    const { ordered, leadingColumn: leading } = displaySnapshot;
    const index = ordered.findIndex(row => row.id === activeRowId);

    if (index === -1) {
      target.textContent = "";

      return;
    }

    // Through `getRowLabel`, else the leading column's own accessor (never `row.getValue`, which
    // resolves through the shared core's cache), else `labels.rowLabel` (use-committed-table.ts).
    const row = ordered[index] as Row<TData>;
    const rowName = resolveRowLabel(row, index, leading, ledger?.getRowLabel, labels);

    if (isTree) {
      const positions = computeTreePositions(ordered, ledger?.expansionConfig.getRowTreeMeta);
      const meta = positions.get(row.id);

      target.textContent = labels.currentTreeRow(
        rowName,
        meta?.level ?? row.depth + 1,
        meta?.posInSet ?? 1,
        meta?.setSize ?? 1
      );
    } else {
      target.textContent = labels.currentRow(rowName, index + 1, ordered.length);
    }
  });

  useEffect(() => {
    if (activeRowEnabled) {
      announceActiveRow();
    }
    // The snapshot is the dependency in its own right, not the row id: sorting, filtering or
    // paging changes the current row's position, the total, and even whether it is still on the
    // page, and hiding or reordering a column can rename the row without moving it. An id-only
    // dependency would leave the last announcement standing after any of that.
  }, [activeRowId, activeRowEnabled, displaySnapshot, labels, announceActiveRow]);

  const handleActiveRowKeyDown = useEventCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!activeRowEnabled || !setActiveRow) {
      return;
    }

    // Keys inside an interactive child (an editor, a checkbox, the retry button) belong to it, and
    // so do a portal's, which React bubbles through the cell that opened it (a menu's arrows).
    if (!isOwnEvent(event, event.currentTarget)) {
      return;
    }

    // F2 is the one key here that needs no row list. The row it acts on is the active-row slice,
    // and where it opens is the editing controller's answer for the render that reached the
    // screen — so a render nobody saw cannot empty the table out from under it. The keys below
    // move *through* the rows the table holds, which is a different question and still asks the
    // core (docs/architecture.md).
    //
    // There is no cell cursor, so the row's first editable cell is the entry point — the cell to
    // edit in cell mode, the cell to focus in row mode; the pattern defines F2 as placing focus
    // in an input, so both modes land the caret somewhere. What a checkbox column is depends on
    // the mode, and so does whether it can be that entry point: in cell mode it commits on toggle
    // and never hosts an editor; in row mode it is a draft-bound editor like any other, and a row
    // whose only editable column is one would otherwise never open at all.
    if (event.key === "F2") {
      if (!editing || activeRowId === null) {
        return;
      }

      const rowMode = editing.mode === "row";
      const target = editing.firstEditable(activeRowId, !rowMode);

      if (target === null) {
        return;
      }

      event.preventDefault();

      if (rowMode) {
        editing.row.start(activeRowId, { focusColumnId: target });
      } else {
        editing.start({ rowId: activeRowId, columnId: target });
      }

      return;
    }

    const rows = displaySnapshot.ordered;
    const canActivate = ledger?.activeRow.canActivate;

    if (rows.length === 0 || !canActivate) {
      return;
    }

    const currentIndex = activeRowId === null ? -1 : rows.findIndex(row => row.id === activeRowId);

    // The cursor rests only on the rows `enableActiveRow`'s predicate accepts: a move walks from
    // `from` in `step`'s direction to the first of them. With none there it stays put, brought
    // back into view as an edge-clamped move always was.
    const moveFrom = (from: number, step: 1 | -1) => {
      for (let index = from; index >= 0 && index < rows.length; index += step) {
        const row = rows[index] as Row<TData>;

        if (canActivate(row)) {
          setActiveRow(row.id);
          scrollRowIntoView(row.id);

          return;
        }
      }

      if (currentIndex !== -1 && activeRowId !== null) {
        scrollRowIntoView(activeRowId);
      }
    };

    switch (event.key) {
      case "ArrowDown": {
        event.preventDefault();
        moveFrom(currentIndex + 1, 1);

        break;
      }

      case "ArrowUp": {
        event.preventDefault();
        // With no current row yet, both arrows enter at the top.
        moveFrom(currentIndex === -1 ? 0 : currentIndex - 1, currentIndex === -1 ? 1 : -1);

        break;
      }

      case "Home": {
        event.preventDefault();
        moveFrom(0, 1);

        break;
      }

      case "End": {
        event.preventDefault();
        moveFrom(rows.length - 1, -1);

        break;
      }

      case "ArrowRight": {
        if (!isTree || currentIndex < 0) {
          break;
        }

        const row = rows[currentIndex] as Row<TData>;

        if (row.getCanExpand() && !row.getIsExpanded()) {
          event.preventDefault();

          if (!ledger?.expansionConfig.getRowLoading?.(row)) {
            expansionCommands?.toggle(row.id, false, true);
          }
        } else if (row.getIsExpanded()) {
          const nextRow = rows[currentIndex + 1];

          if (nextRow && nextRow.depth > row.depth) {
            event.preventDefault();
            moveFrom(currentIndex + 1, 1);
          }
        }

        break;
      }

      case "ArrowLeft": {
        if (!isTree || currentIndex < 0) {
          break;
        }

        const row = rows[currentIndex] as Row<TData>;

        if (row.getCanExpand() && row.getIsExpanded()) {
          event.preventDefault();

          if (!ledger?.expansionConfig.getRowLoading?.(row)) {
            expansionCommands?.toggle(row.id, true, true);
          }
        } else {
          const parentRow = row.getParentRow();

          if (parentRow && canActivate(parentRow)) {
            const parentIndex = rows.findIndex(candidate => candidate.id === parentRow.id);

            if (parentIndex !== -1) {
              event.preventDefault();
              setActiveRow(parentRow.id);
              scrollRowIntoView(parentRow.id);
            }
          }
        }

        break;
      }

      case "Enter": {
        const row = currentIndex >= 0 ? rows[currentIndex] as Row<TData> : null;

        // Only `onRowActivate` is input-agnostic. `onRowClick` stays literal — synthesizing a
        // MouseEvent for it would make its own type signature a lie. A controlled current row the
        // predicate rejects is not activated, as a click on it would not be.
        if (row && onRowActivate && canActivate(row)) {
          event.preventDefault();
          onRowActivate(row, event);
        }

        break;
      }

      // The WAI-APG grid pattern's dedicated edit key. Enter is spoken for here (it activates
      // the row), which is exactly the overload F2 exists to resolve.
      // No default
    }
  });

  /* ---- dev guard rails ---- */
  if (paginationEnabled && effectiveOnEndReached) {
    warnOnce(
      "pagination-and-end-reached",
      "enablePagination and onEndReached are configured together — pagination and infinite loading are mutually exclusive."
    );
  }

  if (horizontalOnly && virtualizedRows) {
    warnOnce(
      "scrollbars-x-virtualized-rows",
      "scrollbars=\"x\" grows the table to its rows without a vertical viewport — virtualizedRows is ignored (docs/sizing.md#horizontal-only-scrolling)."
    );
  }

  if (horizontalOnly && onEndReached) {
    warnOnce(
      "scrollbars-x-end-reached",
      "scrollbars=\"x\" grows the table to its rows without a vertical viewport — onEndReached is ignored (docs/sizing.md#horizontal-only-scrolling)."
    );
  }

  if (horizontalOnly && rowPinningActive) {
    warnOnce(
      "scrollbars-x-row-pinning",
      "scrollbars=\"x\" grows the table to its rows without a vertical viewport — enableRowPinning does not apply (docs/sizing.md#horizontal-only-scrolling)."
    );
  }

  useEffect(() => {
    if (!virtualEnabled || !viewport || rowsLength <= 50) {
      return;
    }

    // Next frame: judged only after the virtualizer's first measurement commit has painted,
    // otherwise the still-empty tbody reads as "content fits" and false-alarms.
    const frame = requestAnimationFrame(() => {
      if (viewport.clientHeight > 0 && viewport.scrollHeight <= viewport.clientHeight + 4) {
        warnOnce(
          "virtualized-unconstrained",
          "virtualizedRows is set but the viewport is unconstrained (its height equals the content height) — give the table or an ancestor a definite height."
        );
      }
    });

    return () => cancelAnimationFrame(frame);
  }, [virtualEnabled, viewport, rowsLength]);

  /* ---- render ---- */
  const stripedMode = striped === true ? "odd" : striped || undefined;

  // Header and body render as separate tables so the vertical scroller owns only the body:
  // identical props, colgroup, and root-level column variables keep their layouts pixel-equal.
  // Semantics come from the ARIA table on `main` — the native tables are presentational.
  // Row/column borders are ledger-owned at cell level (docs/styling.md), so the border props
  // become root data-attributes instead of Mantine Table props.
  const sharedTableProps = {
    horizontalSpacing: horizontalSpacing ?? scale.horizontalSpacing,
    layout: "fixed" as const,
    role: "presentation" as const,
    tabularNums,
    verticalSpacing: verticalSpacing ?? scale.verticalSpacing
  };
  // When an explicit row height is set (`rowHeight` or `--ledger-row-height`) and the consumer did
  // not pass `verticalSpacing`, body cells drop `size`'s default vertical padding so compact row
  // heights are never inflated past what was asked; headers and footers keep their own spacing.
  const bodyTableProps = {
    ...sharedTableProps,
    verticalSpacing: verticalSpacing ?? (resolvedRowHeight.explicit ? 0 : scale.verticalSpacing)
  };
  // Exact table width (the engine's total, and the filler where the columns stop short) — the
  // browser never redistributes column widths; `border-collapse: separate` is inline because the host's unlayered `collapse` would win,
  // and collapse drops borders on stuck sticky cells (docs/styling.md). So is the type: Mantine's
  // `Table` sets its own font size, which unlayered beats the size the root hands down
  // (docs/styling.md#size), and the root's is the one every table has to inherit.
  const tableWidth = columnWidths.total + columnWidths.filler;
  const tableStyleProps = () => getStyles("table", {
    style: {
      width: tableWidth > 0 ? tableWidth : undefined,
      minWidth: toPx(tableMinWidth),
      borderCollapse: "separate" as const,
      borderSpacing: 0,
      fontSize: "inherit"
    }
  });

  /* ---- row and column reordering (docs/rows.md#row-ordering, docs/columns.md) ---- */
  const rowOrderingEnabled = ledger?.rowOrdering.enabled === true;
  // One live region for both drags the table owns, the rows' and the header's.
  const reorderAnnouncer = useDragAnnouncer();
  const rowReorderInstructionsId = `${instanceId}-row-reorder-instructions`;

  // The same naming the active-row announcement uses: `getRowLabel`, else a scalar leading cell,
  // else `labels.rowLabel(displayIndex + 1)` — never `[object Object]` or an opaque `row.id`.
  const nameReorderRow = useEventCallback((row: Row<TData>) => {
    const index = displaySnapshot.ordered.findIndex(candidate => candidate.id === row.id);
    const displayIndex = index === -1 ? row.index : index;

    return resolveRowLabel(row, displayIndex, displaySnapshot.leadingColumn, ledger?.getRowLabel, labels);
  });
  const centerRowsForReorder = useEventCallback(() => displaySnapshot.centerRows);
  const scrollReorderTargetIntoView = useEventCallback((rowId: string) => scrollRowIntoView(rowId));

  const rootDropZoneRef = useRef<HTMLDivElement>(null);
  const attachRootDropZone = useEventCallback((element: HTMLDivElement | null) => {
    rootDropZoneRef.current = element;

    if (element && columnHeadersVisible) {
      const headerHeight = headerViewportRef.current?.getBoundingClientRect().height ?? 0;

      if (headerHeight > 0) {
        element.style.height = `${headerHeight}px`;
      }
    }
  });

  const rowOrdering = ledger?.rowOrdering;
  const rowReorder = useRowReorder<TData>({
    mode: rowOrdering?.mode ?? "flat",
    onRowReorder: rowOrdering?.onRowReorder,
    onTreeRowDrop: rowOrdering?.onTreeRowDrop,
    canDropTreeRow: rowOrdering?.canDropTreeRow,
    enableTreeSiblingOrdering: rowOrdering?.enableTreeSiblingOrdering ?? true,
    enableTreeRootDrop: rowOrdering?.enableTreeRootDrop ?? false,
    labels,
    announce: reorderAnnouncer.announce,
    viewportRef,
    rootDropZoneRef,
    getCenterRows: centerRowsForReorder,
    nameRow: nameReorderRow,
    scrollToRow: scrollReorderTargetIntoView
  });

  const showRootDropZone = Boolean(
    rowOrderingEnabled
    && rowOrdering?.mode === "tree"
    && rowOrdering.enableTreeRootDrop
    && centerRows.some(row => row.id === rowReorder.source?.rowId && row.depth > 0)
  );

  const contextValue = useMemo<DataTableContextValue>(
    () => {
      return {
        activeRowEnabled,
        setActiveRow,
        rowReorderKeyboard: rowOrderingEnabled ? rowReorder.keyboard : undefined,
        announceReorder: reorderAnnouncer.announce,
        rowReorderInstructionsId: rowOrderingEnabled ? rowReorderInstructionsId : undefined,
        selection: selectionCommands,
        expansion: expansionCommands,
        subscribeColumnFilters,
        instanceId,
        getStyles: stylesRevision,
        labels,
        icons,
        size,
        filterMode,
        virtualizedRows: virtualEnabled,
        cellRole,
        isTree,
        withColumnHeaders: columnHeadersVisible,
        onRowClick: contextRowClick,
        onRowActivate: contextRowActivate,
        onRowDoubleClick: contextRowDoubleClick,
        onRowContextMenu: contextRowContextMenu,
        rowProps: rowProps as DataTableContextValue["rowProps"],
        headerRowProps: headerRowProps as DataTableContextValue["headerRowProps"],
        footerRowProps: footerRowProps as DataTableContextValue["footerRowProps"]
      };
    },
    [
      activeRowEnabled,
      setActiveRow,
      rowOrderingEnabled,
      rowReorder.keyboard,
      reorderAnnouncer.announce,
      rowReorderInstructionsId,
      selectionCommands,
      expansionCommands,
      subscribeColumnFilters,
      instanceId,
      stylesRevision,
      labels,
      icons,
      size,
      filterMode,
      virtualEnabled,
      cellRole,
      isTree,
      columnHeadersVisible,
      contextRowClick,
      contextRowActivate,
      contextRowDoubleClick,
      contextRowContextMenu,
      rowProps,
      headerRowProps,
      footerRowProps
    ]
  );

  const sharedViewportProps = mergeElementProps(viewportProps, {
    style: {
      overscrollBehaviorX: viewportFit.overflowsX ? "none" as const : "auto" as const,
      overscrollBehaviorY: overflowsY ? "none" as const : "auto" as const
    },
    // The body viewport is the body's row group. A `table` owns only rows and row
    // groups, and a roleless div stops being transparent the moment it carries an
    // ARIA attribute or a tab stop, as this one does: it is a keyboard focus stop
    // whenever its content scrolls, so the browser's own scrolling keys can reach it,
    // and always with the active row on, when it also carries the description of the
    // keyboard model (`rowNavigationHintId`, composed after any the consumer passed).
    // A focus stop is named (`labels.rows`, unless the consumer named it): a browser
    // names an unnamed focused row group by the text of all its rows.
    role: "rowgroup",
    "aria-label": viewportProps?.["aria-label"] ?? (viewportFocusStop || loadMoreRetry.viewportHoldsHandedFocus ? labels.rows : undefined),
    "aria-describedby": viewportDescribedBy,
    // Never a stop for content that fits, yet able to take the focus a retry hands it.
    tabIndex: viewportFocusStop ? 0 : loadMoreRetry.viewportHoldsHandedFocus ? -1 : undefined,
    onBlur: loadMoreRetry.onViewportBlur,
    ...activeRowEnabled && { onKeyDown: handleActiveRowKeyDown }
  });

  const bodyContent = (
    <>
      <MantineTable {...bodyTableProps} {...tableStyleProps()}>
        <colgroup>{colElements}</colgroup>

        <TableBody
          columnWindow={columnWindow}
          filler={filler}
          initialScroll={initialScrollData}
          loading={loading === true}
          loadMoreRow={loadMoreRetry.row}
          renderFullWidthRow={renderFullWidthRow as ((row: Row<any>) => ReactNode | null | undefined) | undefined}
          reorderSource={rowOrderingEnabled ? rowReorder.source : null}
          reorderTarget={rowOrderingEnabled ? rowReorder.target : null}
          skeletonRowCount={skeletonRowCount}
          table={erasedTable}
          viewportRef={viewportRef}
          virtualization={virtualization}
          onVirtualizerChange={handleVirtualizerChange}
        />
      </MantineTable>

      {/* The empty and error panels overlay the body, yet sit inside the ARIA table,
        which owns only rows: each panel is the one cell of a row spanning every
        column, the load-more error row's shape, with its live region inside the cell
        (a live role on the cell would displace `cell`). The row takes no box, since its
        only child is positioned, so the panel still overlays the scroller. */}
      {isEmpty && (
        <div aria-rowindex={virtualEnabled ? headerRowCount + bodyAriaRowCount : undefined} role="row">
          <div
            {...getStyles("empty")}
            aria-colspan={visibleLeafColumns.length}
            data-variant={filtersActive ? "no-results" : "no-data"}
            role={cellRole}
          >
            {/* Polite, not assertive: filtering a table down to nothing is worth
              announcing, but it must not interrupt the typing that caused it. */}
            <div role="status">
              {emptyState ?? (
                <EmptyState
                  withIndicatorBackground
                  size="sm"
                  styles={EMPTY_STATE_STYLES}
                  title={filtersActive ? labels.noResults : labels.empty}
                  // The indicator forces the svg to 1em (40px at `sm`), so the stroke is set for
                  // that scale — the default (2, drawn for Lucide's 24px grid) turns chunky here.
                  icon={filtersActive
                    ? <icons.noResults size={40} strokeWidth={1.5} />
                    : <icons.empty size={40} strokeWidth={1.5} />}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {errorActive && (
        <div aria-rowindex={virtualEnabled ? headerRowCount + bodyAriaRowCount : undefined} role="row">
          <div
            {...getStyles("empty")}
            aria-colspan={visibleLeafColumns.length}
            data-over-rows={rowsLength > 0 || undefined}
            data-variant="error"
            role={cellRole}
          >
            <div role="alert">
              <EmptyState
                withIndicatorBackground
                icon={<icons.error size={40} strokeWidth={1.5} />}
                size="sm"
                styles={EMPTY_STATE_STYLES}
                title={error === true ? labels.error : error}
              >
                {onRetry && (
                  <Button
                    leftSection={<icons.retry size={14} />}
                    size="xs"
                    variant="light"
                    onClick={onRetry}
                  >
                    {labels.retry}
                  </Button>
                )}
              </EmptyState>
            </div>
          </div>
        </div>
      )}
    </>
  );

  return (
    <DataTableProvider value={contextValue}>
      <RowReorderScope session={rowOrderingEnabled ? rowReorder : null}>
        <Box
          ref={rootRef}
          data-empty={isEmpty || undefined}
          data-error={errorActive || undefined}
          data-highlight-on-hover={highlightOnHover || undefined}
          data-loading={loading || undefined}
          data-scrollbars={scrollbars}
          data-scrolled-end={scrollEdges.end || undefined}
          data-scrolled-start={scrollEdges.start || undefined}
          data-size={size}
          data-striped={stripedMode}
          data-underfilled={underfilled || undefined}
          data-virtualized-columns={columnWindow !== null || undefined}
          data-virtualized-rows={virtualEnabled || undefined}
          data-with-bottom-border={withBottomBorder || undefined}
          data-with-column-borders={withColumnBorders || undefined}
          data-with-footer={hasFooter || undefined}
          data-with-row-borders={withRowBorders || undefined}
          data-with-table-border={withTableBorder || undefined}
          {...getStyles("root", { style: columnVars })}
          {...others}
        >
          {/* Resolves `--ledger-row-height` (including `rem`, `calc()`, and ancestor-scoped CSS
            variables) through the browser's own layout engine without entering the ARIA table. */}
          <div ref={rowHeightProbeRef} data-ledger-row-height-probe aria-hidden="true" />

          {activeRowEnabled && (
            <>
              {/* Focus never leaves the viewport when the arrow keys move the current row, so the
                move is visual only unless it is spoken. Written imperatively: a live region wants
                a text change, not a React re-render of the table. Both of these sit outside
                `role="table"` — a table may only own rows. */}
              <VisuallyHidden ref={activeRowAnnouncer} aria-live="polite" role="status" />
              {/* The text the focus stop points at. It sits out here rather than inside the
                table because `aria-describedby` resolves by id from anywhere, while a stray
                element inside `role="table"` would not. */}
              <VisuallyHidden id={rowNavigationHintId}>{isTree ? labels.treeNavigation : labels.rowNavigation}</VisuallyHidden>
            </>
          )}

          {/* Outside `role="table"` too, for the same reasons: the drags' words, and the row
            handles' keyboard model their `aria-describedby` points at. */}
          {(rowOrderingEnabled || isColumnOrderingEnabled(table)) && <DragLiveRegion announcer={reorderAnnouncer} />}
          {rowOrderingEnabled && <DragInstructions id={rowReorderInstructionsId} labels={labels} />}

          <div
          // On the element that is the table: `aria-busy` is defined for the widget whose
          // content is being updated, and the root carries no role for it to qualify.
            ref={setMain}
            aria-busy={loading || undefined}
            aria-colcount={columnWindow === null ? undefined : columnWindow.totalLeafCount}
            aria-describedby={ariaDescribedBy}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            aria-rowcount={virtualEnabled ? ariaRowCount : undefined}
            role={isTree ? "treegrid" : "table"}
            {...getStyles("main")}
          >
            {showRootDropZone && (
              <div
                ref={attachRootDropZone}
                data-root-drop-zone
                aria-hidden="true"
                data-drop-side={rowReorder.target !== null && rowReorder.target.rowId === null ? "inside" : undefined}
              >
                {labels.rowReorderToRoot}
              </div>
            )}

            {columnHeadersVisible && (
              <div ref={headerViewportRef} {...getStyles("header")}>
                <MantineTable {...sharedTableProps} {...tableStyleProps()}>
                  <colgroup>{colElements}</colgroup>

                  <TableHeader
                    columnSizing={tableState.columnSizing}
                    columnWidths={columnWidths.byId}
                    columnWindow={columnWindow}
                    filler={filler}
                    scrollViewportRef={viewportRef}
                    table={erasedTable}
                  />
                </MantineTable>
              </div>
            )}

            {/* overscroll-behavior: none on each axis the body scrolls — rubber-band overscroll
              translates the body past its clamped scroll position, which the mirrored
              header/footer can never follow; the regions shear apart for the duration of the
              bounce. On an axis whose content fits, nothing bounces, and the wheel goes on to
              the page: a table grown to its rows in a scrolling page must not hold the page still
              under the pointer.
              Transparent track/corner — Mantine tints them on hover through unlayered rules
              that defeat any layered override, so inline is the only seat that wins; the thumb
              is its own element and keeps its background. */}
            {horizontalOnly
              ? (
                  <div {...getStyles("scroller")}>
                    <div
                      ref={assignViewport}
                      data-ledger-viewport
                      {...mergeElementProps(sharedViewportProps, { onScroll: handleScrollPositionChange })}
                    >
                      {bodyContent}
                    </div>
                  </div>
                )
              : (
                  <ScrollArea
                    {...getStyles("scroller")}
                    scrollbars="xy"
                    type="hover"
                    viewportProps={sharedViewportProps}
                    viewportRef={assignViewport}
                    styles={{
                      corner: { backgroundColor: "transparent" },
                      scrollbar: { backgroundColor: "transparent" }
                    }}
                    onScrollPositionChange={handleScrollPositionChange}
                  >
                    {bodyContent}
                  </ScrollArea>
                )}

            {hasFooter && (
              <div ref={footerViewportRef} {...getStyles("footer")}>
                <MantineTable {...sharedTableProps} {...tableStyleProps()}>
                  <colgroup>{colElements}</colgroup>

                  <TableFooter
                    ariaRowIndexStart={virtualEnabled ? footerAriaRowIndexStart : undefined}
                    columnWindow={columnWindow}
                    filler={filler}
                    table={erasedTable}
                  />
                </MantineTable>
              </div>
            )}
          </div>

          {loading && rowsLength > 0 && <LoadingOverlay visible overlayProps={{ blur: 1 }} zIndex={20} />}

          {paginationEnabled && withPaginationBar
            && <PaginationBar pageSizeOptions={pageSizeOptions ?? DEFAULT_PAGE_SIZE_OPTIONS} table={table} />}
        </Box>
      </RowReorderScope>
    </DataTableProvider>
  );
}

DataTable.displayName = "@coldsmirk/ledger-mantine/DataTable";
DataTable.classes = classes;
DataTable.Search = DataTableSearch;
DataTable.ColumnsPanel = DataTableColumnsPanel;
DataTable.Pagination = DataTablePagination;
DataTable.SelectionBar = DataTableSelectionBar;
