import type { TableProps } from "@mantine/core";
import type { RowData } from "@tanstack/react-table";
import type { ComponentProps, CSSProperties, ReactNode, Ref, RefObject } from "react";

import type { BodyStatus } from "./body-status";
import type { DataTableBaseProps } from "./data-table-props";
import type { LoadMoreRow } from "./load-more-retry";
import type { RowNaming } from "./row-name";
import type { TableBodyProps } from "./table-body";
import type { DataTableScrollbars, TableInstance } from "./types";
import type { BodyLayout } from "./use-body-layout";
import type { ColumnGeometry } from "./use-column-geometry";
import type { ScrollRegions } from "./use-scroll-regions";
import type { TableRowReorder } from "./use-table-row-reorder";

/**
 * The table's regions as drawn (docs/sizing.md): the element that is the ARIA table, and in it
 * the header, the scrolling body and the footer, each a presentational table on the one shared
 * colgroup. Header and body render as separate tables so the vertical scroller owns only the
 * body; identical props, colgroup and root-level column variables keep their layouts pixel-equal,
 * and the header and footer follow the body's horizontal scroll.
 */
import { Table as MantineTable, ScrollArea } from "@mantine/core";
import { useRef } from "react";

import { BodyPanels } from "./body-panels";
import { useDataTableContext } from "./context";
import { SIZES } from "./size";
import { TableBody } from "./table-body";
import { TableFooter } from "./table-footer";
import { TableHeader } from "./table-header";
import { bodyScrollbars } from "./use-body-layout";
import { useFooterContent } from "./use-footer-content";
import { toPx } from "./utils";

/**
 * What every region's table is drawn with.
 */
export interface RegionTable {
  tableProps: TableProps;
  /**
   * Merged into the `table` selector's own style.
   */
  tableStyle: CSSProperties;
  cols: ReactNode[];
}

export function RegionTableElement({ table, children }: { table: RegionTable; children: ReactNode }) {
  const { getStyles } = useDataTableContext();

  return (
    <MantineTable {...table.tableProps} {...getStyles("table", { style: table.tableStyle })}>
      <colgroup>{table.cols}</colgroup>
      {children}
    </MantineTable>
  );
}

interface HeaderRegionProps {
  viewportRef: RefObject<HTMLDivElement | null>;
  bodyViewportRef: RefObject<HTMLDivElement | null>;
  resizeGuideRef: RefObject<HTMLDivElement | null>;
  table: TableInstance<any>;
  geometry: ColumnGeometry<any>;
  regionTable: RegionTable;
}

export function HeaderRegion({
  viewportRef,
  bodyViewportRef,
  resizeGuideRef,
  table,
  geometry,
  regionTable
}: HeaderRegionProps) {
  const { getStyles } = useDataTableContext();

  return (
    <div ref={viewportRef} {...getStyles("header")}>
      <RegionTableElement table={regionTable}>
        <TableHeader
          geometry={geometry}
          resizeGuideRef={resizeGuideRef}
          scrollViewportRef={bodyViewportRef}
          table={table}
        />
      </RegionTableElement>
    </div>
  );
}

interface FooterRegionProps {
  viewportRef: RefObject<HTMLDivElement | null>;
  ariaRowIndexStart: number | undefined;
  table: TableInstance<any>;
  geometry: ColumnGeometry<any>;
  regionTable: RegionTable;
}

export function FooterRegion({
  viewportRef,
  ariaRowIndexStart,
  table,
  geometry,
  regionTable
}: FooterRegionProps) {
  const { getStyles } = useDataTableContext();

  useFooterContent(viewportRef, geometry.onContentDrawn);

  return (
    <div ref={viewportRef} {...getStyles("footer")}>
      <RegionTableElement table={regionTable}>
        <TableFooter
          ariaRowIndexStart={ariaRowIndexStart}
          columnWindow={geometry.columnWindow}
          filler={geometry.filler}
          table={table}
        />
      </RegionTableElement>
    </div>
  );
}

interface BodyScrollerProps {
  scrollbars: DataTableScrollbars;
  /**
   * The body scrolls sideways, and its bar is given room beneath the last row.
   */
  overflowsX: boolean;
  viewportRef: Ref<HTMLDivElement>;
  viewportProps: Omit<ComponentProps<"div">, "ref">;
  onScrollPositionChange: () => void;
  children: ReactNode;
}

/**
 * One scroller whichever axes it scrolls, so that a theme reaches its bars alike. An axis without a
 * bar is `overflow: hidden`: nothing scrolls on it and the wheel goes on to the page.
 *
 * overscroll-behavior: none on each axis the body scrolls — rubber-band overscroll translates the
 * body past its clamped scroll position, which the mirrored header/footer can never follow; the
 * regions shear apart for the duration of the bounce. On an axis whose content fits, nothing
 * bounces, and the wheel goes on to the page: a table grown to its rows in a scrolling page must
 * not hold the page still under the pointer.
 *
 * Transparent track/corner — Mantine tints them on hover through unlayered rules that defeat any
 * layered override, so inline is the only seat that wins; the thumb is its own element and keeps
 * its background.
 */
export function BodyScroller({
  scrollbars,
  overflowsX,
  viewportRef,
  viewportProps,
  onScrollPositionChange,
  children
}: BodyScrollerProps) {
  const { getStyles } = useDataTableContext();

  return (
    <ScrollArea
      {...getStyles("scroller")}
      data-overflows-x={overflowsX || undefined}
      scrollbars={scrollbars}
      type="hover"
      viewportProps={viewportProps}
      viewportRef={viewportRef}
      styles={{
        corner: { backgroundColor: "transparent" },
        scrollbar: { backgroundColor: "transparent" }
      }}
      onScrollPositionChange={onScrollPositionChange}
    >
      {children}
    </ScrollArea>
  );
}

/**
 * The Mantine props of the tables the regions draw. Borders, stripes and the hover are ledger-owned at cell
 * level (docs/styling.md): those props become root data-attributes, and Mantine's own are off whatever a
 * theme has for its `Table`s. When an explicit row height is set (`rowHeight` or `--ledger-row-height`) and
 * the consumer did not pass `verticalSpacing`, body cells drop `size`'s default vertical padding so compact
 * row heights are never inflated past what was asked; headers and footers keep their own.
 */
export function regionTableProps<TData extends RowData>(
  presentation: DataTableBaseProps<TData>,
  { size, rowHeight }: Pick<BodyLayout, "size" | "rowHeight">
): { region: TableProps; body: TableProps } {
  const scale = SIZES[size];
  const { verticalSpacing } = presentation;
  const region = {
    highlightOnHover: false,
    horizontalSpacing: presentation.horizontalSpacing ?? scale.horizontalSpacing,
    layout: "fixed" as const,
    role: "presentation" as const,
    striped: false,
    tabularNums: presentation.tabularNums,
    verticalSpacing: verticalSpacing ?? scale.verticalSpacing,
    withColumnBorders: false,
    withRowBorders: false,
    withTableBorder: false
  };

  return {
    region,
    body: { ...region, verticalSpacing: verticalSpacing ?? (rowHeight.explicit ? 0 : scale.verticalSpacing) }
  };
}

/**
 * The tables the regions draw.
 */
export function regionTables<TData extends RowData>(
  presentation: DataTableBaseProps<TData>,
  body: BodyLayout,
  geometry: ColumnGeometry<TData>
): { region: RegionTable; body: RegionTable } {
  const tableProps = regionTableProps(presentation, body);
  // Exact table width (the engine's total, and the filler where the columns stop short) — the
  // browser never redistributes column widths; `border-collapse: separate` is inline because the
  // host's unlayered `collapse` would win, and collapse drops borders on stuck sticky cells
  // (docs/styling.md). So is the type: Mantine's `Table` sets its own font size, which unlayered
  // beats the size the root hands down (docs/styling.md#size), and the root's is the one every
  // table has to inherit.
  const tableWidth = geometry.widths.total + geometry.widths.filler;
  // A list view is as wide as its room, which its one cell takes.
  const listWidth = presentation.listView ? "100%" : undefined;
  const tableStyle = {
    width: listWidth ?? (tableWidth > 0 ? tableWidth : undefined),
    minWidth: toPx(presentation.tableMinWidth),
    borderCollapse: "separate" as const,
    borderSpacing: 0,
    fontSize: "inherit"
  };

  return {
    region: {
      tableProps: tableProps.region,
      tableStyle,
      cols: geometry.cols
    },
    body: {
      tableProps: tableProps.body,
      tableStyle,
      cols: geometry.cols
    }
  };
}

interface BodyContentProps<TData extends RowData> {
  presentation: DataTableBaseProps<TData>;
  table: TableInstance<any>;
  body: BodyLayout;
  geometry: ColumnGeometry<TData>;
  status: BodyStatus;
  regionTable: RegionTable;
  loadMoreRow: LoadMoreRow | null;
  reorder: TableRowReorder;
  rowNaming: RowNaming<TData>;
  onVirtualizerChange: TableBodyProps["onVirtualizerChange"];
}

/**
 * What the body's scroller holds: the body table, and the panel the body's state calls for.
 */
export function BodyContent<TData extends RowData>(props: BodyContentProps<TData>) {
  const {
    presentation,
    body,
    geometry,
    status,
    reorder
  } = props;
  const { virtualizedRows } = useDataTableContext();

  return (
    <>
      <RegionTableElement table={props.regionTable}>
        <TableBody
          barRoom={body.fit.barRoom}
          columnWindow={geometry.columnWindow}
          filler={geometry.filler}
          initialScroll={body.initialScroll}
          linedFoot={presentation.withColumnBorders === true && body.fit.overflowsX && !body.fit.underfilled}
          loadMoreRow={props.loadMoreRow}
          renderFullWidthRow={presentation.renderFullWidthRow as TableBodyProps["renderFullWidthRow"]}
          renderListRow={presentation.listView ? presentation.renderListRow as TableBodyProps["renderListRow"] : undefined}
          reorderSource={reorder.enabled ? reorder.session.source : null}
          reorderTarget={reorder.enabled ? reorder.session.target : null}
          rowNaming={props.rowNaming}
          showsSkeleton={status.showsSkeleton}
          skeletonRowCount={status.skeletonRowCount}
          table={props.table}
          viewportRef={body.viewportRef}
          virtualization={body.virtualization}
          onVirtualizerChange={props.onVirtualizerChange}
          onWindowDrawn={geometry.onContentDrawn}
        />
      </RegionTableElement>

      <BodyPanels
        ariaRowIndex={virtualizedRows ? status.headerRowCount + status.bodyAriaRowCount : undefined}
        colCount={geometry.colCount}
        emptyState={presentation.emptyState}
        error={status.errorActive ? presentation.error : undefined}
        filtersActive={status.filtersActive}
        isEmpty={status.isEmpty}
        loading={presentation.loading === true}
        rowsLength={status.rowsLength}
        onRetry={presentation.onRetry}
      />
    </>
  );
}

export interface TableGridProps<TData extends RowData> {
  presentation: DataTableBaseProps<TData>;
  table: TableInstance<any>;
  body: BodyLayout;
  geometry: ColumnGeometry<TData>;
  status: BodyStatus;
  scroll: ScrollRegions;
  reorder: TableRowReorder;
  tables: { region: RegionTable; body: RegionTable };
  hasFooter: boolean;
  viewportProps: Omit<ComponentProps<"div">, "ref">;
  bodyContent: ReactNode;
}

/**
 * The element that is the table — the ARIA table or treegrid the native tables only draw.
 */
export function TableGrid<TData extends RowData>(props: TableGridProps<TData>) {
  const {
    presentation,
    table,
    body,
    geometry,
    status,
    scroll,
    reorder,
    tables
  } = props;
  const {
    getStyles,
    isTree,
    labels,
    virtualizedRows
  } = useDataTableContext();
  const resizeGuideRef = useRef<HTMLDivElement>(null);
  const hasHeader = presentation.withColumnHeaders !== false;

  return (
    <div
      // On the element that is the table: `aria-busy` is defined for the widget whose content is
      // being updated, and the root carries no role for it to qualify.
      ref={body.setMain}
      aria-busy={presentation.loading || undefined}
      aria-colcount={geometry.columnWindow === null ? undefined : geometry.columnWindow.totalLeafCount}
      aria-describedby={presentation["aria-describedby"]}
      aria-label={presentation["aria-label"]}
      aria-labelledby={presentation["aria-labelledby"]}
      aria-rowcount={virtualizedRows ? status.ariaRowCount : undefined}
      role={isTree ? "treegrid" : "table"}
      {...getStyles("main")}
    >
      {reorder.showRootDropZone && (
        <div
          ref={reorder.attachRootDropZone}
          data-root-drop-zone
          aria-hidden="true"
          data-drop-side={reorder.session.target !== null && reorder.session.target.rowId === null ? "inside" : undefined}
        >
          {labels.rowReorderToRoot}
        </div>
      )}

      {hasHeader && (
        <HeaderRegion
          bodyViewportRef={body.viewportRef}
          geometry={geometry}
          regionTable={tables.region}
          resizeGuideRef={resizeGuideRef}
          table={table}
          viewportRef={scroll.headerViewportRef}
        />
      )}

      <BodyScroller
        overflowsX={body.fit.overflowsX}
        scrollbars={bodyScrollbars(body, status)}
        viewportProps={props.viewportProps}
        viewportRef={body.assignViewport}
        onScrollPositionChange={scroll.onScrollPositionChange}
      >
        {props.bodyContent}
      </BodyScroller>

      {props.hasFooter && (
        <FooterRegion
          ariaRowIndexStart={virtualizedRows ? status.footerAriaRowIndexStart : undefined}
          geometry={geometry}
          regionTable={tables.region}
          table={table}
          viewportRef={scroll.footerViewportRef}
        />
      )}

      {/* Shown and moved by the drag of a column's edge (`use-column-resize.ts`), never by a render. */}
      {hasHeader && table.options.meta?.ledger?.enableColumnResizing === true
        && <div ref={resizeGuideRef} hidden aria-hidden="true" {...getStyles("resizeGuide")} />}
    </div>
  );
}
