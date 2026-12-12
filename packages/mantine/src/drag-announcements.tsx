/**
 * What a reorder drag says as it runs — the item lifted, moved, dropped, or put back, at its place
 * of how many — in the reader's language through `labels`, into a polite live region ledger owns
 * (docs/accessibility.md#keyboard).
 */
import type { RefObject } from "react";

import type { ResolvedDataTableLabels } from "./labels";

import { VisuallyHidden } from "@mantine/core";
import { useRef } from "react";

import { useEventCallback } from "./utils";

/**
 * A polite live region written imperatively, so a drag's words never re-render a table or a panel.
 */
export interface DragAnnouncer {
  ref: RefObject<HTMLSpanElement | null>;
  announce: (message: string) => void;
}

export function useDragAnnouncer(): DragAnnouncer {
  const ref = useRef<HTMLSpanElement | null>(null);
  const announce = useEventCallback((message: string) => {
    if (ref.current) {
      ref.current.textContent = message;
    }
  });

  return { ref, announce };
}

/**
 * The live region an announcer writes, rendered for as long as a drag could run: a region that
 * appears with its first words is not read by every screen reader.
 */
export function DragLiveRegion({ announcer }: { announcer: DragAnnouncer }) {
  return <VisuallyHidden ref={announcer.ref} aria-live="polite" role="status" />;
}

/**
 * The keyboard's drag model, said once and described onto each grip that can be dragged
 * (`aria-describedby`).
 */
export function DragInstructions({ id, labels }: { id: string; labels: ResolvedDataTableLabels }) {
  return <VisuallyHidden id={id}>{labels.reorderInstructions}</VisuallyHidden>;
}

/**
 * One drag along one list, spoken: `item` by the words a person reads for it (a column's header, a
 * row's label), its places 0-based in and 1-based out. A move says only a place that changed.
 */
export interface ReorderNarration {
  lifted: () => void;
  movedTo: (index: number) => void;
  dropped: (index: number) => void;
  cancelled: () => void;
}

export interface ReorderNarrationInput {
  labels: ResolvedDataTableLabels;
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
    cancelled: () => announce(labels.reorderCanceled(item, fromIndex + 1))
  };
}
