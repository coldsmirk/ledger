import type { RefObject } from "react";

import type { HeldWidths } from "./pinning";
import type { ScrollSnapshotData } from "./scroll-snapshot";

/**
 * The body's scroll as the rest of the table follows it (docs/sizing.md): the header and footer
 * mirror its horizontal offset, a horizontal wheel over them and a control brought into view in them
 * move it, the pinned edges shade by it, the mount restores it from a snapshot, and skeleton rows begin
 * it at the top.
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
  /**
   * How far from each end the held columns there come to their place (`HeldWidths`).
   */
  heldReach: HeldWidths["reach"];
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
   * Skeleton rows stand for rows on their way.
   */
  showsSkeleton: boolean;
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
 * Scrolls the body by a wheel over what lies outside it: a dominantly horizontal one, and a vertical-leaning one
 * too over what covers its rows, where the body scrolls that way. Any other bubbles on, so the page keeps
 * scrolling naturally.
 */
export function forwardWheel(event: WheelEvent, viewport: HTMLElement, coversRows = false): void {
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
    viewport.scrollLeft += event.deltaX;
  } else if (coversRows && viewport.scrollHeight > viewport.clientHeight) {
    viewport.scrollTop += event.deltaY;
  } else {
    return;
  }

  // Consumed — without this the delta would also scroll what the table stands in.
  event.preventDefault();
}

/**
 * What moves the header or the footer sideways moves the body, and the two with it:
 * - a dominantly horizontal wheel over them;
 * - a control in them that takes the focus out of view: the browser scrolls the one region it stands in,
 * and its column would be left behind. What a region was last given to mirror is no move of its own.
 */
function useRegionForwarding(
  headerViewportRef: RefObject<HTMLDivElement | null>,
  footerViewportRef: RefObject<HTMLDivElement | null>,
  viewportRef: RefObject<HTMLDivElement | null>,
  mirrored: RefObject<WeakMap<HTMLElement, number>>,
  hasFooter: boolean
): void {
  useEffect(() => {
    const regions = [headerViewportRef.current, footerViewportRef.current].filter(
      (region): region is HTMLDivElement => region !== null
    );

    if (regions.length === 0) {
      return;
    }

    const hearWheel = (event: WheelEvent) => {
      if (viewportRef.current) {
        forwardWheel(event, viewportRef.current);
      }
    };

    const forwardScroll = ({ currentTarget }: Event) => {
      const region = currentTarget as HTMLDivElement;
      const element = viewportRef.current;

      if (element && region.scrollLeft !== mirrored.current.get(region)) {
        element.scrollLeft = region.scrollLeft;
      }
    };

    // React root wheel listeners are passive; preventDefault needs native non-passive ones.
    for (const region of regions) {
      region.addEventListener("wheel", hearWheel, { passive: false });
      region.addEventListener("scroll", forwardScroll, { passive: true });
    }

    return () => {
      for (const region of regions) {
        region.removeEventListener("wheel", hearWheel);
        region.removeEventListener("scroll", forwardScroll);
      }
    };
    // The refs never change; the footer coming or going is what changes the regions they hold.
  }, [headerViewportRef, footerViewportRef, viewportRef, mirrored, hasFooter]);
}

/**
 * Where the body stands as its rows begin: where a snapshot left it as the table mounts, and at its top as
 * skeleton rows take the place of rows. `follow` is called once it was moved sideways.
 */
function useBodyStart(
  {
    viewport,
    viewportRef,
    initialScroll,
    horizontalOnly,
    virtualized,
    rowsLength,
    showsSkeleton
  }: ScrollRegionsInput,
  follow: () => void
): void {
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

    if (!horizontalOnly && !virtualized && initialScroll.scrollTop > 0 && rowsLength > 0) {
      element.scrollTop = initialScroll.scrollTop;
    }

    if (initialScroll.scrollLeft !== 0) {
      element.scrollLeft = initialScroll.scrollLeft;
      follow();
    }
    // eslint-disable-next-line @eslint-react/exhaustive-deps -- intentionally mount-only against the initial rows
  }, []);

  // The body's edge cuts the last skeleton row, and the browser would leave a body that was scrolled down as
  // far down as that goes: the first of them, and of the rows that come, cut at the top.
  useLayoutEffect(() => {
    if (showsSkeleton && viewport) {
      viewport.scrollTop = 0;
    }
  }, [showsSkeleton, viewport]);
}

export function useScrollRegions(input: ScrollRegionsInput): ScrollRegions {
  const {
    viewport,
    viewportRef,
    columnVariables,
    hasFooter
  } = input;
  const [scrollEdges, setScrollEdges] = useState<ScrollEdges>({ start: false, end: false });
  const headerViewportRef = useRef<HTMLDivElement | null>(null);
  const footerViewportRef = useRef<HTMLDivElement | null>(null);
  /**
   * The offset each region was last given.
   */
  const mirrored = useRef(new WeakMap<HTMLElement, number>());

  const updateScrollEdges = useEventCallback(() => {
    const element = viewportRef.current;

    if (!element) {
      return;
    }

    const max = element.scrollWidth - element.clientWidth;
    const offset = Math.abs(element.scrollLeft);
    const { start, end } = input.heldReach;
    const next = { start: offset > start + 1, end: max > 1 && offset < max - end - 1 };

    setScrollEdges(previous => previous.start === next.start && previous.end === next.end ? previous : next);
  });

  const mirrorBodyScrollLeft = useEventCallback(() => {
    const element = viewportRef.current;

    if (!element) {
      return;
    }

    for (const mirror of [headerViewportRef.current, footerViewportRef.current]) {
      if (!mirror || mirror.scrollLeft === element.scrollLeft) {
        continue;
      }

      // Assigned inside the scroll event, before paint — all regions move in the same frame.
      mirror.scrollLeft = element.scrollLeft;
      mirrored.current.set(mirror, mirror.scrollLeft);
    }
  });

  useBodyStart(input, () => {
    mirrorBodyScrollLeft();
    updateScrollEdges();
  });

  useEffect(() => {
    updateScrollEdges();
    mirrorBodyScrollLeft();
  }, [viewport, columnVariables, hasFooter, updateScrollEdges, mirrorBodyScrollLeft]);

  useRegionForwarding(headerViewportRef, footerViewportRef, viewportRef, mirrored, hasFooter);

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
