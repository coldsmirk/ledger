import type { RefObject } from "react";

/**
 * Sticky offsets for pinned display items: each top item sticks at the body edge plus the measured
 * heights above it (bottom items mirror upward). One shared `top` value would stack every pinned
 * row/detail item onto the same edge. Heights are measured, not assumed — they follow content and
 * spacing.
 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";

interface PinnedRowOffsets {
  top: number[];
  bottom: number[];
}

/**
 * How far each stack reaches over the rows that scroll beneath it.
 */
export interface PinnedRowHeights {
  top: number;
  bottom: number;
}

interface PinnedRowPlaces {
  offsets: PinnedRowOffsets;
  heights: PinnedRowHeights;
}

const NONE: PinnedRowPlaces = { offsets: { top: [], bottom: [] }, heights: { top: 0, bottom: 0 } };

export interface PinnedRowMeasurer extends PinnedRowPlaces {
  registerTopRow: (index: number) => (element: Element | null) => void;
  registerBottomRow: (index: number) => (element: Element | null) => void;
}

/**
 * Where each of `count` stacked items sits, and the height of them all: the summed heights of the items
 * between it and the edge its stack sticks to. Top items stack from the first; bottom items stack upward,
 * so the LAST bottom-pinned item sits at 0 and the ones above it are offset by the heights below them.
 */
function stacked(
  elements: ReadonlyArray<Element | null>,
  count: number,
  edge: "top" | "bottom"
): { offsets: number[]; height: number } {
  const offsets: number[] = [];
  let sum = 0;

  for (let step = 0; step < count; step += 1) {
    const index = edge === "top" ? step : count - 1 - step;

    offsets[index] = sum;
    sum += elements[index]?.getBoundingClientRect().height ?? 0;
  }

  return { offsets, height: sum };
}

/**
 * One end's pinned items: the element each one has on screen, and the ref callback each one is
 * given, made once so React never sees a new one.
 */
interface PinnedStack {
  elements: Array<Element | null>;
  refs: Array<(element: Element | null) => void>;
}

/**
 * The ref callback of the stack's item at `index`: it keeps the item's element in the stack,
 * moves the observer from the element it held to the one it is given, and measures again.
 */
function stackItemRef(
  stack: PinnedStack,
  index: number,
  observer: { readonly current: ResizeObserver | null },
  measure: () => void
): (element: Element | null) => void {
  const existing = stack.refs[index];

  if (existing) {
    return existing;
  }

  let currentElement: Element | null = null;

  const ref = (element: Element | null) => {
    if (element === currentElement) {
      return;
    }

    if (currentElement) {
      observer.current?.unobserve(currentElement);
    }

    currentElement = element;
    // Written whatever the array's length is: a row growing the list attaches its element
    // during the same commit that carries the new count, and the hook's count effect has not run
    // yet. That effect is what trims anything the screen no longer holds.
    stack.elements[index] = element;

    if (element) {
      observer.current?.observe(element);
    }

    measure();
  };

  stack.refs[index] = ref;

  return ref;
}

export function usePinnedRowOffsets(topCount: number, bottomCount: number): PinnedRowMeasurer {
  const [places, setPlaces] = useState<PinnedRowPlaces>(NONE);
  const top = useRef<PinnedStack>({ elements: [], refs: [] });
  const bottom = useRef<PinnedStack>({ elements: [], refs: [] });
  const observerRef = useRef<ResizeObserver | null>(null);

  /**
   * How many items of each end actually reached the screen. Mirrored in a layout effect, never
   * read from the props while measuring: refs are shared between the current tree and a
   * work-in-progress one, so a transition React renders and then throws away — a sibling suspends
   * — would otherwise take a row that is still on screen out of the measurement, and its ref
   * callback would never run again to put it back.
   */
  const committedCounts = useRef({ bottom: bottomCount, top: topCount });

  const measure = useCallback(() => {
    // Only what is on screen is measured, and all of it: an element registered for a row that has
    // not committed yet is not part of the layout, and a row that has is, whether or not anything
    // has re-attached its element since.
    const counts = committedCounts.current;
    const topStack = stacked(top.current.elements, counts.top, "top");
    const bottomStack = stacked(bottom.current.elements, counts.bottom, "bottom");
    const next: PinnedRowPlaces = {
      offsets: { top: topStack.offsets, bottom: bottomStack.offsets },
      heights: { top: topStack.height, bottom: bottomStack.height }
    };

    setPlaces(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
  }, []);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(measure);
    observerRef.current = observer;

    for (const element of [...top.current.elements, ...bottom.current.elements]) {
      if (element) {
        observer.observe(element);
      }
    }

    measure();

    return () => {
      observerRef.current = null;
      observer.disconnect();
    };
  }, [measure]);

  /**
   * A real change in how many items are pinned: the counts the measurement works from move here,
   * in the commit phase, and the rows that left take their elements with them. Then everything
   * still there is measured again, because what stays has moved.
   */
  useLayoutEffect(() => {
    const counts = committedCounts.current;

    if (counts.top === topCount && counts.bottom === bottomCount) {
      return;
    }

    committedCounts.current = { bottom: bottomCount, top: topCount };
    top.current.elements.length = topCount;
    bottom.current.elements.length = bottomCount;
    measure();
  });

  const registerTopRow = useCallback(
    (index: number) => stackItemRef(top.current, index, observerRef, measure),
    [measure]
  );

  const registerBottomRow = useCallback(
    (index: number) => stackItemRef(bottom.current, index, observerRef, measure),
    [measure]
  );

  return {
    ...places,
    registerTopRow,
    registerBottomRow
  };
}

/**
 * Tells the stylesheet how far the rows pinned at each end reach over those that scroll, which stop clear
 * of them as they are scrolled into view. Written on the viewport, which stands above the body whose rows
 * are measured, for every table, so that one inside a detail panel never goes by the heights of its host's.
 */
export function usePinnedHeightVariables(viewportRef: RefObject<HTMLElement | null>, { top, bottom }: PinnedRowHeights): void {
  useLayoutEffect(() => {
    viewportRef.current?.style.setProperty("--ledger-pinned-top-height", `${top}px`);
    viewportRef.current?.style.setProperty("--ledger-pinned-bottom-height", `${bottom}px`);
  }, [viewportRef, top, bottom]);
}
