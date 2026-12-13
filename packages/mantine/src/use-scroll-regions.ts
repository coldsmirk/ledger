import type { RefObject } from "react";

import type { ScrollSnapshotData } from "./scroll-snapshot";

/**
 * The body's scroll as the rest of the table follows it (docs/sizing.md): the header and footer
 * mirror its horizontal offset, a horizontal wheel over them moves it, the pinned edges shade by
 * it, and the mount restores it from a snapshot.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useEventCallback } from "./utils";

export interface ScrollRegionsInput {
  viewport: HTMLDivElement | null;
  viewportRef: RefObject<HTMLDivElement | null>;
  /**
   * The column variables, whose change can move where the body may scroll to.
   */
  columnVariables: Record<string, string>;
  hasFooter: boolean;
  initialScroll: ScrollSnapshotData | null;
  /**
   * The body has no vertical viewport (`scrollbars="x"`).
   */
  horizontalOnly: boolean;
  /**
   * Rows are virtualized, and the virtualizer restores the vertical offset itself.
   */
  virtualized: boolean;
  rowsLength: number;
  /**
   * What else a scroll of the body asks after: whether the next page is within reach.
   */
  onBodyScroll: () => void;
}

export interface ScrollEdges {
  start: boolean;
  end: boolean;
}

export interface ScrollRegions {
  headerViewportRef: RefObject<HTMLDivElement | null>;
  footerViewportRef: RefObject<HTMLDivElement | null>;
  /**
   * Which pinned edges have content scrolled under them, and so cast a shadow.
   */
  scrollEdges: ScrollEdges;
  onScrollPositionChange: () => void;
}

/**
 * A dominantly horizontal wheel over the header or footer belongs to the body scroller;
 * vertical-leaning wheels bubble on so the page keeps scrolling naturally.
 */
function useWheelForwarding(
  headerViewportRef: RefObject<HTMLDivElement | null>,
  footerViewportRef: RefObject<HTMLDivElement | null>,
  viewportRef: RefObject<HTMLDivElement | null>,
  hasFooter: boolean
): void {
  useEffect(() => {
    const regions = [headerViewportRef.current, footerViewportRef.current].filter(
      (region): region is HTMLDivElement => region !== null
    );

    if (regions.length === 0) {
      return;
    }

    const forwardWheel = (event: WheelEvent) => {
      const element = viewportRef.current;

      if (!element || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) {
        return;
      }

      element.scrollLeft += event.deltaX;
      // Consumed — without this the delta would also scroll a horizontal ancestor.
      event.preventDefault();
    };

    // React root wheel listeners are passive; preventDefault needs native non-passive ones.
    for (const region of regions) {
      region.addEventListener("wheel", forwardWheel, { passive: false });
    }

    return () => {
      for (const region of regions) {
        region.removeEventListener("wheel", forwardWheel);
      }
    };
    // The refs never change; the footer coming or going is what changes the regions they hold.
  }, [headerViewportRef, footerViewportRef, viewportRef, hasFooter]);
}

export function useScrollRegions(input: ScrollRegionsInput): ScrollRegions {
  const {
    viewport,
    viewportRef,
    columnVariables,
    hasFooter,
    initialScroll
  } = input;
  const [scrollEdges, setScrollEdges] = useState<ScrollEdges>({ start: false, end: false });
  const headerViewportRef = useRef<HTMLDivElement | null>(null);
  const footerViewportRef = useRef<HTMLDivElement | null>(null);

  const updateScrollEdges = useEventCallback(() => {
    const element = viewportRef.current;

    if (!element) {
      return;
    }

    const max = element.scrollWidth - element.clientWidth;
    const offset = Math.abs(element.scrollLeft);
    const next = { start: offset > 1, end: max > 1 && offset < max - 1 };

    setScrollEdges(previous => previous.start === next.start && previous.end === next.end ? previous : next);
  });

  const mirrorBodyScrollLeft = useEventCallback(() => {
    const element = viewportRef.current;

    if (!element) {
      return;
    }

    for (const mirror of [headerViewportRef.current, footerViewportRef.current]) {
      if (mirror && mirror.scrollLeft !== element.scrollLeft) {
        // Assigned inside the scroll event, before paint — all regions move in the same frame.
        mirror.scrollLeft = element.scrollLeft;
      }
    }
  });

  const initialScrollApplied = useRef(false);

  // Mount-only restoration for horizontal scroll (both modes) and non-virtualized vertical scroll.
  // Under `virtualizedRows`, vertical scrollTop is handed to TanStack Virtual via `initialOffset`
  // so the virtual window and viewport start at the same offset in one layout pass.
  useLayoutEffect(() => {
    if (initialScrollApplied.current || initialScroll === null) {
      return;
    }

    const element = viewportRef.current;

    if (!element) {
      return;
    }

    initialScrollApplied.current = true;

    if (!input.horizontalOnly && !input.virtualized && initialScroll.scrollTop > 0 && input.rowsLength > 0) {
      element.scrollTop = initialScroll.scrollTop;
    }

    if (initialScroll.scrollLeft !== 0) {
      element.scrollLeft = initialScroll.scrollLeft;
      mirrorBodyScrollLeft();
      updateScrollEdges();
    }
    // eslint-disable-next-line @eslint-react/exhaustive-deps -- intentionally mount-only against the initial rows
  }, []);

  useEffect(() => {
    updateScrollEdges();
    mirrorBodyScrollLeft();
  }, [viewport, columnVariables, hasFooter, updateScrollEdges, mirrorBodyScrollLeft]);

  useWheelForwarding(headerViewportRef, footerViewportRef, viewportRef, hasFooter);

  const onScrollPositionChange = useEventCallback(() => {
    mirrorBodyScrollLeft();
    input.onBodyScroll();
    updateScrollEdges();
  });

  return {
    headerViewportRef,
    footerViewportRef,
    scrollEdges,
    onScrollPositionChange
  };
}
