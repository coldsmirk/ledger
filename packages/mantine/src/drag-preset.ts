/**
 * The preset every ledger drag is built on — the columns panel, the row handles, and the header
 * (docs/accessibility.md#keyboard): what turns a press into a drag, which of dnd-kit's plugins run
 * beside it, and how its siblings slide.
 */
import type { DragDropManager, Draggable, KeyboardSensorOptions } from "@dnd-kit/dom";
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

import { keepEscapeForDrag } from "./drag-escape";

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
 * The Escape a sensor keeps from the page (`drag-escape.ts`) for the drag it starts, held exactly
 * while that drag stands.
 *
 * It is taken before dnd-kit's own start runs, so every way that start ends short — refused by a
 * `beforedragstart`, aborted, its pointer not captured — lets it go through the sensor's cleanup,
 * which each of those ends calls; and it is let go as the start returns where no drag of the
 * source it was asked for stands, the start having returned before beginning one.
 */
class DragEscape {
  private release: (() => void) | undefined;

  /**
   * Runs `start`, the base sensor's start of a drag of `source`, keeping Escape for the drag it
   * begins: the first Escape pressed while the drag stands gives it up through `giveUp`.
   */
  hold(manager: DragDropManager, source: Draggable, giveUp: (escape: KeyboardEvent) => void, start: () => void): void {
    this.release = keepEscapeForDrag(giveUp);

    try {
      start();
    } finally {
      const { status, source: dragged } = manager.dragOperation;

      if (status.idle || dragged?.id !== source.id) {
        this.letGo();
      }
    }
  }

  /**
   * Gives Escape back to the page, where it is held.
   */
  letGo(): void {
    this.release?.();
    this.release = undefined;
  }
}

/**
 * dnd-kit's pointer sensor, its drag given up on the Escape it keeps from the page rather than on
 * the one its own listeners would hear late.
 */
class PointerDragSensor extends PointerSensor {
  private readonly escape = new DragEscape();

  protected override handleStart(source: Draggable, event: PointerEvent): void {
    this.escape.hold(this.manager, source, escape => this.handleCancel(escape), () => super.handleStart(source, event));
  }

  protected override cleanup(): void {
    this.escape.letGo();
    super.cleanup();
  }
}

/**
 * dnd-kit's keyboard sensor, its drag given up on the Escape it keeps from the page as the pointer's
 * is.
 */
class KeyboardDragSensor extends KeyboardSensor {
  private readonly escape = new DragEscape();

  protected override handleStart(event: KeyboardEvent, source: Draggable, options: KeyboardSensorOptions | undefined): void {
    this.escape.hold(this.manager, source, escape => this.handleEnd(escape, true), () => super.handleStart(event, source, options));
  }

  protected override cleanup(): void {
    this.escape.letGo();
    super.cleanup();
  }
}

/**
 * A pointer alone: the row handles' keys are ledger's own index stepping (row-reorder.tsx).
 */
export const POINTER_DRAG_SENSORS: DragSensors = [{ plugin: PointerDragSensor, options: { activationConstraints } }];

/**
 * A pointer and the keyboard on the grip — `Space`/`Enter` lifts, the arrows move,
 * `Space`/`Enter` drops, `Escape` cancels.
 */
export const SORTABLE_DRAG_SENSORS: DragSensors = [...POINTER_DRAG_SENSORS, KeyboardDragSensor];

/**
 * A row drag scrolls near the viewport's edges and nothing more: ledger draws the row's ghost
 * speaks the drag, and holds the page (`drag-page-hold.ts`) itself.
 */
export const ROW_DRAG_PLUGINS: DragPlugins = [AutoScroller];

/**
 * A sortable list's plugins: edge scrolling, and `Feedback`, which carries the lifted item under
 * the pointer through the one positioning sheet dnd-kit's `StyleInjector` adds for a drag's
 * length — stamped with Mantine's style nonce. dnd-kit's `Accessibility` stays out (ledger speaks
 * the drag through `labels`), and so do `Cursor` and `PreventSelection` (`drag-page-hold.ts`).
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
