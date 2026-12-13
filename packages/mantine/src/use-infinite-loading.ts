import type { ReactNode, RefObject } from "react";

import type { LoadMoreRetry } from "./load-more-retry";

/**
 * Infinite loading (docs/rows.md#loading-empty-and-error-states): `onEndReached` asked once per
 * data when the body's end comes within reach, and asked again by the retry a failed load offers.
 */
import { useEffect, useRef } from "react";

import { useLoadMoreRetry } from "./load-more-retry";
import { useEventCallback } from "./utils";

export interface InfiniteLoadingInput {
  /**
   * The table's data, whose identity marks a page as new.
   */
  data: unknown;
  viewport: HTMLDivElement | null;
  viewportRef: RefObject<HTMLDivElement | null>;
  /**
   * `onEndReached`, where the table has a vertical viewport to reach the end of.
   */
  onEndReached: (() => void) | undefined;
  endReachedOffset: number | undefined;
  loading: boolean | undefined;
  loadingMore: boolean | undefined;
  loadMoreError: boolean | ReactNode | undefined;
}

export interface InfiniteLoading {
  /**
   * Asks for the next page if the body's end is within reach and this data has not asked yet.
   */
  maybeFireEndReached: () => void;
  loadMoreRetry: LoadMoreRetry;
}

export function useInfiniteLoading({
  data,
  viewport,
  viewportRef,
  onEndReached,
  endReachedOffset,
  loading,
  loadingMore,
  loadMoreError
}: InfiniteLoadingInput): InfiniteLoading {
  // Keyed on the data's identity, not its length: a server-side filter or sort can hand back a
  // different page of the same size, and a length guard would then never re-arm. Consumers
  // already keep `data` referentially stable per snapshot (docs/api.md), so a new array is
  // exactly "new data".
  const lastEndReachedData = useRef<unknown>(null);
  const hasEndReachedHandler = Boolean(onEndReached);

  const maybeFireEndReached = useEventCallback(() => {
    const element = viewportRef.current;

    // clientHeight 0 = not laid out yet; distance math would fire a phantom page load.
    if (!element || element.clientHeight === 0 || !onEndReached || loading || loadingMore) {
      return;
    }

    if (lastEndReachedData.current === data) {
      return;
    }

    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;

    if (distance <= (endReachedOffset ?? 240)) {
      lastEndReachedData.current = data;
      onEndReached();
    }
  });

  useEffect(() => {
    // Next frame: the virtualizer's first measurement commit must settle before the
    // "content shorter than the viewport" check can mean anything.
    const frame = requestAnimationFrame(() => maybeFireEndReached());

    return () => cancelAnimationFrame(frame);
    // Each of these can turn a viewport that could not ask for more into one that can: new data,
    // a viewport that just appeared, a load that finished, or a handler mounted after the fact.
    // Probing only on data length left short content stranded with no way to reach the bottom.
  }, [data, viewport, loading, loadingMore, hasEndReachedHandler, maybeFireEndReached]);

  // A retry asks past the once-per-data guard and spends it for this data, as an arrival at the end
  // does: a retry that fails then asks nothing more by itself, and new data re-arms the guard.
  const askForMoreAgain = useEventCallback(() => {
    lastEndReachedData.current = data;
    onEndReached?.();
  });
  const loadMoreRetry = useLoadMoreRetry({
    data,
    loadingMore: loadingMore === true,
    loadMoreError: loadMoreError ?? false,
    askAgain: onEndReached ? askForMoreAgain : undefined,
    viewportRef
  });

  return { maybeFireEndReached, loadMoreRetry };
}
