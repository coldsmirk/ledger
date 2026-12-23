import type { Virtualizer } from "@tanstack/react-virtual";
import type { ReactNode, RefObject } from "react";

import type { DisplayRow, DisplayRowRenderOptions } from "./display-rows";
import type { ScrollSnapshotData } from "./scroll-snapshot";

/**
 * The center zone's rows under row virtualization: the window TanStack Virtual keeps, and the
 * spacer rows standing for the rows outside it.
 */
import { measureElement, useVirtualizer } from "@tanstack/react-virtual";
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

interface VirtualCenterRowsProps {
  centerDisplayRows: ReadonlyArray<DisplayRow<any>>;
  estimateHeight: number;
  overscan: number;
  /**
   * What the rows pinned at both ends take of the viewport the center rows scroll in.
   */
  pinnedHeight: number;
  initialScroll: ScrollSnapshotData | null;
  viewportRef: RefObject<HTMLDivElement | null>;
  hidden: boolean;
  onRowsDrawn: () => void;
  onVirtualizerChange: (virtualizer: Virtualizer<HTMLDivElement, Element> | null) => void;
  renderDisplayRow: (displayRow: DisplayRow<any>, options: DisplayRowRenderOptions) => ReactNode;
}

/**
 * TanStack Virtual over the center zone's rows: started from `initialScroll`, handed to the
 * parent through `onVirtualizerChange`, and measured again when the estimate changes.
 */
function useCenterVirtualizer({
  centerDisplayRows,
  estimateHeight,
  overscan,
  pinnedHeight,
  initialScroll,
  viewportRef,
  onVirtualizerChange
}: Omit<VirtualCenterRowsProps, "hidden" | "renderDisplayRow" | "onRowsDrawn">): Virtualizer<HTMLDivElement, Element> {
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
    overscan,
    // Counted from the first center row, which the rows pinned at the top stand before: one scrolled to
    // the start is clear of them as it is, and one scrolled to the end has both ends to clear.
    scrollPaddingEnd: pinnedHeight,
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
  // ancestor attribute such as `data-density`, or `size`), clear cached offscreen measurements so
  // unmounted rows adopt the new estimate and mounted rows re-measure.
  const previousEstimateRef = useRef(estimateHeight);

  useLayoutEffect(() => {
    if (previousEstimateRef.current === estimateHeight) {
      return;
    }

    previousEstimateRef.current = estimateHeight;
    virtualizer.measure();
  }, [estimateHeight, virtualizer]);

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
  onRowsDrawn,
  ...options
}: VirtualCenterRowsProps) {
  const { centerDisplayRows } = options;
  const virtualizer = useCenterVirtualizer(options);
  const items = hidden ? [] : virtualizer.getVirtualItems();
  const drawsRows = items.length > 0;

  // A window holds no row until its viewport has been measured, which is after the table has mounted.
  useLayoutEffect(() => {
    if (drawsRows) {
      onRowsDrawn();
    }
  }, [drawsRows, onRowsDrawn]);

  if (hidden) {
    return null;
  }

  const firstItem = items[0];
  const lastItem = items.at(-1);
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
