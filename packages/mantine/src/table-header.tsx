import type { ColumnSizingState, RowData, SortDirection } from "@tanstack/react-table";
import type { MouseEvent, ReactNode, RefObject } from "react";

import type { SortToggleSpec } from "./toggle-fns";
import type { Column, Header, TableInstance } from "./types";
import type { ResizerSpec } from "./use-column-resize";
import type { ColumnWindowView } from "./use-column-window";

/**
 * The header: sortable labels (full-area button, shift for multi-sort, order badges), the
 * hover-revealed filter popover, the resize handle on the trailing edge, and drag-reorder
 * plumbing. Every state is a data-attribute; every class is a Styles API selector. Column
 * layout — order, visibility, pinning, width, grouping — belongs to `DataTable.ColumnsPanel`,
 * not to the header (docs/columns.md).
 */
import { Table as MantineTable, Tooltip } from "@mantine/core";
import { flexRender } from "@tanstack/react-table";

import { columnEnableResizing, isInternalColumn } from "./build-columns";
import { autosizeColumn } from "./column-autosize";
import { useDataTableContext } from "./context";
import { mergeElementProps, resolveElementProps } from "./element-props";
import { FilterPopover } from "./filter-popover";
import { ledgerCommands } from "./ledger-commands";
import { pinnedCellStyle, pinnedEdge } from "./pinning";
import { SIZES } from "./size";
import { syncTruncationTitle } from "./truncate";
import { useColumnReorder } from "./use-column-reorder";
import { useColumnResize } from "./use-column-resize";
import { headerInEndZone, windowHeaderCells, withFillerCell } from "./use-column-window";

/**
 * `columnWidths` and `columnSizing` arrive as props, not through the context or the table: a drag
 * departs from the edge the user grabbed and restores what that render had, and both belong to
 * the render that drew the handle. Reaching for either at event time reaches the shared core,
 * which carries whatever render pass ran last — a discarded one included
 * (docs/architecture.md).
 */
export function TableHeader<TData extends RowData>({
  table,
  columnWidths,
  columnSizing,
  columnWindow,
  filler,
  scrollViewportRef
}: {
  table: TableInstance<TData>;
  columnWidths: Record<string, number>;
  columnSizing: ColumnSizingState;
  columnWindow: ColumnWindowView | null;
  /**
   * The columns stop short of the viewport, and each row carries the filler's cell
   * (docs/sizing.md#the-filler).
   */
  filler: boolean;
  /**
   * The body's scroll viewport, which a column drag along the center zone scrolls near its edges.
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
  const resize = useColumnResize(table.setColumnSizing);

  const renderCell = (
    header: Header<TData, unknown>,
    colSpan: number | undefined,
    ariaColIndex: number | undefined
  ) => (
    <HeaderCell
      key={header.id}
      ariaColIndex={ariaColIndex}
      colSpan={colSpan}
      columnSizing={columnSizing}
      columnWidths={columnWidths}
      header={header}
      reorder={reorder}
      resize={resize}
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
          {withFillerCell(
            columnWindow === null
              ? headerGroup.headers.map(header => { return { node: renderCell(header, undefined, undefined), endZone: headerInEndZone(header) }; })
              : windowHeaderCells(headerGroup.headers, columnWindow).map(cell => cell.kind === "spacer"
                  ? { node: <th key={`ledger:spacer-${cell.edge}`} aria-hidden data-ledger-spacer />, endZone: false }
                  : { node: renderCell(cell.header, cell.colSpan, cell.ariaColIndex), endZone: headerInEndZone(cell.header) }),
            filler ? "th" : null
          )}
        </MantineTable.Tr>
      ))}
    </MantineTable.Thead>
  );
}

interface HeaderCellProps<TData extends RowData> {
  header: Header<TData, unknown>;
  table: TableInstance<TData>;
  reorder: ReturnType<typeof useColumnReorder>;
  resize: ReturnType<typeof useColumnResize>;
  columnWidths: Record<string, number>;
  columnSizing: ColumnSizingState;
  /**
   * Both set only under a column window: the clamp rule's colSpan (use-column-window.ts)
   * replaces `header.colSpan`, and the 1-based position covers windowed-out columns too.
   */
  colSpan: number | undefined;
  ariaColIndex: number | undefined;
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

function HeaderCell<TData extends RowData>({
  header,
  table,
  reorder,
  resize,
  columnWidths,
  columnSizing,
  colSpan,
  ariaColIndex
}: HeaderCellProps<TData>) {
  const { getStyles } = useDataTableContext();
  const { column } = header;
  const { meta } = column.columnDef;
  const internal = isInternalColumn(column.id);

  const canSort = column.getCanSort();
  const sorted = column.getIsSorted();
  const resizing = resize.resizingId === column.id;
  const dragged = reorder.drag.draggedId === column.id;
  const dropSide = reorder.drag.targetId === column.id ? reorder.drag.side : null;
  const ariaSort = sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined;

  const label = header.isPlaceholder
    ? null
    : flexRender(column.columnDef.header, header.getContext());

  return (
    <MantineTable.Th
      {...mergeElementProps(resolveElementProps(meta?.headerCellProps, header), {
        "aria-colindex": ariaColIndex,
        "aria-sort": canSort ? ariaSort : undefined,
        colSpan: colSpan ?? header.colSpan,
        "data-align": internal ? "center" : meta?.align,
        "data-dragging": dragged || undefined,
        "data-drop-side": dropSide ?? undefined,
        "data-ledger-column-id": column.id,
        "data-pinned": column.getIsPinned() || undefined,
        "data-pinned-edge": pinnedEdge(column),
        "data-resizing": resizing || undefined,
        "data-sortable": canSort || undefined,
        role: "columnheader",
        ...getStyles("headerCell", { style: pinnedCellStyle(column) }),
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
                    resize={resize}
                    resizing={resizing}
                    table={table}
                    spec={{
                      columnId: column.id,
                      width: columnWidths[column.id] ?? column.getSize(),
                      minSize: column.columnDef.minSize ?? 20,
                      maxSize: column.columnDef.maxSize ?? Number.MAX_SAFE_INTEGER,
                      sizingEntry: columnSizing[column.id]
                    }}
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
  resize: ReturnType<typeof useColumnResize>;
  resizing: boolean;
  /**
   * Everything a drag or a fit decides with, read in the render that draws the handle — the
   * width on screen, the constraints this render's definition carries and the entry Escape puts
   * back. The handler on the DOM then needs nothing from the table at all (docs/architecture.md).
   */
  spec: ResizerSpec;
}

/**
 * The resize handle on a column header's trailing edge: dragged to resize, double-clicked to fit.
 */
function ColumnResizer<TData extends RowData>({
  column,
  table,
  resize,
  resizing,
  spec
}: ColumnResizerProps<TData>) {
  const { getStyles, labels } = useDataTableContext();
  const { meta } = column.columnDef;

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
        {...resize.getResizerProps(spec)}
        {...getStyles("resizer")}
      />
    </Tooltip>
  );
}
