/**
 * What a row drag says (docs/rows.md#row-ordering): a flat table's row at its place of how many,
 * counted in display order, and a tree's row beside or inside the row it would land by.
 */
import type { RowData } from "@tanstack/react-table";

import type { DataTableLabels } from "./labels";
import type { RowReorderTarget } from "./row-order";
import type { Row } from "./types";

import { landingIndex } from "./reorder-landing";
import { narrateReorder } from "./reorder-narration";

/**
 * One row drag, narrated: each step says what changed, and the drop says where the row settled.
 */
export interface RowDragNarration {
  lifted: () => void;
  targeted: (target: RowReorderTarget | null) => void;
  dropped: () => void;
  canceled: () => void;
}

export interface RowDragNarrationInput<TData extends RowData> {
  mode: "flat" | "tree";
  labels: Required<DataTableLabels>;
  announce: (message: string) => void;
  row: Row<TData>;
  /**
   * The rows the lifted one moves among, in display order.
   */
  rows: Array<Row<TData>>;
  nameRow: (row: Row<TData>) => string;
}

export function narrateRowDrag<TData extends RowData>(input: RowDragNarrationInput<TData>): RowDragNarration {
  return input.mode === "tree" ? narrateTreeRowDrag(input) : narrateFlatRowDrag(input);
}

function narrateFlatRowDrag<TData extends RowData>({
  labels,
  announce,
  row,
  rows,
  nameRow
}: RowDragNarrationInput<TData>): RowDragNarration {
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
    canceled: narration.canceled
  };
}

function narrateTreeRowDrag<TData extends RowData>({
  labels,
  announce,
  row,
  rows,
  nameRow
}: RowDragNarrationInput<TData>): RowDragNarration {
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
    canceled: () => announce(labels.rowReorderCanceled)
  };
}
