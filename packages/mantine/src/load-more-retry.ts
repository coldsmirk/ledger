/**
 * The row under the rows while the next page is asked for or could not be read: a retry held from
 * its press until the page is answered (docs/rows.md#asking-for-the-next-page-again).
 */

import type { FocusEvent, ReactNode, RefObject } from "react";

import { useLayoutEffect, useMemo, useState } from "react";

import { useEventCallback } from "./utils";

/**
 * What the row under the rows draws: the next page on its way, or a failure to read it with the
 * retry that asks for it again.
 */
export type LoadMoreRow
  = | { kind: "loading" }
    | {
      kind: "retry";
      /**
       * The host's `loadMoreError` (`true` draws `labels.loadMoreError`); not drawn while held.
       */
      failure: boolean | ReactNode;
      /**
       * A page is on its way: the retry was pressed, or the host says `loadingMore`.
       */
      held: boolean;
      /**
       * Asks for the page again; `undefined` where the table has no `onEndReached`.
       */
      retry: (() => void) | undefined;
      /**
       * Called as the row goes while its retry holds the focus, which the rows then take.
       */
      release: () => void;
    };

export interface LoadMoreRetryOptions {
  /**
   * The table's data, whose identity changes as a page is added.
   */
  data: unknown;
  loadingMore: boolean;
  loadMoreError: boolean | ReactNode;
  /**
   * Asks for the page again; `undefined` where the table has no `onEndReached`.
   */
  askAgain: (() => void) | undefined;
  /**
   * The rows' scroll viewport, which takes a focus the retry held as its row goes.
   */
  viewportRef: RefObject<HTMLElement | null>;
}

export interface LoadMoreRetry {
  row: LoadMoreRow | null;
  /**
   * The viewport holds a focus the retry handed it: focusable and named until the focus leaves it,
   * even where its content fits and it is no focus stop.
   */
  viewportHoldsHandedFocus: boolean;
  onViewportBlur: (event: FocusEvent<HTMLElement>) => void;
}

/**
 * What the host showed as the retry was pressed, and whether it has said `loadingMore` since.
 */
interface AskedAgain {
  data: unknown;
  loadMoreError: boolean | ReactNode;
  loadingSeen: boolean;
}

/**
 * The retry of a next page that could not be read. Pressed, it is held — the row and its button
 * stay, the focus with them, and a press asks nothing — until the page is answered: `loadingMore`
 * said and unsaid, or, from a host that never says it, new `data` or a new `loadMoreError`. A host
 * may keep `loadMoreError` while it asks again or clear it; the row stays either way.
 */
export function useLoadMoreRetry({
  data,
  loadingMore,
  loadMoreError,
  askAgain,
  viewportRef
}: LoadMoreRetryOptions): LoadMoreRetry {
  const [asked, setAsked] = useState<AskedAgain | null>(null);

  // Answered as the table renders, from what the host passes (React's "storing information from
  // previous renders"): an effect would draw the answered table once with the retry still held.
  if (asked) {
    if (loadingMore) {
      if (!asked.loadingSeen) {
        setAsked({ ...asked, loadingSeen: true });
      }
    } else if (asked.loadingSeen || loadMoreError !== asked.loadMoreError || data !== asked.data) {
      setAsked(null);
    }
  }

  const held = asked !== null || loadingMore;

  const retry = useEventCallback(() => {
    if (held) {
      return;
    }

    setAsked({
      data,
      loadMoreError,
      loadingSeen: false
    });
    askAgain?.();
  });

  // A retry holding the focus as its row goes would leave it to the page's body (WAI-ARIA APG,
  // "Persistence of focus"); the rows the page brought take it, so the keyboard goes on from them.
  const [viewportHoldsHandedFocus, setViewportHoldsHandedFocus] = useState(false);
  const release = useEventCallback(() => setViewportHoldsHandedFocus(true));

  useLayoutEffect(() => {
    if (viewportHoldsHandedFocus) {
      viewportRef.current?.focus({ preventScroll: true });
    }
  }, [viewportHoldsHandedFocus, viewportRef]);

  const onViewportBlur = useEventCallback((event: FocusEvent<HTMLElement>) => {
    // Focus moving into the viewport's own content leaves it too: it no longer holds the focus.
    if (event.target === event.currentTarget) {
      setViewportHoldsHandedFocus(false);
    }
  });

  const shown = asked !== null || Boolean(loadMoreError);
  const canRetry = askAgain !== undefined;

  const row = useMemo((): LoadMoreRow | null => {
    if (shown) {
      return {
        kind: "retry",
        failure: loadMoreError,
        held,
        retry: canRetry ? retry : undefined,
        release
      };
    }

    return loadingMore ? { kind: "loading" } : null;
  }, [shown, loadMoreError, held, canRetry, retry, release, loadingMore]);

  return {
    row,
    viewportHoldsHandedFocus,
    onViewportBlur
  };
}
