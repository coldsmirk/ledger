/**
 * What a drag along one list says as it runs (docs/accessibility.md#keyboard): the item lifted,
 * moved, dropped, or put back, at its place of how many, in the reader's language through
 * `labels`.
 */
import type { DataTableLabels } from "./labels";

/**
 * One drag along one list, narrated: `item` by the words a person reads for it (a column's header,
 * a row's label), its places 0-based in and 1-based out. A move says only a place that changed.
 */
export interface ReorderNarration {
  lifted: () => void;
  movedTo: (index: number) => void;
  dropped: (index: number) => void;
  canceled: () => void;
}

export interface ReorderNarrationInput {
  labels: Required<DataTableLabels>;
  announce: (message: string) => void;
  item: string;
  fromIndex: number;
  count: number;
}

export function narrateReorder({
  labels,
  announce,
  item,
  fromIndex,
  count
}: ReorderNarrationInput): ReorderNarration {
  let said = fromIndex;

  return {
    lifted: () => announce(labels.reorderLifted(item, fromIndex + 1, count)),
    movedTo: index => {
      if (index === said) {
        return;
      }

      said = index;
      announce(labels.reorderMoved(item, index + 1, count));
    },
    dropped: index => announce(labels.reorderDropped(item, index + 1, count)),
    canceled: () => announce(labels.reorderCanceled(item, fromIndex + 1))
  };
}
