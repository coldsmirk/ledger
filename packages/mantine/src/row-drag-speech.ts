/**
 * What a row drag says (docs/rows.md#row-ordering): a flat table's row at its place of how many,
 * counted in display order, and a tree's row beside or inside the row it would land by.
 */
import type { RowData } from "@tanstack/react-table";

import type { ResolvedDataTableLabels } from "./labels";
import type { DataTableTreeDropPosition, Row } from "./types";

import { narrateReorder } from "./drag-announcements";

/**
 * Where a row would drop: beside or inside the row of `rowId`, or at the top level (`null`).
 */
export interface RowReorderTarget {
  rowId: string | null;
  side: DataTableTreeDropPosition;
}

/**
 * The place an item taken from `fromIndex` lands at once dropped `side` of the item at
 * `targetIndex`, both counted in the list it was taken from (`arrayMove` semantics).
 */
export function landingIndex(fromIndex: number, targetIndex: number, side: "before" | "after"): number {
  const raw = targetIndex + (side === "after" ? 1 : 0);

  return raw > fromIndex ? raw - 1 : raw;
}

/**
 * One row drag, spoken: each step says what changed, and the drop says where the row settled.
 */
export interface RowDragSpeech {
  lifted: () => void;
  targeted: (target: RowReorderTarget | null) => void;
  dropped: () => void;
  cancelled: () => void;
}

export interface RowDragSpeechInput<TData extends RowData> {
  mode: "flat" | "tree";
  labels: ResolvedDataTableLabels;
  announce: (message: string) => void;
  row: Row<TData>;
  /**
   * The rows the lifted one moves among, in display order.
   */
  rows: Array<Row<TData>>;
  nameRow: (row: Row<TData>) => string;
}

export function rowDragSpeech<TData extends RowData>(input: RowDragSpeechInput<TData>): RowDragSpeech {
  return input.mode === "tree" ? treeRowDragSpeech(input) : flatRowDragSpeech(input);
}

function flatRowDragSpeech<TData extends RowData>({
  labels,
  announce,
  row,
  rows,
  nameRow
}: RowDragSpeechInput<TData>): RowDragSpeech {
  const fromIndex = rows.findIndex(candidate => candidate.id === row.id);
  const narration = narrateReorder({
    labels,
    announce,
    item: nameRow(row),
    fromIndex,
    count: rows.length
  });
  let landing = fromIndex;

  return {
    lifted: narration.lifted,
    targeted: target => {
      landing = fromIndex;

      if (target !== null && target.side !== "inside") {
        const targetIndex = rows.findIndex(candidate => candidate.id === target.rowId);

        if (targetIndex !== -1) {
          landing = landingIndex(fromIndex, targetIndex, target.side);
        }
      }

      narration.movedTo(landing);
    },
    dropped: () => narration.dropped(landing),
    cancelled: narration.cancelled
  };
}

function treeRowDragSpeech<TData extends RowData>({
  labels,
  announce,
  row,
  rows,
  nameRow
}: RowDragSpeechInput<TData>): RowDragSpeech {
  const name = nameRow(row);

  return {
    lifted: () => announce(labels.rowReorderLifted(name)),
    targeted: target => {
      if (target === null) {
        return;
      }

      if (target.rowId === null) {
        announce(labels.rowReorderToRoot);

        return;
      }

      const targetRow = rows.find(candidate => candidate.id === target.rowId);

      if (targetRow) {
        announce(labels.rowReorderTarget(nameRow(targetRow), target.side));
      }
    },
    dropped: () => announce(labels.rowReorderDropped(name)),
    cancelled: () => announce(labels.rowReorderCanceled)
  };
}
