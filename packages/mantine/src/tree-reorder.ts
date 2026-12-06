import type { RowData } from "@tanstack/react-table";

import type { DataTableTreeDropPosition, DataTableTreeRowDrop, Row } from "./types";

export interface TreeDropTarget {
  /**
   * Target row id, or `null` for the top-level root drop zone (`enableTreeRootDrop`).
   */
  rowId: string | null;
  side: DataTableTreeDropPosition;
}

/**
 * True when `candidate` is nested strictly underneath the row with `ancestorId`.
 */
export function isDescendantRow<TData extends RowData>(
  candidate: Row<TData>,
  ancestorId: string
): boolean {
  let parent = candidate.getParentRow();

  while (parent !== undefined) {
    if (parent.id === ancestorId) {
      return true;
    }

    parent = parent.getParentRow();
  }

  return false;
}

/**
 * Whether dropping `source` at `(targetRow, position)` is legal and would actually change the
 * row's placement in the tree. Rejects self-drops, ancestor-into-descendant cycles, no-op moves
 * (already root, already a direct child when dropping `"inside"`, or already immediately adjacent
 * when dropping `"before"` / `"after"`), and any placement rejected by `canDropTreeRow`.
 */
export function isTreeDropAllowed<TData extends RowData>(
  source: Row<TData>,
  targetRow: Row<TData> | null,
  position: DataTableTreeDropPosition,
  rows: ReadonlyArray<Row<TData>>,
  canDropTreeRow?: (drop: DataTableTreeRowDrop<TData>) => boolean
): boolean {
  if (targetRow === null) {
    if (source.depth === 0) {
      return false;
    }

    return canDropTreeRow?.({
      row: source,
      targetRow: null,
      position
    }) ?? true;
  }

  if (targetRow.id === source.id || isDescendantRow(targetRow, source.id)) {
    return false;
  }

  if (position === "inside" && source.parentId === targetRow.id) {
    return false;
  }

  if ((position === "before" || position === "after") && source.parentId === targetRow.parentId) {
    const siblings = rows.filter(candidate => candidate.parentId === targetRow.parentId);
    const sourceIndex = siblings.findIndex(candidate => candidate.id === source.id);
    const targetIndex = siblings.findIndex(candidate => candidate.id === targetRow.id);

    if (sourceIndex !== -1 && targetIndex !== -1) {
      if (position === "before" && sourceIndex === targetIndex - 1) {
        return false;
      }

      if (position === "after" && sourceIndex === targetIndex + 1) {
        return false;
      }
    }
  }

  return canDropTreeRow?.({
    row: source,
    targetRow,
    position
  }) ?? true;
}

/**
 * The 3-zone drop placement a pointer at `y` indicates over rendered tree rows: the top 25% of a
 * row is `"before"`, the middle 50% is `"inside"`, and the bottom 25% is `"after"`. When
 * `siblingOrdering` is `false`, the entire row targets `"inside"`.
 */
export function pointerTreeDropTarget<T>(
  rows: Iterable<T>,
  measure: (row: T) => { top: number; bottom: number },
  y: number,
  siblingOrdering: boolean
): { row: T; side: DataTableTreeDropPosition } | null {
  let nearest: { row: T; side: DataTableTreeDropPosition } | null = null;

  for (const row of rows) {
    const { top, bottom } = measure(row);

    if (bottom <= top) {
      continue;
    }

    if (y < top) {
      nearest ??= { row, side: siblingOrdering ? "before" : "inside" };

      break;
    }

    const height = bottom - top;
    const offset = y - top;
    const side: DataTableTreeDropPosition = siblingOrdering
      ? offset < height * 0.25
        ? "before"
        : offset > height * 0.75
          ? "after"
          : "inside"
      : "inside";

    nearest = { row, side };

    if (y <= bottom) {
      break;
    }
  }

  return nearest;
}

interface TreeStopContext<TData extends RowData> {
  rows: ReadonlyArray<Row<TData>>;
  source: Row<TData>;
  sides: readonly DataTableTreeDropPosition[];
  canDropTreeRow?: (drop: DataTableTreeRowDrop<TData>) => boolean;
}

function collectCandidateStops<TData extends RowData>(
  context: TreeStopContext<TData>,
  candidate: Row<TData>,
  skipRedundantAfter: boolean
): TreeDropTarget[] {
  const result: TreeDropTarget[] = [];

  for (const side of context.sides) {
    if (side === "after" && skipRedundantAfter) {
      continue;
    }

    if (isTreeDropAllowed(context.source, candidate, side, context.rows, context.canDropTreeRow)) {
      result.push({ rowId: candidate.id, side });
    }
  }

  return result;
}

/**
 * Ordered legal drop targets for keyboard tree reordering over `rows`, paired with the boundary
 * index separating stops visually above the lifted row (`0 ..< anchorIndex`) from stops visually
 * below it (`anchorIndex ..< stops.length`).
 */
export interface TreeKeyboardStops {
  stops: TreeDropTarget[];
  anchorIndex: number;
}

/**
 * Ordered legal drop targets for keyboard tree reordering over `rows`. Deduplicates adjacent
 * same-parent `"after"` / `"before"` boundaries so each sibling gap is one key press, and records
 * where the lifted row stands among those stops so `ArrowUp` / `ArrowDown` start adjacent to it.
 */
export function buildTreeKeyboardStops<TData extends RowData>(
  rows: ReadonlyArray<Row<TData>>,
  source: Row<TData>,
  options: {
    siblingOrdering: boolean;
    includeRoot: boolean;
    canDropTreeRow?: (drop: DataTableTreeRowDrop<TData>) => boolean;
  }
): TreeKeyboardStops {
  const stops: TreeDropTarget[] = [];

  if (options.includeRoot && isTreeDropAllowed(source, null, "inside", rows, options.canDropTreeRow)) {
    stops.push({ rowId: null, side: "inside" });
  }

  const sides: readonly DataTableTreeDropPosition[] = options.siblingOrdering
    ? ["before", "inside", "after"]
    : ["inside"];
  const context: TreeStopContext<TData> = {
    rows,
    source,
    sides,
    canDropTreeRow: options.canDropTreeRow
  };
  let anchorIndex = stops.length;

  for (let index = 0; index < rows.length; index += 1) {
    const candidate = rows[index]!;

    if (candidate.id === source.id) {
      anchorIndex = stops.length;
      continue;
    }

    if (isDescendantRow(candidate, source.id)) {
      continue;
    }

    const nextRow = rows[index + 1];
    const skipRedundantAfter
      = nextRow !== undefined
        && nextRow.id !== source.id
        && nextRow.parentId === candidate.parentId;

    stops.push(...collectCandidateStops(context, candidate, skipRedundantAfter));
  }

  return { stops, anchorIndex };
}
