import type { RowData, SortDirection } from "@tanstack/react-table";
import type { MouseEvent, ReactNode, RefObject } from "react";

import type { HeaderCellPlace } from "./header-cells";
import type { SortToggleSpec } from "./toggle-fns";
import type { Column, Header, TableInstance } from "./types";
import type { ColumnGeometry } from "./use-column-geometry";
import type { ResizerSpec } from "./use-column-resize";

/**
 * The header: sortable labels (full-area button, shift for multi-sort, order badges), the
 * hover-revealed filter popover, the resize handle on the edge it moves, and drag-reorder
 * plumbing. Every state is a data-attribute; every class is a Styles API selector. Column
 * layout — order, visibility, pinning, width, grouping — belongs to `DataTable.ColumnsPanel`,
 * not to the header (docs/columns.md).
 */
import { Table as MantineTable, Tooltip } from "@mantine/core";
import { flexRender } from "@tanstack/react-table";
import { useState } from "react";

import { columnEnableResizing, isInjectedColumn } from "./build-columns";
import { autosizeColumn } from "./column-autosize";
import { useDataTableContext } from "./context";
import { mergeElementProps, resolveElementProps } from "./element-props";
import { FilterPopover } from "./filter-popover";
import { headerRowCells } from "./header-cells";
import { ledgerCommands } from "./ledger-commands";
import { SIZES } from "./size";
import { syncTruncationTitle } from "./truncate";
import { useColumnReorder } from "./use-column-reorder";
import { useColumnResize } from "./use-column-resize";

/**
 * `geometry` arrives as a prop, not through the context or the table: a drag departs from the edge the user
 * grabbed and stops where that render had room for it, and both belong to the render that drew the handle.
 * Reaching for either at event time reaches the shared core, which carries whatever render pass ran last —
 * a discarded one included (docs/architecture.md).
 */
export function TableHeader<TData extends RowData>({
  table,
  geometry,
  resizeGuideRef,
  scrollViewportRef
}: {
  table: TableInstance<TData>;
  geometry: ColumnGeometry<TData>;
  /**
   * The line that shows where the edge in hand would land.
   */
  resizeGuideRef: RefObject<HTMLElement | null>;
  /**
   * The body's scroll viewport, which a column drag along the center zone scrolls near its edges, and the
   * wheel while a column's edge is in hand.
   */
  scrollViewportRef: RefObject<HTMLElement | null>;
}) {
  const {
    getStyles,
    labels,
    announceReorder,
    virtualizedRows,
    headerRowProps
  } = useDataTableContext();
  const reorder = useColumnReorder(table, {
    labels,
    announce: announceReorder,
    scrollViewportRef
  });

  const renderCell = (header: Header<TData, unknown>, { key, ...place }: HeaderCellPlace) => (
    <HeaderCell
      key={key}
      geometry={geometry}
      header={header}
      place={place}
      reorder={reorder}
      resizeGuideRef={resizeGuideRef}
      scrollViewportRef={scrollViewportRef}
      table={table}
    />
  );

  return (
    <MantineTable.Thead {...getStyles("thead")}>
      {table.getHeaderGroups().map((headerGroup, groupIndex) => (
        <MantineTable.Tr
          key={headerGroup.id}
          {...mergeElementProps(resolveElementProps(headerRowProps, headerGroup), {
            "aria-rowindex": virtualizedRows ? groupIndex + 1 : undefined,
            role: "row",
            ...getStyles("headerRow")
          })}
        >
          {headerRowCells("th", headerGroup.headers, geometry, renderCell)}
        </MantineTable.Tr>
      ))}
    </MantineTable.Thead>
  );
}

interface HeaderCellProps<TData extends RowData> {
  header: Header<TData, unknown>;
  table: TableInstance<TData>;
  reorder: ReturnType<typeof useColumnReorder>;
  geometry: ColumnGeometry<TData>;
  resizeGuideRef: RefObject<HTMLElement | null>;
  scrollViewportRef: RefObject<HTMLElement | null>;
  place: Omit<HeaderCellPlace, "key">;
}

/**
 * Ledger's own gate: the TanStack `columnResizingFeature` (and its `getCanResize`) is
 * deliberately unregistered — the drag pipeline is ledger's (docs/sizing.md).
 */
function canResizeColumn<TData extends RowData>(table: TableInstance<TData>, column: Column<TData, unknown>): boolean {
  return table.options.meta?.ledger?.enableColumnResizing === true
    && columnEnableResizing(column.columnDef) !== false
    // Only leaves have a width: the engine resolves and consumes leaf sizing, so a handle on
    // a group header would write a `columnSizing` entry nothing ever reads.
    && column.columns.length === 0;
}

/**
 * What a drag of a column's edge, or a fit of it, decides with, as this render has it. A held column is
 * made no wider than leaves what scrolls its room: past that it would be released, and its edge would land
 * nowhere near the pointer that carried it.
 */
function resizerSpec<TData extends RowData>(
  column: Column<TData, unknown>,
  heldAt: HeaderCellPlace["heldAt"],
  { widths, widestHeld }: ColumnGeometry<TData>
): ResizerSpec {
  const { id, columnDef } = column;
  const declared = columnDef.maxSize ?? Number.MAX_SAFE_INTEGER;

  return {
    columnId: id,
    edge: heldAt?.attributes["data-pinned"] === "end" ? "start" : "end",
    width: widths.byId[id] ?? column.getSize(),
    minSize: columnDef.minSize ?? 20,
    maxSize: () => heldAt === undefined ? declared : Math.min(declared, widestHeld(id))
  };
}

function HeaderCell<TData extends RowData>({
  header,
  table,
  reorder,
  geometry,
  resizeGuideRef,
  scrollViewportRef,
  place
}: HeaderCellProps<TData>) {
  const { getStyles } = useDataTableContext();
  // Of this cell alone: an edge taken in hand draws nothing else of the table anew.
  const [resizing, setResizing] = useState(false);
  const { column } = header;
  const { meta } = column.columnDef;
  const { heldAt } = place;
  const internal = isInjectedColumn(column.id);

  const canSort = column.getCanSort();
  const sorted = column.getIsSorted();
  const dragged = reorder.drag.draggedId === column.id;
  const dropSide = reorder.drag.targetId === column.id ? reorder.drag.side : null;
  const ariaSort = sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined;

  const label = header.isPlaceholder
    ? null
    : flexRender(column.columnDef.header, header.getContext());

  return (
    <MantineTable.Th
      {...mergeElementProps(resolveElementProps(meta?.headerCellProps, header), {
        "aria-colindex": place.ariaColIndex,
        "aria-sort": canSort ? ariaSort : undefined,
        colSpan: place.colSpan,
        "data-align": internal ? "center" : meta?.align,
        "data-dragging": dragged || undefined,
        "data-drop-side": dropSide ?? undefined,
        "data-ledger-column-id": column.id,
        ...heldAt?.attributes,
        "data-resizing": resizing || undefined,
        "data-sortable": canSort || undefined,
        role: "columnheader",
        ...getStyles("headerCell", { style: heldAt?.style }),
        ...reorder.getHeaderProps(column.id)
      })}
    >
      {header.isPlaceholder
        ? null
        : internal
          // Injected headers (checkbox, expand-all) are controls, not text. The label box
          // centers them, as it aligns every label: the cell's own text alignment is Mantine's,
          // and unlayered it is always `start`. The [data-truncate] span stays out — it would
          // clip a control at the cell's content box.
          ? <div {...getStyles("headerLabel")} data-align="center">{label}</div>
          : (
              <>
                {canSort
                  ? <SortButton column={column} label={label} sorted={sorted} table={table} />
                  : (
                      <div {...getStyles("headerLabel")} data-align={meta?.align}>
                        <span data-truncate onPointerEnter={syncTruncationTitle}>{label}</span>
                      </div>
                    )}

                {meta?.filter !== undefined && (
                  <div {...getStyles("headerActions")} data-ledger-no-drag>
                    <FilterPopover column={column} />
                  </div>
                )}

                {canResizeColumn(table, column) && (
                  <ColumnResizer
                    column={column}
                    guideRef={resizeGuideRef}
                    resizing={resizing}
                    spec={resizerSpec(column, heldAt, geometry)}
                    table={table}
                    viewportRef={scrollViewportRef}
                    onResizingChange={setResizing}
                  />
                )}
              </>
            )}
    </MantineTable.Th>
  );
}

interface SortButtonProps<TData extends RowData> {
  column: Column<TData, unknown>;
  table: TableInstance<TData>;
  label: ReactNode;
  sorted: SortDirection | false;
}

/**
 * A sortable column's label: the full-area button a click sorts by, its direction glyph and, in a
 * multi-sort, its place in the order.
 */
function SortButton<TData extends RowData>({
  column,
  table,
  label,
  sorted
}: SortButtonProps<TData>) {
  const {
    getStyles,
    icons,
    size
  } = useDataTableContext();
  const { glyph } = SIZES[size];
  const sortCount = table.atoms.sorting.get().length;
  const sortIndex = column.getSortIndex();
  /**
   * The whole of what a sort click applies, resolved here. v9's own handler asks the column
   * again when the click lands — for the gate, for the direction the cycle turns to next — and
   * both of those reads go to the shared core (`toggle-fns.ts`).
   */
  const spec: SortToggleSpec = {
    canMultiSort: column.getCanMultiSort(),
    columnId: column.id,
    maxMultiSortColCount: table.options.maxMultiSortColCount ?? Number.MAX_SAFE_INTEGER,
    nextOrderMulti: column.getNextSortingOrder(true),
    nextOrderSingle: column.getNextSortingOrder(false)
  };
  // v9's own default, restated: the feature's `getDefaultTableOptions` is merged into the core's
  // options, not into the wrapper's, so reading only `table.options` here would silently make
  // every click a single-sort. A consumer override through `tableOptions` still wins.
  const isMultiSortEvent = table.options.isMultiSortEvent ?? ((event: unknown) => (event as MouseEvent).shiftKey);
  const sorting = ledgerCommands(table.options.meta?.ledger)?.sorting;

  const handleClick = (event: MouseEvent) => {
    sorting?.toggle(spec, spec.canMultiSort && (isMultiSortEvent?.(event) ?? false));
  };

  return (
    // A NATIVE button, reset in ledger's layer: Mantine's UnstyledButton ships an unlayered
    // font-size that defeats the layered `font: inherit` (styling.md).
    <button
      type="button"
      onClick={handleClick}
      {...getStyles("headerLabel")}
      data-align={column.columnDef.meta?.align}
    >
      <span data-truncate onPointerEnter={syncTruncationTitle}>{label}</span>

      <span {...getStyles("sortIndicator")} data-sorted={sorted || undefined}>
        {sorted === "asc" && <icons.sortAsc size={glyph} />}
        {sorted === "desc" && <icons.sortDesc size={glyph} />}
        {sorted === false && <icons.sortable size={glyph} />}
        {sorted !== false && sortCount > 1 && sortIndex >= 0 && <sup>{sortIndex + 1}</sup>}
      </span>
    </button>
  );
}

interface ColumnResizerProps<TData extends RowData> {
  column: Column<TData, unknown>;
  table: TableInstance<TData>;
  guideRef: RefObject<HTMLElement | null>;
  viewportRef: RefObject<HTMLElement | null>;
  resizing: boolean;
  /**
   * Everything a drag or a fit decides with, read in the render that draws the handle: the edge that
   * moves, the width on screen and the constraints this render's definition carries. The handler on the
   * DOM then needs nothing from the table at all (docs/architecture.md).
   */
  spec: ResizerSpec;
  onResizingChange: (resizing: boolean) => void;
}

/**
 * The resize handle on the edge of a column's header that moves: dragged to resize, double-clicked to fit.
 */
function ColumnResizer<TData extends RowData>({
  column,
  table,
  guideRef,
  viewportRef,
  resizing,
  spec,
  onResizingChange
}: ColumnResizerProps<TData>) {
  const { getStyles, labels } = useDataTableContext();
  const { meta } = column.columnDef;
  const pressEdge = useColumnResize({
    guideRef,
    viewportRef,
    onResizingChange,
    setColumnSizing: table.setColumnSizing
  });

  return (
    <Tooltip disabled={resizing} label={labels.resizeColumn} openDelay={500}>
      <div
        // A pointer-only affordance, hidden from assistive tech on purpose: it takes no focus and
        // answers no key, and the keyboard route to the same `columnSizing` entry is the columns
        // panel's width field (docs/accessibility.md). Announcing an inoperable control would be
        // worse than announcing nothing; the hint rides a hover Tooltip for the mouse, disabled
        // mid-drag so it never chases the handle.
        aria-hidden
        data-ledger-no-drag
        data-ledger-resizer
        data-resizing={resizing || undefined}
        onClick={event => event.stopPropagation()}
        onDoubleClick={event => {
          const main = event.currentTarget.closest<HTMLElement>(".ledger-main");

          if (main) {
            // The fit also asks whether the header reserves room for a filter control.
            autosizeColumn(
              table.setColumnSizing,
              {
                ...spec,
                hasFilter: meta?.filter !== undefined,
                truncate: meta?.truncate === true
              },
              main
            );
          }
        }}
        onPointerDown={event => pressEdge(event, spec)}
        {...getStyles("resizer")}
      />
    </Tooltip>
  );
}
