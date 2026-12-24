import type { Rect, Virtualizer } from "@tanstack/react-virtual";
import type { ReactNode, RefObject } from "react";

import type { DisplayRow, DisplayRowRenderOptions } from "./display-rows";
import type { ScrollSnapshotData } from "./scroll-snapshot";

/**
 * The center zone's rows under row virtualization: the window TanStack Virtual keeps, and the
 * spacer rows standing for the rows outside it.
 */
import { elementScroll, measureElement, observeElementRect, useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { resolveInitialVirtualRestore } from "./scroll-snapshot";

/**
 * A row's height as layout has it, fractions included. TanStack Virtual rounds every measurement
 * to the pixel, and a row is seldom a whole number of pixels tall (Mantine's line height is 1.55):
 * each measured row then counted up to half a pixel wrong, the virtualizer's idea of where a row
 * starts drifted from the DOM by that much per row, and `scrollToRow` landed its row a few pixels
 * under the header. The resize entry's border box is exact. Without an entry (a row mounting) the
 * default answers from its cache or the element, and the entry that follows corrects it.
 */
const measureRow: typeof measureElement = (element, entry, instance) => entry?.borderBoxSize[0]?.blockSize
  ?? measureElement(element, entry, instance);

/**
 * Scrolls as far as TanStack Virtual asks, to the nearest pixel in a browser that scrolls by whole ones. Safari
 * drops the fraction, so that a row above the viewport's top, a third of a pixel shorter than it was reckoned,
 * was made up for by a whole pixel, and what is read moved by the rest: once for each such row, and all one way.
 */
const scrollToNearest: typeof elementScroll = (offset, options, instance) => {
  elementScroll(offset, options, instance);

  const { scrollElement } = instance;

  if (scrollElement === null || options.behavior === "smooth") {
    return;
  }

  const asked = offset + (options.adjustments ?? 0);
  const dropped = asked - scrollElement.scrollTop;

  if (dropped > 0.5 && dropped < 1) {
    scrollElement.scrollTop = Math.round(asked);
  }
};

interface VirtualCenterRowsProps {
  centerDisplayRows: ReadonlyArray<DisplayRow<any>>;
  estimateHeight: number;
  /**
   * The rows are a list view's, of another height than a table's.
   */
  listView: boolean;
  overscan: number;
  /**
   * What lies over the center rows at the viewport's two edges: the rows pinned there, and the sideways bar.
   */
  coveredHeight: number;
  initialScroll: ScrollSnapshotData | null;
  viewportRef: RefObject<HTMLDivElement | null>;
  hidden: boolean;
  /**
   * To be called, in a layout effect, as the window draws other rows.
   */
  onWindowDrawn: () => void;
  onVirtualizerChange: (virtualizer: Virtualizer<HTMLDivElement, Element> | null) => void;
  renderDisplayRow: (displayRow: DisplayRow<any>, options: DisplayRowRenderOptions) => ReactNode;
}

/**
 * The strip of a viewport's `rect` that the center rows are seen in: what is left of it between what covers
 * its two edges, and a pixel at the least, so that a table covered whole still draws the row it stands at.
 */
function strip({ width, height }: Rect, coveredHeight: number): Rect {
  return { width, height: height === 0 ? 0 : Math.max(1, height - coveredHeight) };
}

type ObserveRect = typeof observeElementRect<HTMLDivElement>;

/**
 * Has the virtualizer reckon with that strip for its viewport. It counts its rows from the first of the
 * center, which the rows pinned at the top stand before, so everything it works out comes right by the
 * one rule: which rows are in view, and where one stops that is brought to the start, the middle or the
 * end. Told again as what covers them changes its height.
 */
function useStripObserver(coveredHeight: number): ObserveRect {
  const viewport = useRef<{ rect: Rect; report: (rect: Rect) => void } | null>(null);
  const covered = useRef(coveredHeight);

  useLayoutEffect(() => {
    covered.current = coveredHeight;
    viewport.current?.report(strip(viewport.current.rect, coveredHeight));
  }, [coveredHeight]);

  return useCallback<ObserveRect>((instance, report) => observeElementRect(instance, rect => {
    viewport.current = { rect, report };
    report(strip(rect, covered.current));
  }), []);
}

/**
 * TanStack Virtual over the center zone's rows: started from `initialScroll`, handed to the
 * parent through `onVirtualizerChange`, and measured again when the estimate changes or the rows
 * turn into a list's, or back.
 */
function useCenterVirtualizer({
  centerDisplayRows,
  estimateHeight,
  listView,
  overscan,
  coveredHeight,
  initialScroll,
  viewportRef,
  onVirtualizerChange
}: Omit<VirtualCenterRowsProps, "hidden" | "renderDisplayRow" | "onWindowDrawn">): Virtualizer<HTMLDivElement, Element> {
  /**
   * `getItemKey` sits in virtual-core's `getMeasurementOptions` memo **by reference**, and that
   * memo feeds `getMeasurements`. A fresh closure per render therefore invalidates the whole
   * measurement pass, which then walks every item from index 0 — an O(rows) sweep on each of
   * the re-renders the virtualizer itself triggers while scrolling. It stays stable for as long
   * as the display rows do, which is exactly when the measurements are still valid.
   */
  const getItemKey = useCallback(
    (index: number) => centerDisplayRows[index]?.key ?? index,
    [centerDisplayRows]
  );
  const estimateSize = useCallback(() => estimateHeight, [estimateHeight]);
  const observeStrip = useStripObserver(coveredHeight);
  const [initialRestore] = useState(() => resolveInitialVirtualRestore(
    initialScroll,
    centerDisplayRows.map(row => row.key),
    estimateHeight
  ));

  const virtualizer = useVirtualizer({
    count: centerDisplayRows.length,
    enabled: true,
    estimateSize,
    getItemKey,
    getScrollElement: () => viewportRef.current,
    ...initialRestore !== null && {
      initialMeasurementsCache: initialRestore.measurements,
      initialOffset: initialRestore.offset,
      ...initialRestore.rect !== undefined && { initialRect: initialRestore.rect }
    },
    measureElement: measureRow,
    observeElementRect: observeStrip,
    scrollToFn: scrollToNearest,
    overscan,
    // The upstream React 19 compatibility setting: with it on, a row measured as its ref
    // attaches (a scrollToIndex landing in unmeasured territory) has the virtualizer calling
    // flushSync inside React's commit — React noops it to a batched update and warns, so the
    // sync flush never actually happened on that path anyway.
    useFlushSync: false
  });

  // Layout effect so the parent's imperative handle sees the live virtualizer before any parent
  // `useLayoutEffect` runs on mount, and still sees it while a parent `useLayoutEffect` cleanup
  // captures a scroll snapshot on unmount.
  useLayoutEffect(() => {
    onVirtualizerChange(virtualizer);

    return () => onVirtualizerChange(null);
  }, [virtualizer, onVirtualizerChange]);

  // When `estimateHeight` changes after mount (e.g. `rowHeight`, a CSS variable switched by an
  // ancestor attribute such as `data-density`, or `size`), or the rows are drawn as a list's, clear
  // cached offscreen measurements so unmounted rows adopt the new estimate and mounted rows re-measure.
  const measuredAsRef = useRef({ estimateHeight, listView });

  useLayoutEffect(() => {
    const measuredAs = measuredAsRef.current;

    if (measuredAs.estimateHeight === estimateHeight && measuredAs.listView === listView) {
      return;
    }

    measuredAsRef.current = { estimateHeight, listView };
    virtualizer.measure();
  }, [estimateHeight, listView, virtualizer]);

  return virtualizer;
}

/**
 * Owns TanStack Virtual for the center zone. Mounted only once `estimateSettled` is true, so a
 * CSS-variable `rowHeight` probe settles on commit 1 before `resolveInitialVirtualRestore` and
 * `useVirtualizer` run for the first time — preserving `initialScroll` offsets, measurements, and
 * unmeasured-row estimates without a spurious `measure()` pass, while still isolating scroll-tick
 * re-renders from the rest of `TableBody`.
 */
export function VirtualCenterRows({
  hidden,
  renderDisplayRow,
  onWindowDrawn,
  ...options
}: VirtualCenterRowsProps) {
  const { centerDisplayRows } = options;
  const virtualizer = useCenterVirtualizer(options);
  const items = hidden ? [] : virtualizer.getVirtualItems();
  const firstItem = items[0];
  const lastItem = items.at(-1);
  const firstIndex = firstItem?.index;
  const lastIndex = lastItem?.index;

  // A window holds no row until its viewport has been measured, which is after the table has mounted.
  useLayoutEffect(() => {
    if (firstIndex !== undefined) {
      onWindowDrawn();
    }
  }, [firstIndex, lastIndex, onWindowDrawn]);

  if (hidden) {
    return null;
  }

  const topSpace = firstItem ? firstItem.start : 0;
  // A viewport with no height yet windows nothing, so the rows' estimated height has to stand
  // in for them: under a max height (`mah`) or an indefinite parent the table grows into the
  // space they claim and the window then fills it. Without the reservation the body would
  // measure empty, the viewport would never get a height, and the table would stay empty.
  const bottomSpace = lastItem ? virtualizer.getTotalSize() - lastItem.end : virtualizer.getTotalSize();

  return (
    <>
      {topSpace > 0 && <tr aria-hidden data-ledger-spacer style={{ height: topSpace }} />}

      {items.map(item => {
        const displayRow = centerDisplayRows[item.index];

        return displayRow
          ? renderDisplayRow(displayRow, {
              displayIndex: item.index,
              virtualIndex: item.index,
              measureRef: virtualizer.measureElement
            })
          : null;
      })}

      {bottomSpace > 0 && <tr aria-hidden data-ledger-spacer style={{ height: bottomSpace }} />}
    </>
  );
}
