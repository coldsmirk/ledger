import type { RowData } from "@tanstack/react-table";
import type { RefObject } from "react";

import type { ActiveRowKeyboard } from "./active-row-keyboard";
import type { BodyStatus } from "./body-status";
import type { DataTableBaseProps, DataTableFactory, DataTableProps, DataTableStylesNames } from "./data-table-props";
import type { DisplayRowsOfRender } from "./display-snapshot";
import type { DataTableIcons } from "./icons";
import type { DataTableLabels } from "./labels";
import type { LoadMoreRetry } from "./load-more-retry";
import type { RowNaming } from "./row-name";
import type { DataTableScrollbars, TableInstance } from "./types";
import type { BodyLayout } from "./use-body-layout";
import type { ColumnGeometry } from "./use-column-geometry";
import type { ScrollRegions } from "./use-scroll-regions";
import type { StylesRevision } from "./use-styles-revision";
import type { TableHandle } from "./use-table-handle";
import type { TableRowReorder } from "./use-table-row-reorder";

/**
 * The root component (docs/api.md): a generic Mantine factory whose one core composes the table
 * from its parts — the Styles API, the body's layout, the column geometry, scrolling, the rows'
 * keyboard and drags — and draws the frame they stand in.
 *
 * Sugar mode (`data`/`columns` inline) and hook mode (`table`) render through the same core;
 * the split components below keep the hook call unconditional.
 */
import { Box, genericFactory, useProps, useStyles, VisuallyHidden } from "@mantine/core";
import { useEffect, useId, useMemo } from "react";

import { useActiveRowKeyboard } from "./active-row-keyboard";
import { awaitsFirstRows, bodyStatus } from "./body-status";
import { isInjectedColumn } from "./build-columns";
import { isColumnOrderingEnabled } from "./column-order";
import { DataTableColumnsPanel } from "./columns-panel";
import { DataTableProvider, useDataTableContext } from "./context";
import { BodyContent, regionTableProps, regionTables, TableGrid } from "./data-table-regions";
import { classes, STYLE_SELECTORS, varsResolver } from "./data-table-styles";
import { useDisplaySnapshot } from "./display-snapshot";
import { DragInstructions, DragLiveRegion } from "./drag-announcer";
import { warnOnce } from "./env";
import { resolveIcons } from "./icons";
import { KeptTopRow } from "./kept-top-row";
import { resolveLabels } from "./labels";
import { ledgerCommands } from "./ledger-commands";
import { drawnPresentation } from "./list-view";
import { DataTablePagination, DEFAULT_PAGE_SIZE_OPTIONS, PaginationBar } from "./pagination-bar";
import { DEFAULT_SCROLLING_MIN_WIDTH } from "./pinning";
import { partitionProps, rootElementProps, warnOfIdleOptions } from "./prop-partition";
import { useReleasedReport } from "./released-columns";
import { RowReorderScope } from "./row-reorder";
import { DataTableSearch } from "./search";
import { DataTableSelectionBar } from "./selection-bar";
import { DEFAULT_SIZE } from "./size";
import { tableHasFooter } from "./table-footer";
import { useTableParts } from "./table-parts";
import { TruncationTooltip } from "./truncation-tooltip";
import { bodyViewportProps, useBodyLayout } from "./use-body-layout";
import { useColumnGeometry } from "./use-column-geometry";
import { useDataTable } from "./use-data-table";
import { useFocusReveal } from "./use-focus-reveal";
import { useInfiniteLoading } from "./use-infinite-loading";
import { useScrollRegions } from "./use-scroll-regions";
import { useSkeletonRowCount } from "./use-skeleton-row-count";
import { useStylesRevision } from "./use-styles-revision";
import { useTableContextValue } from "./use-table-context-value";
import { useTableHandle } from "./use-table-handle";
import { useTableRowReorder } from "./use-table-row-reorder";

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
  scrollingMinWidth: DEFAULT_SCROLLING_MIN_WIDTH,
  columnMinSizeFromHeader: false,
  virtualizedRows: false,
  virtualizedColumns: false,
  listView: false,
  endReachedOffset: 240,
  loadingMore: false,
  loading: false,
  withColumnHeaders: true,
  withPaginationBar: true,
  pageSizeOptions: DEFAULT_PAGE_SIZE_OPTIONS
} satisfies Partial<DataTableProps>;

function DataTableRoot<TData extends RowData>(_props: DataTableProps<TData>) {
  const props = useProps("DataTable", defaultProps as Partial<DataTableProps<TData>>, _props);

  if (props.table) {
    const { table, ...beside } = props;
    // What the caller gave, never what the theme's defaults did: those are for the tables made here.
    warnOfIdleOptions(_props);

    return (
      <DataTableCore
        presentation={partitionProps(beside).presentation}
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
   * which the partition routes to `useDataTable` and keeps off the DOM, still has to reach
   * `useStyles`. Only the DOM partition is `presentation`.
   */
  stylesProps: DataTableProps<TData>;
  table: TableInstance<TData>;
}

function DataTableFromOptions<TData extends RowData>({ props }: { props: DataTableProps<TData> }) {
  const { options, presentation } = partitionProps(props);
  const table = useDataTable(options);

  return <DataTableCore presentation={presentation} stylesProps={props} table={table} />;
}

/**
 * The Styles API and the words and glyphs the chrome is drawn with.
 */
interface TableStyles {
  /**
   * The Styles API, revised rather than mirrored (`use-styles-revision.ts`): compared by what it
   * resolves, so the rows hear of it only when an answer changes. Every element, the root
   * included, is styled through it.
   */
  stylesRevision: StylesRevision<DataTableStylesNames>;
  labels: Required<DataTableLabels>;
  icons: DataTableIcons;
}

function useTableStyles<TData extends RowData>(
  presentation: DataTableBaseProps<TData>,
  stylesProps: DataTableProps<TData>
): TableStyles {
  const getStyles = useStyles<DataTableFactory>({
    name: "DataTable",
    classes,
    props: stylesProps as DataTableProps,
    className: presentation.className,
    style: presentation.style,
    classNames: presentation.classNames,
    styles: presentation.styles,
    unstyled: presentation.unstyled,
    vars: presentation.vars,
    attributes: presentation.attributes,
    varsResolver
  });
  // `useStyles` hands back a new getter every render. Put straight into the context it would
  // rebuild the context value every render and leave nothing in the body memoized; frozen behind
  // a ref, a real change would never reach the rows. So the getter is compared by what it
  // resolves for every selector — a constant 25-odd, so the cost is per render, never per row.
  const stylesRevision = useStylesRevision(getStyles, STYLE_SELECTORS);
  const labels = useMemo(() => resolveLabels(presentation.labels), [presentation.labels]);
  const icons = useMemo(() => resolveIcons(presentation.icons), [presentation.icons]);

  return {
    stylesRevision,
    labels,
    icons
  };
}

/**
 * What names a row to a screen reader (`row-name.ts`). The leading column is the first that can
 * actually name one: the injected columns hold controls, not identity, and a leading display
 * column (a row number, an actions cluster) has no accessor and would leave every row nameless.
 */
function useRowNaming<TData extends RowData>(
  columns: ColumnGeometry<TData>["columns"],
  getRowLabel: RowNaming<TData>["getRowLabel"],
  labels: Required<DataTableLabels>
): RowNaming<TData> {
  const leadingColumn = useMemo(
    () => columns.find(column => !isInjectedColumn(column.id) && column.accessorFn !== undefined) ?? null,
    [columns]
  );

  return useMemo<RowNaming<TData>>(
    () => {
      return {
        getRowLabel,
        leadingColumn,
        labels
      };
    },
    [getRowLabel, leadingColumn, labels]
  );
}

/* ---- dev guard rails ---- */

function warnPresentationConflicts<TData extends RowData>(
  presentation: DataTableBaseProps<TData>,
  body: BodyLayout,
  status: BodyStatus,
  table: TableInstance<TData>
): void {
  const { horizontalOnly } = body;

  if (status.paginationEnabled && !horizontalOnly && presentation.onEndReached) {
    warnOnce(
      "pagination-and-end-reached",
      "enablePagination and onEndReached are configured together — pagination and infinite loading are mutually exclusive."
    );
  }

  if (horizontalOnly && presentation.virtualizedRows) {
    warnOnce(
      "scrollbars-x-virtualized-rows",
      "scrollbars=\"x\" grows the table to its rows without a vertical viewport — virtualizedRows is ignored (docs/sizing.md#horizontal-only-scrolling)."
    );
  }

  if (horizontalOnly && presentation.onEndReached) {
    warnOnce(
      "scrollbars-x-end-reached",
      "scrollbars=\"x\" grows the table to its rows without a vertical viewport — onEndReached is ignored (docs/sizing.md#horizontal-only-scrolling)."
    );
  }

  if (horizontalOnly && table.options.enableRowPinning === true) {
    warnOnce(
      "scrollbars-x-row-pinning",
      "scrollbars=\"x\" grows the table to its rows without a vertical viewport — enableRowPinning does not apply (docs/sizing.md#horizontal-only-scrolling)."
    );
  }
}

function useUnconstrainedViewportWarning(virtualized: boolean, viewport: HTMLDivElement | null, rowsLength: number): void {
  useEffect(() => {
    if (!virtualized || !viewport || rowsLength <= 50) {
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
  }, [virtualized, viewport, rowsLength]);
}

/* ---- the frame ---- */

interface TableAnnouncementsProps {
  announcerRef: RefObject<HTMLSpanElement | null>;
  rowNavigationHintId: string;
  reorder: TableRowReorder;
  columnOrdering: boolean;
}

/**
 * The table's words, all outside `role="table"` — a table may only own rows: where the active row
 * rests, the keyboard model the viewport's focus stop points at, and the drags'.
 */
function TableAnnouncements({
  announcerRef,
  rowNavigationHintId,
  reorder,
  columnOrdering
}: TableAnnouncementsProps) {
  const {
    activeRowEnabled,
    isTree,
    labels
  } = useDataTableContext();

  return (
    <>
      {activeRowEnabled && (
        <>
          {/* Focus never leaves the viewport when the arrow keys move the current row, so the
            move is visual only unless it is spoken. Written imperatively: a live region wants
            a text change, not a React re-render of the table. */}
          <VisuallyHidden ref={announcerRef} aria-live="polite" role="status" />
          {/* `aria-describedby` resolves by id from anywhere, while a stray element inside
            `role="table"` would not. */}
          <VisuallyHidden id={rowNavigationHintId}>{isTree ? labels.treeNavigation : labels.rowNavigation}</VisuallyHidden>
        </>
      )}

      {(reorder.enabled || columnOrdering) && <DragLiveRegion announcer={reorder.announcer} />}
      {reorder.enabled && <DragInstructions id={reorder.instructionsId} labels={labels} />}
    </>
  );
}

interface BodyScrolling {
  loadMoreRetry: LoadMoreRetry;
  scroll: ScrollRegions;
  handle: TableHandle;
  hasFooter: boolean;
}

/**
 * The body's scrolling: what reaching its end asks for, what follows its offset, and what scrolls
 * it from outside.
 */
function useBodyScrolling<TData extends RowData>(
  table: TableInstance<TData>,
  presentation: DataTableBaseProps<TData>,
  body: BodyLayout,
  geometry: ColumnGeometry<TData>,
  display: DisplayRowsOfRender<TData>
): BodyScrolling {
  const { maybeFireEndReached, loadMoreRetry } = useInfiniteLoading({
    data: table.options.data,
    viewport: body.viewport,
    viewportRef: body.viewportRef,
    onEndReached: body.horizontalOnly ? undefined : presentation.onEndReached,
    endReachedOffset: presentation.endReachedOffset,
    loading: presentation.loading,
    loadingMore: presentation.loadingMore,
    loadMoreError: presentation.loadMoreError
  });
  // A footer says something of each column, of which a list view draws none.
  const hasFooter = !presentation.listView && tableHasFooter(table);
  const scroll = useScrollRegions({
    viewport: body.viewport,
    viewportRef: body.viewportRef,
    columnVariables: geometry.variables,
    heldReach: geometry.heldWidths.reach,
    hasFooter,
    initialScroll: body.initialScroll,
    horizontalOnly: body.horizontalOnly,
    virtualized: body.virtualization !== null,
    rowsLength: table.getRowModel().rows.length,
    showsSkeleton: awaitsFirstRows(presentation, display.displayRowCount),
    onBodyScroll: maybeFireEndReached
  });

  useFocusReveal(body.main, body.viewportRef, scroll);

  const handle = useTableHandle({
    handleRef: presentation.handleRef,
    table,
    viewportRef: body.viewportRef,
    snapshot: display.snapshot,
    geometry
  });

  return {
    loadMoreRetry,
    scroll,
    handle,
    hasFooter
  };
}

interface RowInteractionInput<TData extends RowData> {
  table: TableInstance<TData>;
  presentation: DataTableBaseProps<TData>;
  body: BodyLayout;
  display: DisplayRowsOfRender<TData>;
  rowNaming: RowNaming<TData>;
  scrolling: BodyScrolling;
  instanceId: string;
}

interface RowInteraction {
  keyboard: ActiveRowKeyboard;
  reorder: TableRowReorder;
}

/**
 * What a person does to rows beyond a click: the active row's keyboard, and dragging rows.
 */
function useRowInteraction<TData extends RowData>(input: RowInteractionInput<TData>): RowInteraction {
  const {
    table,
    display,
    rowNaming,
    scrolling
  } = input;
  const ledger = table.options.meta?.ledger;
  const keyboard = useActiveRowKeyboard({
    ledger,
    expansion: ledgerCommands(ledger)?.expansion,
    selection: ledgerCommands(ledger)?.selection,
    snapshot: display.snapshot,
    isTree: Boolean(table.options.getSubRows),
    rowNaming,
    onRowActivate: input.presentation.onRowActivate,
    scrollRowIntoView: scrolling.handle.scrollRowIntoView,
    editsCells: !input.presentation.listView
  });
  const reorder = useTableRowReorder({
    ledger,
    instanceId: input.instanceId,
    labels: rowNaming.labels,
    snapshot: display.snapshot,
    rowNaming,
    viewportRef: input.body.viewportRef,
    headerViewportRef: scrolling.scroll.headerViewportRef,
    columnHeadersVisible: input.presentation.withColumnHeaders !== false,
    scrollRowIntoView: scrolling.handle.scrollRowIntoView
  });

  return { keyboard, reorder };
}

/**
 * Everything the frame draws, as the core composed it for this render.
 */
interface TableFrame<TData extends RowData> {
  presentation: DataTableBaseProps<TData>;
  table: TableInstance<TData>;
  instanceId: string;
  body: BodyLayout;
  geometry: ColumnGeometry<TData>;
  status: BodyStatus;
  scrolling: BodyScrolling;
  interaction: RowInteraction;
  rowNaming: RowNaming<TData>;
}

/**
 * The root element and what stands in it: the root is a flex column that fills its parent, and the
 * body's scroller is the only elastic region.
 */
function DataTableFrame<TData extends RowData>({ frame }: { frame: TableFrame<TData> }) {
  const {
    presentation,
    table,
    body,
    geometry,
    status,
    scrolling
  } = frame;
  const { keyboard, reorder } = frame.interaction;
  const {
    getStyles,
    labels,
    activeRowEnabled,
    size,
    virtualizedRows
  } = useDataTableContext();
  const rowNavigationHintId = `${frame.instanceId}-row-navigation`;
  const tables = regionTables(presentation, body, geometry);
  /* The documented single TData erasure (context.ts) — the render layer below is `any`-bound. */
  const erasedTable = table as TableInstance<any>;
  const { striped } = presentation;

  return (
    <Box
      ref={presentation.ref}
      data-empty={status.isEmpty || undefined}
      data-error={status.errorActive || undefined}
      data-highlight-on-hover={presentation.highlightOnHover || undefined}
      data-list-view={presentation.listView || undefined}
      data-loading={presentation.loading || undefined}
      data-scrollbars={body.scrollbars}
      data-scrolled-end={scrolling.scroll.scrollEdges.end || undefined}
      data-scrolled-start={scrolling.scroll.scrollEdges.start || undefined}
      data-size={size}
      data-skeleton-header={(status.showsSkeleton && geometry.awaitsRows) || undefined}
      data-striped={striped === true ? "odd" : striped || undefined}
      data-underfilled={body.fit.underfilled || undefined}
      data-virtualized-columns={geometry.columnWindow !== null || undefined}
      data-virtualized-rows={virtualizedRows || undefined}
      data-with-bottom-border={presentation.withBottomBorder || undefined}
      data-with-column-borders={presentation.withColumnBorders || undefined}
      data-with-footer={scrolling.hasFooter || undefined}
      data-with-row-borders={presentation.withRowBorders || undefined}
      data-with-table-border={presentation.withTableBorder || undefined}
      {...getStyles("root", { style: geometry.variables })}
      {...rootElementProps(presentation)}
    >
      {/* Resolves `--ledger-row-height` (including `rem`, `calc()`, and ancestor-scoped CSS
        variables) through the browser's own layout engine without entering the ARIA table. */}
      <div ref={body.rowHeightProbeRef} data-ledger-row-height-probe aria-hidden="true" />

      <TableAnnouncements
        announcerRef={keyboard.announcerRef}
        columnOrdering={isColumnOrderingEnabled(table)}
        reorder={reorder}
        rowNavigationHintId={rowNavigationHintId}
      />

      <TableGrid
        body={body}
        geometry={geometry}
        hasFooter={scrolling.hasFooter}
        presentation={presentation}
        reorder={reorder}
        scroll={scrolling.scroll}
        status={status}
        table={erasedTable}
        tables={tables}
        bodyContent={(
          <BodyContent
            body={body}
            geometry={geometry}
            loadMoreRow={scrolling.loadMoreRetry.row}
            presentation={presentation}
            regionTable={tables.body}
            reorder={reorder}
            rowNaming={frame.rowNaming}
            status={status}
            table={erasedTable}
            onVirtualizerChange={scrolling.handle.onVirtualizerChange}
          />
        )}
        viewportProps={bodyViewportProps(presentation, body, status, {
          activeRowEnabled,
          rowNavigationHintId,
          labels,
          loadMoreRetry: scrolling.loadMoreRetry,
          onKeyDown: keyboard.onKeyDown
        })}
      />

      <TruncationTooltip main={body.main} />

      {status.paginationEnabled && presentation.withPaginationBar
        && <PaginationBar pageSizeOptions={presentation.pageSizeOptions ?? DEFAULT_PAGE_SIZE_OPTIONS} table={table} />}
    </Box>
  );
}

function DataTableCore<TData extends RowData>({
  presentation: given,
  stylesProps,
  table
}: RoutedProps<TData>) {
  const presentation = drawnPresentation(given);
  const {
    stylesRevision,
    labels,
    icons
  } = useTableStyles(presentation, stylesProps);
  const body = useBodyLayout(presentation);
  const virtualized = body.virtualization !== null;
  const geometry = useColumnGeometry(table, {
    size: body.size,
    main: body.main,
    viewport: body.viewport,
    tableMinWidth: presentation.tableMinWidth,
    scrollingMinWidth: presentation.scrollingMinWidth ?? DEFAULT_SCROLLING_MIN_WIDTH,
    minSizeFromHeader: presentation.columnMinSizeFromHeader ?? false,
    columnGrow: presentation.columnGrow,
    horizontalSpacing: presentation.horizontalSpacing,
    virtualizedRows: virtualized,
    virtualizedColumns: presentation.virtualizedColumns,
    listView: presentation.listView === true
  });
  const instanceId = useId();
  const ledger = table.options.meta?.ledger;
  const display = useDisplaySnapshot(table);

  useReleasedReport(ledger?.releasedColumns, geometry.released, presentation.onReleasedColumnsChange);

  const rowNaming = useRowNaming(geometry.leafColumns, ledger?.getRowLabel, labels);
  const scrolling = useBodyScrolling(table, presentation, body, geometry, display);
  const { displayRowCount } = display;
  const skeletonRowCount = useSkeletonRowCount({
    viewport: body.viewport,
    isShown: awaitsFirstRows(presentation, displayRowCount),
    awaited: presentation.loadingRowCount,
    pageSize: ledger?.enablePagination === true ? table.state.pagination.pageSize : undefined
  });
  const status = bodyStatus(table, presentation, { displayRowCount, skeletonRowCount }, scrolling.loadMoreRetry);

  warnPresentationConflicts(presentation, body, status, table);
  useUnconstrainedViewportWarning(virtualized, body.viewport, status.rowsLength);

  const interaction = useRowInteraction({
    table,
    presentation,
    body,
    display,
    rowNaming,
    scrolling,
    instanceId
  });
  const contextValue = useTableContextValue({
    ledger,
    commands: ledgerCommands(ledger),
    stylesRevision,
    tableParts: useTableParts(regionTableProps(presentation, body).body),
    labels,
    icons,
    reorder: interaction.reorder,
    instanceId,
    size: body.size,
    filterMode: table.options.manualFiltering ? "server" : "client",
    held: geometry.held,
    virtualized,
    isTree: Boolean(table.options.getSubRows),
    columnHeadersVisible: presentation.withColumnHeaders !== false,
    presentation
  });

  return (
    <DataTableProvider value={contextValue}>
      <RowReorderScope session={interaction.reorder.enabled ? interaction.reorder.session : null}>
        <KeptTopRow
          listView={presentation.listView === true}
          scrollRowToTop={scrolling.handle.scrollRowToTop}
          viewportRef={body.viewportRef}
        >
          <DataTableFrame frame={{
            presentation,
            table,
            instanceId,
            body,
            geometry,
            status,
            scrolling,
            interaction,
            rowNaming
          }}
          />
        </KeptTopRow>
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
