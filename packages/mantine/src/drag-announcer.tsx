/**
 * Where a drag's words are said (docs/accessibility.md#keyboard): a polite live region ledger owns,
 * written imperatively, and the keyboard's drag model each grip that can be dragged describes
 * itself by.
 */
import type { RefObject } from "react";

import type { DataTableLabels } from "./labels";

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
export function DragInstructions({ id, labels }: { id: string; labels: Required<DataTableLabels> }) {
  return <VisuallyHidden id={id}>{labels.reorderInstructions}</VisuallyHidden>;
}
