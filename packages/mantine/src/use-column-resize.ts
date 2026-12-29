import type { ColumnSizingState } from "@tanstack/react-table";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";

/**
 * A column's edge dragged to another width (docs/sizing.md#resizing-interplay). The drag carries a line
 * across the table to where the edge would land, and the column takes its width once, as the pointer lets
 * go: a width written at every move has the browser lay out and paint every cell drawn at every move,
 * however little React does for it. The line is moved by hand on a layer of its own, so a drag costs the
 * same over ten rows and over ten thousand, and all that renders for it is the header cell whose edge is
 * in hand.
 *
 * Nothing here reaches for the table at event time. Everything a drag decides with — the column, the edge
 * that moves, the width on screen and how far it may go — arrives as a `ResizerSpec` from the render that
 * put the handle on screen, because the shared TanStack core carries whatever render pass ran last, a
 * discarded one included (docs/architecture.md).
 */
import { useEffect, useRef } from "react";

import { keepEscapeForDrag } from "./drag-escape";
import { forwardWheel } from "./use-scroll-regions";

export interface ResizerSpec {
  columnId: string;
  /**
   * The edge that moves as the column is given another width, where its handle stands: its end, but its
   * start where the column is held at the table's end.
   */
  edge: "start" | "end";
  /**
   * The engine-resolved width this render drew — the edge the user is grabbing.
   */
  width: number;
  minSize: number;
  /**
   * Asked once, as the edge is pressed: what a held column may come to depends on every other beside it.
   */
  maxSize: () => number;
}

/**
 * The width a column would take, and where in the table the line that shows it stands, in pixels from the
 * left.
 */
interface Landing {
  width: number;
  left: number;
}

/**
 * Where the edge `spec` tells of would land with the pointer that pressed its `handle` at `pressedAt` gone to
 * another place. Worked out each time from where the column then stands: the table may be scrolled sideways
 * while its edge is dragged.
 */
function landingFrom(
  handle: HTMLElement,
  guide: HTMLElement,
  spec: ResizerSpec,
  pressedAt: number
): (clientX: number) => Landing {
  const cell = handle.closest("th")!;
  const table = guide.parentElement!;
  const isRtl = getComputedStyle(handle).direction === "rtl";
  const widensRight = isRtl === (spec.edge === "start");
  const toward = widensRight ? 1 : -1;
  const maxSize = spec.maxSize();
  // The edge that stays where it is, which the other is dragged to and from.
  const still = () => cell.getBoundingClientRect()[widensRight ? "left" : "right"];
  const reach = pressedAt - still();

  return clientX => {
    const from = still();
    const wanted = Math.round(spec.width + (clientX - from - reach) * toward);
    const width = Math.min(Math.max(wanted, spec.minSize), maxSize);

    return { width, left: Math.round(from + width * toward - table.getBoundingClientRect().left - table.clientLeft) };
  };
}

/**
 * Drags the edge that `press` takes in hand until the pointer lets go of it, and tells `onEnd` the width that
 * gives the column: none where it gives none. The body in `viewport` can be scrolled all the while. Answers what
 * gives the drag up.
 */
function dragEdge(
  press: ReactPointerEvent<HTMLElement>,
  guide: HTMLElement,
  viewport: HTMLElement,
  spec: ResizerSpec,
  onEnd: (width: number | undefined) => void
): () => void {
  const {
    clientX: pressedAt,
    currentTarget: handle,
    pointerId
  } = press;
  const landingAt = landingFrom(handle, guide, spec, pressedAt);
  const listening = new AbortController();
  const { signal } = listening;
  let { width } = spec;
  let pointedAt = pressedAt;

  const end = (given?: number) => {
    listening.abort();
    guide.hidden = true;
    onEnd(given);
  };

  const giveUp = () => end();

  const listen = (type: "pointermove" | "pointerup" | "pointercancel", hear: (clientX: number) => void) => {
    addEventListener(type, pointer => {
      if (pointer.pointerId === pointerId) {
        hear(pointer.clientX);
      }
    }, { signal });
  };

  // Captured, the pointer hovers nothing it crosses, and a frame beside the table does not swallow it. One
  // that a script makes up cannot be.
  if (press.isTrusted) {
    handle.setPointerCapture(pointerId);
  }

  const carry = (clientX: number) => {
    const landing = landingAt(clientX);

    pointedAt = clientX;
    ({ width } = landing);
    guide.style.transform = `translateX(${landing.left}px)`;
    guide.hidden = false;
  };

  listen("pointermove", clientX => {
    // An edge that is pressed and not moved draws no line, though browsers send a move where the pointer
    // stands as what is under it changes.
    if (guide.hidden && clientX === pressedAt) {
      return;
    }

    carry(clientX);
  });
  // The line covers the rows, and would keep the wheel from them.
  guide.addEventListener("wheel", event => forwardWheel(event, viewport, true), { passive: false, signal });
  // Scrolled under a pointer that stands still, the column goes and the edge stays: no move is sent for it.
  addEventListener("scroll", () => {
    if (guide.hidden) {
      return;
    }

    carry(pointedAt);
  }, { capture: true, signal });
  // An edge brought back to where it was pressed gives nothing: the width on screen may be less than the
  // one the column was given, where there is no room for that.
  listen("pointerup", () => end(width === spec.width ? undefined : width));
  // The browser took the pointer for a gesture of its own, and no release follows.
  listen("pointercancel", giveUp);
  signal.addEventListener("abort", keepEscapeForDrag(giveUp));

  return giveUp;
}

export interface ColumnResizeInput {
  /**
   * The line across the table: hidden, but for the drag that shows and moves it.
   */
  guideRef: RefObject<HTMLElement | null>;
  /**
   * The body's scroll viewport.
   */
  viewportRef: RefObject<HTMLElement | null>;
  /**
   * Told as an edge is taken in hand, and as it is let go of.
   */
  onResizingChange: (resizing: boolean) => void;
  setColumnSizing: (updater: (previous: ColumnSizingState) => ColumnSizingState) => void;
}

/**
 * What a press on a column's handle calls. A drag whose handle leaves the screen ends there and gives
 * nothing: the column it was for may be gone.
 */
export function useColumnResize({
  guideRef,
  viewportRef,
  onResizingChange,
  setColumnSizing
}: ColumnResizeInput): (press: ReactPointerEvent<HTMLElement>, spec: ResizerSpec) => void {
  const giveUp = useRef<(() => void) | null>(null);

  useEffect(() => () => giveUp.current?.(), []);

  return (press, spec) => {
    const guide = guideRef.current;
    const viewport = viewportRef.current;

    if (press.button !== 0 || giveUp.current !== null || guide === null || viewport === null) {
      return;
    }

    press.preventDefault();
    press.stopPropagation();
    giveUp.current = dragEdge(press, guide, viewport, spec, width => {
      giveUp.current = null;
      onResizingChange(false);

      if (width !== undefined) {
        setColumnSizing(previous => {
          return { ...previous, [spec.columnId]: width };
        });
      }
    });
    onResizingChange(true);
  };
}
