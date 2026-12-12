/**
 * How every ledger drag behaves alike — the columns panel, the row handles, and the header
 * (docs/accessibility.md#keyboard): what turns a press into a drag, which of dnd-kit's plugins run
 * beside it, how its siblings slide, and the page held still while it runs.
 */
import type { SortableTransition } from "@dnd-kit/dom/sortable";
import type { DragDropProvider } from "@dnd-kit/react";
import type { ComponentProps } from "react";

import {
  AutoScroller,
  Feedback,
  KeyboardSensor,
  PointerActivationConstraints,
  PointerSensor,
  StyleInjector
} from "@dnd-kit/dom";

type DragDropProviderProps = ComponentProps<typeof DragDropProvider>;

/**
 * The provider's own plugin and sensor types, read off `DragDropProvider` so no caller names
 * dnd-kit's transitive `@dnd-kit/abstract` types.
 */
export type DragPlugins = NonNullable<DragDropProviderProps["plugins"]>;
export type DragSensors = NonNullable<DragDropProviderProps["sensors"]>;

/**
 * How far a mouse or pen moves before its press becomes a drag: a plain click on a grip or a
 * sortable header label stays a click, and a click says nothing.
 */
export const DRAG_DISTANCE_PX = 5;

/**
 * How long a touch is held before it lifts, and how far it may drift meanwhile before the page's
 * own touch scrolling takes it instead.
 */
export const TOUCH_HOLD_MS = 250;
export const TOUCH_HOLD_TOLERANCE_PX = 5;

function activationConstraints(event: PointerEvent) {
  return [
    event.pointerType === "touch"
      ? new PointerActivationConstraints.Delay({ value: TOUCH_HOLD_MS, tolerance: TOUCH_HOLD_TOLERANCE_PX })
      : new PointerActivationConstraints.Distance({ value: DRAG_DISTANCE_PX })
  ];
}

/**
 * A pointer alone: the row handles' keys are ledger's own index stepping (row-reorder.tsx).
 */
export const POINTER_DRAG_SENSORS: DragSensors = [PointerSensor.configure({ activationConstraints })];

/**
 * A pointer and the keyboard on the grip — `Space`/`Enter` lifts, the arrows move,
 * `Space`/`Enter` drops, `Escape` cancels.
 */
export const SORTABLE_DRAG_SENSORS: DragSensors = [...POINTER_DRAG_SENSORS, KeyboardSensor];

/**
 * A row drag scrolls near the viewport's edges and nothing more: ledger draws the row's ghost
 * and speaks the drag itself, and holds the page through `holdPageForDrag`.
 */
export const ROW_DRAG_PLUGINS: DragPlugins = [AutoScroller];

/**
 * A sortable list's plugins: edge scrolling, and `Feedback`, which carries the lifted item under
 * the pointer through the one positioning sheet dnd-kit's `StyleInjector` adds for a drag's
 * length — stamped with Mantine's style nonce. dnd-kit's `Accessibility` stays out (ledger speaks
 * the drag through `labels`), and so do `Cursor` and `PreventSelection` (`holdPageForDrag`).
 */
export function sortableDragPlugins(nonce: string | undefined): DragPlugins {
  return [AutoScroller, Feedback, StyleInjector.configure(nonce === undefined ? {} : { nonce })];
}

/**
 * The siblings' slide as a lifted item passes them; `@dnd-kit/dom` brings its duration to 0 where
 * `prefers-reduced-motion: reduce` matches.
 */
export const SORTABLE_TRANSITION: SortableTransition = Object.freeze({
  duration: 180,
  easing: "cubic-bezier(0.25, 1, 0.5, 1)",
  idle: false
});

function clearSelection(): void {
  document.getSelection()?.removeAllRanges();
}

/**
 * Holds the page while a drag runs: `body[data-ledger-dragging]` keeps the grabbing cursor and
 * leaves text unselectable (`styles.css`), and any selection the press began is cleared. No
 * `<style>` comes or goes. The returned release ends the hold.
 */
export function holdPageForDrag(): () => void {
  document.body.dataset.ledgerDragging = "";
  clearSelection();
  document.addEventListener("selectionchange", clearSelection, { capture: true });

  return () => {
    document.removeEventListener("selectionchange", clearSelection, { capture: true });
    delete document.body.dataset.ledgerDragging;
  };
}
