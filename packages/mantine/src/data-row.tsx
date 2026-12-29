import type { ComponentProps, MouseEvent, ReactNode } from "react";

import type { RowReorderChannel } from "./row-reorder";
import type { Cell, DataTableTreeDropPosition, Row } from "./types";
import type { ColumnWindowView } from "./use-column-window";

/**
 * A data row: its cells against the column window, its control cells and its one list cell, or the
 * one full-width cell that stands for them, memoized on the props that change what it draws. Its cells
 * are memoized again, on what the row is and not where it stands: a sort, a filter or a row unfolded
 * above moves rows, and a cell draws the same wherever its row has come to, unless it says where.
 */
import { Table as MantineTable } from "@mantine/core";
import { createContext, memo, use } from "react";

import { followsPlace, isInjectedColumn } from "./build-columns";
import { useDataTableContext } from "./context";
import { DataCell } from "./data-cell";
import { mergeElementProps, resolveElementProps } from "./element-props";
import { endsTextSelection, isOwnEvent } from "./interactive";
import { ListCell } from "./list-cell";
import { pinnedRowStyle } from "./pinning";
import { RowNameContext } from "./row-name";
import { dressed } from "./table-parts";
import { TREE_INDENT_PX } from "./tree-place";
import { windowRowCells, withFillerCell } from "./use-column-window";
import { columnWidthVar } from "./utils";

interface DataRowProps {
  row: Row<any>;
  dataIndex: number;
  /**
   * The body's final display row: its cells draw no separator (docs/styling.md#borders).
   */
  last: boolean;
  /**
   * Display rows below this one, supplied only while merged cells are active — a `spanRows`
   * run ending on the last row shares its bottom edge.
   */
  rowsBelow: number | undefined;
  editingColumnId: string | null;
  /**
   * Row-mode editing targets this row — every editable cell mounts its editor.
   */
  editingRow: boolean;
  /**
   * The channel of the live reorder that lifted this row (docs/rows.md#row-ordering): under a
   * pointer it dims in place, under the keyboard it stays whole on the held plane.
   */
  dragging: RowReorderChannel | undefined;
  /**
   * The lifted row would land on this edge (or inside) of this row — the drop indicator.
   */
  dropSide: DataTableTreeDropPosition | null;
  selected: boolean;
  active: boolean;
  /**
   * The row's spoken name (`row-name.ts`), which the controls in its cells are named by.
   */
  name: string;
  /**
   * The row can be the current row, and so be activated (`enableActiveRow`'s predicate).
   */
  activatable: boolean;
  expanded: boolean;
  canExpand: boolean;
  rowLoading: boolean;
  depth: number;
  treeLevel?: number;
  treePosInSet?: number;
  treeSetSize?: number;
  fullWidthColSpan: number;
  fullWidthContent: ReactNode | null;
  /**
   * Draws the row's one cell beside its control cells in list view; absent in a table.
   */
  renderListRow: ((row: Row<any>) => ReactNode) | undefined;
  pinKey: string;
  columnsKey: string;
  /**
   * Merged cells active for this table (never under virtualization).
   */
  spanning: boolean;
  /**
   * Per-row span signature — spans depend on NEIGHBOR rows, which this row's own props cannot
   * see, so the signature busts the memo when an adjacent change reshapes the merge.
   */
  spanKey: string;
  /**
   * Stable memo token for column definitions and editing behavior that cells read indirectly
   * through the stable TanStack table instance.
   */
  renderVersion: object;
  /**
   * The live column window — `null` renders every visible cell. Window shifts change its
   * identity, which is exactly when a row must redraw.
   */
  columnWindow: ColumnWindowView | null;
  /**
   * The columns stop short of the viewport, and the row carries the filler's cell before its
   * end-pinned cells (docs/sizing.md#the-filler).
   */
  filler: boolean;
  pinnedPosition?: "top" | "bottom";
  /**
   * Sticky offset for pinned rows — measured cumulative height of the pinned rows before it.
   */
  pinnedOffset?: number;
  virtualIndex?: number;
  measureRef?: (element: Element | null) => void;
  ariaRowIndex?: number;
}

/**
 * Where the row being drawn stands among the data rows, for the cells that may say so.
 */
const RowPlaceContext = createContext(-1);
RowPlaceContext.displayName = "@coldsmirk/ledger-mantine/RowPlaceContext";

interface RowPointerHandlers {
  onClick: ((event: MouseEvent) => void) | undefined;
  onContextMenu: ((event: MouseEvent) => void) | undefined;
  onDoubleClick: ((event: MouseEvent) => void) | undefined;
}

/**
 * The row's pointer handlers, which answer the row itself (docs/rows.md#row-interaction): never a
 * link, button or other control inside it, which owns its click, nor a portal's event bubbling
 * through React; and a click or a context menu never at the end of a text selection made in the
 * row.
 */
function useRowPointerHandlers(row: Row<any>, activatable: boolean): RowPointerHandlers {
  const {
    onRowClick,
    onRowActivate,
    onRowDoubleClick,
    onRowContextMenu,
    activeRowEnabled,
    setActiveRow
  } = useDataTableContext();

  const handler = (callback: ((row: Row<any>, event: MouseEvent) => void) | undefined, selecting: boolean) => callback
    ? (event: MouseEvent) => {
        if (isOwnEvent(event, event.currentTarget) && !(selecting && endsTextSelection(event.currentTarget))) {
          callback(row, event);
        }
      }
    : undefined;

  // Activation follows the cursor: with the active row on, a row its predicate keeps out of the
  // keyboard's reach is not activated by a click either, so pointer and keyboard can do the same.
  const activates = !activeRowEnabled || activatable;

  // A click makes the row current before the consumer's own handlers see it. A click is also an
  // activation, so both fire here — `onRowClick` first, as the more specific of the two.
  const onClick = handler(
    onRowClick || (onRowActivate && activates) || (activeRowEnabled && activatable)
      ? (_, event) => {
          if (activeRowEnabled && activatable) {
            setActiveRow?.(row.id);
          }

          onRowClick?.(row, event);

          if (activates) {
            onRowActivate?.(row, event);
          }
        }
      : undefined,
    true
  );

  return {
    onClick,
    onContextMenu: handler(onRowContextMenu, true),
    onDoubleClick: handler(onRowDoubleClick, false)
  };
}

/**
 * What the row says of itself, to assistive tech and to the stylesheet.
 */
function rowAttributes(props: DataRowProps, isTree: boolean, fullWidth: boolean) {
  const {
    active,
    dataIndex,
    expanded,
    selected
  } = props;

  return {
    "aria-busy": props.rowLoading || undefined,
    "aria-current": active || undefined,
    "aria-expanded": isTree && props.canExpand ? expanded : undefined,
    "aria-level": props.treeLevel,
    "aria-posinset": props.treePosInSet,
    "aria-rowindex": props.ariaRowIndex,
    "aria-selected": selected || undefined,
    "aria-setsize": props.treeSetSize,
    "data-active": active || undefined,
    "data-dragging": props.dragging,
    "data-drop-side": props.dropSide ?? undefined,
    "data-editing-row": props.editingRow || undefined,
    "data-expanded": expanded || undefined,
    "data-full-width-row": fullWidth || undefined,
    "data-index": props.virtualIndex,
    "data-last": props.last || undefined,
    "data-parity": dataIndex >= 0 ? dataIndex % 2 === 0 ? "odd" as const : "even" as const : undefined,
    "data-pinned-row": props.pinnedPosition,
    "data-row-id": props.row.id,
    "data-selected": selected || undefined,
    role: "row"
  };
}

/**
 * What the row is, whichever of it a cell draws or only reads from the row: where the row stands, and the drag
 * of another over it, are its `<tr>`'s alone.
 */
type RowCellsProps = Pick<
  DataRowProps,
  | "active"
  | "canExpand"
  | "columnsKey"
  | "columnWindow"
  | "depth"
  | "dragging"
  | "editingColumnId"
  | "editingRow"
  | "expanded"
  | "filler"
  | "pinKey"
  | "pinnedPosition"
  | "renderVersion"
  | "row"
  | "rowLoading"
  | "rowsBelow"
  | "selected"
  | "spanKey"
  | "spanning"
> & {
  /**
   * Ledger's control cells alone are drawn, beside the one cell of a list view.
   */
  controlsAlone: boolean;
};

/**
 * A cell that may say where its row stands: drawn again as the row moves, by which the others are not.
 */
function PlacedCell(props: ComponentProps<typeof DataCell>) {
  use(RowPlaceContext);

  return <DataCell {...props} />;
}

/**
 * A row's cells against the column window: pinned segments in full, the windowed center slice,
 * and spacer cells over the spacer cols (docs/virtualization.md#column-virtualization), then the
 * filler's cell before the end-pinned ones (docs/sizing.md#the-filler). Spanning never coexists
 * with a window (the body gates it), so the two branches stay disjoint.
 */
function RowCellsImpl({
  row,
  controlsAlone,
  canExpand,
  columnWindow,
  depth,
  editingColumnId,
  editingRow,
  filler,
  rowLoading,
  rowsBelow,
  spanning
}: RowCellsProps) {
  const all = row.getVisibleCells();
  const cells = controlsAlone ? all.filter(cell => isInjectedColumn(cell.column.id)) : all;
  const opening = openingCellIndex(all);

  const renderCell = (cell: Cell<any, unknown>, displayIndex: number) => {
    if (spanning && cell.getIsCovered()) {
      return null;
    }

    const CellOfColumn = followsPlace(cell.column) ? PlacedCell : DataCell;

    return (
      <CellOfColumn
        key={cell.id}
        ariaColIndex={columnWindow === null ? undefined : displayIndex + 1}
        canExpand={canExpand}
        cell={cell}
        colSpan={spanning ? cell.getColSpan() : 1}
        depth={depth}
        editing={editingColumnId === cell.column.id}
        isFirstDataCell={displayIndex === opening}
        last={rowsBelow !== undefined && cell.getRowSpan() - 1 === rowsBelow}
        rowEditing={editingRow}
        rowLoading={rowLoading}
        rowSpan={spanning ? cell.getRowSpan() : 1}
      />
    );
  };

  const placed = (cell: Cell<any, unknown>, displayIndex: number) => {
    return { node: renderCell(cell, displayIndex), endZone: cell.column.getIsPinned() === "end" };
  };

  const fillerCell = filler ? "td" : null;

  if (columnWindow === null) {
    return withFillerCell(cells.map((cell, index) => placed(cell, index)), fillerCell);
  }

  const segments = windowRowCells(cells, columnWindow);
  const windowedStart = columnWindow.pinnedStartCount + columnWindow.start;
  const trailingStart = cells.length - columnWindow.pinnedEndCount;

  return withFillerCell([
    ...segments.leading.map((cell, index) => placed(cell, index)),
    ...columnWindow.start > 0 ? [spacerCell("leading")] : [],
    ...segments.windowed.map((cell, index) => placed(cell, windowedStart + index)),
    ...columnWindow.end < columnWindow.centerCount ? [spacerCell("trailing")] : [],
    ...segments.trailing.map((cell, index) => placed(cell, trailingStart + index))
  ], fillerCell);
}

const RowCells = memo(RowCellsImpl);

/**
 * Where the data cells begin, which is after ledger's control cells.
 */
function openingCellIndex(cells: ReadonlyArray<Cell<any, unknown>>): number {
  return cells.findIndex(cell => !isInjectedColumn(cell.column.id));
}

/**
 * A spacer's cell over a spacer col (docs/virtualization.md#column-virtualization), placed in its
 * row as the scrolling columns' — never the end zone's.
 */
function spacerCell(edge: "leading" | "trailing") {
  return { node: <td key={`ledger:spacer-${edge}`} aria-hidden data-ledger-spacer />, endZone: false };
}

function DataRowImpl(props: DataRowProps) {
  const {
    row,
    fullWidthContent,
    renderListRow,
    depth,
    last,
    name
  } = props;
  const {
    getStyles,
    isTree,
    rowProps,
    tableParts
  } = useDataTableContext();
  const handlers = useRowPointerHandlers(row, props.activatable);
  const isFullWidth = fullWidthContent !== null && fullWidthContent !== undefined;
  const given = resolveElementProps(rowProps, row);
  const drawn = mergeElementProps(given, {
    ...rowAttributes(props, isTree, isFullWidth),
    "data-clickable": handlers.onClick ? true : undefined,
    ...handlers,
    ...getStyles("row", { style: pinnedRowStyle(props.pinnedPosition, props.pinnedOffset) })
  });
  const content = isFullWidth
    ? (
        <FullWidthCell
          colSpan={props.fullWidthColSpan}
          last={last}
          paddingInlineStart={fullWidthPaddingInlineStart(
            isTree,
            depth,
            row.getVisibleCells(),
            row.table.options.meta?.ledger?.expansionConfig.placement
          )}
        >
          {fullWidthContent}
        </FullWidthCell>
      )
    : (
        <RowNameContext value={name}>
          <RowPlaceContext value={props.dataIndex}>
            <RowCells
              active={props.active}
              canExpand={props.canExpand}
              columnsKey={props.columnsKey}
              columnWindow={props.columnWindow}
              controlsAlone={renderListRow !== undefined}
              depth={depth}
              dragging={props.dragging}
              editingColumnId={props.editingColumnId}
              editingRow={props.editingRow}
              expanded={props.expanded}
              filler={props.filler}
              pinKey={props.pinKey}
              pinnedPosition={props.pinnedPosition}
              renderVersion={props.renderVersion}
              row={row}
              rowLoading={props.rowLoading}
              rowsBelow={props.rowsBelow}
              selected={props.selected}
              spanKey={props.spanKey}
              spanning={props.spanning}
            />
          </RowPlaceContext>

          {renderListRow !== undefined && (
            <ListCell
              canExpand={props.canExpand}
              depth={depth}
              last={last}
              leading={row.getVisibleCells().every(cell => !isInjectedColumn(cell.column.id))}
              render={renderListRow}
              row={row}
              rowLoading={props.rowLoading}
            />
          )}
        </RowNameContext>
      );

  return given === undefined && tableParts.row !== null
    ? <tr ref={props.measureRef} {...dressed(tableParts.row, drawn)}>{content}</tr>
    : <MantineTable.Tr ref={props.measureRef} {...drawn}>{content}</MantineTable.Tr>;
}

/**
 * The one cell a full-width row draws (`renderFullWidthRow`), across every rendered col.
 */
function FullWidthCell({
  colSpan,
  last,
  paddingInlineStart,
  children
}: {
  colSpan: number;
  last: boolean;
  paddingInlineStart: string | undefined;
  children: ReactNode;
}) {
  const { getStyles, cellRole } = useDataTableContext();

  return (
    <MantineTable.Td
      data-leading
      colSpan={colSpan}
      data-last={last || undefined}
      role={cellRole}
      {...getStyles("cell")}
    >
      <div data-full-width-content style={paddingInlineStart === undefined ? undefined : { paddingInlineStart }}>
        {children}
      </div>
    </MantineTable.Td>
  );
}

/**
 * Where a full-width row's content starts: past the control columns and the tree indent, so it
 * lines up with the first data cell's content.
 */
function fullWidthPaddingInlineStart(
  isTree: boolean,
  depth: number,
  cells: ReadonlyArray<Cell<any, unknown>>,
  expanderPlacement: "column" | "inline" | undefined
): string | undefined {
  if (!isTree) {
    return depth > 0 ? `${depth * TREE_INDENT_PX}px` : undefined;
  }

  const parts = cells
    .slice(0, Math.max(0, openingCellIndex(cells)))
    .map(cell => `var(${columnWidthVar(cell.column.id)}, 0px)`);

  if (depth > 0) {
    parts.push(`${depth * TREE_INDENT_PX}px`);
  }

  if (expanderPlacement === "inline") {
    parts.push("var(--ledger-expander-size, 0px)", "4px");
  }

  if (parts.length === 0) {
    return undefined;
  }

  return parts.length === 1 ? parts[0] : `calc(${parts.join(" + ")})`;
}

export const DataRow = memo(DataRowImpl) as typeof DataRowImpl;
