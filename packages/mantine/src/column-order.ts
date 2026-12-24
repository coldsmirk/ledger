import type { RowData } from "@tanstack/react-table";

import type { Column, TableInstance } from "./types";

import { isColumnOrderable, isInjectedColumn } from "./build-columns";

/**
 * Pure edits over TanStack's flat `columnOrder` array, shared by the two affordances that
 * reorder columns: the header drag (`use-column-reorder.ts`) and the columns panel
 * (`columns-panel.tsx`).
 *
 * The flat array is the ONLY thing `columnOrder` governs — a pinned column's position comes from
 * its index inside `columnPinning.start` / `.end` instead (TanStack's `getStartLeafColumns` maps
 * over that array, while `getCenterLeafColumns` filters the `columnOrder`-sorted leaf list). So
 * reordering the center zone edits `columnOrder`, and reordering a pinned zone edits
 * `columnPinning` — never both.
 */

/**
 * The flat order to edit from: the state order stripped of ids the table no longer defines, with
 * any column it never mentioned appended in definition order. An empty slice means "definition
 * order", which is exactly `getAllLeafColumns()`.
 */
export function resolveColumnOrder<TData extends RowData>(table: TableInstance<TData>): string[] {
  const leafIds = table.getAllLeafColumns().map(column => column.id);
  // Slice atoms exist on both the hook wrapper and the core instance handed to header renderers.
  const columnOrder = table.atoms.columnOrder.get();

  if (columnOrder.length === 0) {
    return leafIds;
  }

  return [
    ...columnOrder.filter(id => leafIds.includes(id)),
    ...leafIds.filter(id => !columnOrder.includes(id))
  ];
}

/**
 * The visible leaf columns in the order they are displayed in, those pinned to the start first and those
 * pinned to the end last: TanStack's `getVisibleLeafColumns` alone knows nothing of pinning.
 */
export function displayedColumns<TData extends RowData>(table: TableInstance<TData>): Array<Column<TData, unknown>> {
  return [
    ...table.getStartVisibleLeafColumns(),
    ...table.getCenterVisibleLeafColumns(),
    ...table.getEndVisibleLeafColumns()
  ];
}

export interface ColumnDropTarget {
  id: string;
  side: "before" | "after";
}

/**
 * The three runs of leaf columns in table display order: the lists the columns panel renders,
 * and the one a drag moves a column along. `start` / `center` / `end` are TanStack's own words
 * (`getStartLeafColumns` / `getCenterLeafColumns` / `getEndLeafColumns`); "zone" is ledger's
 * collective noun for them, because TanStack names the accessors but never the set.
 */
export type ColumnZone = "start" | "center" | "end";

export function getColumnZone<TData extends RowData>(table: TableInstance<TData>, columnId: string): ColumnZone | null {
  const pinned = table.getColumn(columnId)?.getIsPinned();

  return pinned === "start" || pinned === "end" ? pinned : pinned === false ? "center" : null;
}

/**
 * Whether columns are dragged into a new order — in the header and in the columns panel alike:
 * `enableColumnOrdering` over a single-row header, since with column groups sibling order inside
 * a group is ambiguous.
 */
export function isColumnOrderingEnabled<TData extends RowData>(table: TableInstance<TData>): boolean {
  return isColumnOrderingAsked(table) && table.getHeaderGroups().length === 1;
}

/**
 * Whether `enableColumnOrdering` is asked of a table its header groups keep it off for — what the
 * header drag warns of once in development.
 */
export function isColumnOrderingRefused<TData extends RowData>(table: TableInstance<TData>): boolean {
  return isColumnOrderingAsked(table) && !isColumnOrderingEnabled(table);
}

function isColumnOrderingAsked<TData extends RowData>(table: TableInstance<TData>): boolean {
  return table.options.meta?.ledger?.enableColumnOrdering === true;
}

export function isColumnIdOrderable<TData extends RowData>(table: TableInstance<TData>, columnId: string): boolean {
  const column = table.getColumn(columnId);

  return column !== undefined && isColumnOrderable(column);
}

/**
 * The leaf columns of `zone` in display order, hidden ones included.
 */
export function getZoneLeafColumns<TData extends RowData>(
  table: TableInstance<TData>,
  zone: ColumnZone
): Array<Column<TData, unknown>> {
  return zone === "start"
    ? table.getStartLeafColumns()
    : zone === "end"
      ? table.getEndLeafColumns()
      : table.getCenterLeafColumns();
}

/**
 * The columns of `zone` that can be dragged or dropped beside, in display order, hidden ones
 * included: the list a reorder edits, and the one every drag of the zone moves along.
 */
export function getOrderableZoneColumns<TData extends RowData>(
  table: TableInstance<TData>,
  zone: ColumnZone
): Array<Column<TData, unknown>> {
  return getZoneLeafColumns(table, zone).filter(column => isColumnOrderable(column));
}

/**
 * Move `columnId` to sit immediately before or after `target.id`. Returns the input untouched
 * when the target is no longer part of the order.
 */
export function moveColumnBeside(order: string[], columnId: string, target: ColumnDropTarget): string[] {
  const without = order.filter(id => id !== columnId);
  const targetIndex = without.indexOf(target.id);

  if (targetIndex === -1) {
    return order;
  }

  const insertAt = target.side === "before" ? targetIndex : targetIndex + 1;

  return [...without.slice(0, insertAt), columnId, ...without.slice(insertAt)];
}

/**
 * Rewrite the flat order so the center columns read `nextCenterIds`, leaving every pinned column
 * in the slot it already occupies: each center slot takes the next id off the new sequence.
 * Pinned ids keep their flat positions because those positions are inert — a pinned column
 * renders from its `columnPinning` index, not from here.
 */
export function applyCenterOrder(order: string[], nextCenterIds: string[]): string[] {
  const centerIds = new Set(nextCenterIds);
  const queue = [...nextCenterIds];

  return order.map(id => centerIds.has(id) ? queue.shift()! : id);
}

/**
 * Reorder a header inside its current display zone. Pin controls are the only way to cross a
 * zone boundary; a drop across one is rejected so the visual affordance never lies.
 */
export function reorderColumnWithinZone<TData extends RowData>(
  table: TableInstance<TData>,
  columnId: string,
  target: ColumnDropTarget
): boolean {
  if (!isColumnIdOrderable(table, columnId) || !isColumnIdOrderable(table, target.id)) {
    return false;
  }

  const zone = getColumnZone(table, columnId);

  if (!zone || getColumnZone(table, target.id) !== zone) {
    return false;
  }

  const orderableIds = getOrderableZoneColumns(table, zone).map(column => column.id);
  const nextOrderableIds = moveColumnBeside(orderableIds, columnId, target);

  if (zone === "center") {
    table.setColumnOrder(applyCenterOrder(resolveColumnOrder(table), nextOrderableIds));

    return true;
  }

  // A pinned zone's order is its `columnPinning` array, which ledger's own columns are kept out of.
  const pinnedIds = (pinned: "start" | "end") => getZoneLeafColumns(table, pinned)
    .filter(column => !isInjectedColumn(column.id))
    .map(column => column.id);
  const nextZoneOrder = applyCenterOrder(pinnedIds(zone), nextOrderableIds);

  table.setColumnPinning({
    start: zone === "start" ? nextZoneOrder : pinnedIds("start"),
    end: zone === "end" ? nextZoneOrder : pinnedIds("end")
  });

  return true;
}
