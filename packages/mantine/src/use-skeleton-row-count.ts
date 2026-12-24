/**
 * How many skeleton rows stand for the rows on their way (docs/rows.md#loading-empty-and-error-states):
 * as many as fill the body, so that the table looks on its first frame as it will with its rows.
 */
import { useLayoutEffect, useState } from "react";

/**
 * The fewest and the most drawn before the body is measured, or where its height is its rows' own.
 */
const FEWEST = 3;
const MOST_UNMEASURED = 12;

export interface SkeletonRowsAsked {
  readonly viewport: HTMLElement | null;
  /**
   * Whether the skeleton is what the body shows.
   */
  readonly isShown: boolean;
  /**
   * The rows awaited, where the host knows how many they are: no more come.
   */
  readonly awaited: number | undefined;
  /**
   * The rows of a page, where the table is paginated: no page brings more.
   */
  readonly pageSize: number | undefined;
}

/**
 * The rows that fill `viewport`, the last of them cut by its edge as a table's own rows are; `undefined`
 * where nothing is laid out, or where the body is as tall as the rows in it, which leaves no room to fill.
 */
function rowsToFill(viewport: HTMLElement): number | undefined {
  const content = viewport.firstElementChild;
  const rows = viewport.querySelectorAll<HTMLElement>("tr[data-skeleton]");
  // All of them together: a row's own height is told to the nearest pixel, and a full body of them, each
  // some part of one off, comes to a row too many.
  const height = rows[0]?.parentElement?.offsetHeight ?? 0;

  if (!(content instanceof HTMLElement) || height === 0) {
    return undefined;
  }

  const isAsTallAsItsRows = Math.abs(viewport.clientHeight - content.offsetHeight) <= 1;

  return isAsTallAsItsRows ? undefined : Math.max(1, Math.ceil((viewport.clientHeight * rows.length) / height));
}

export function useSkeletonRowCount({
  viewport,
  isShown,
  awaited,
  pageSize
}: SkeletonRowsAsked): number {
  const [filling, setFilling] = useState<number>();

  useLayoutEffect(() => {
    if (!isShown || !viewport) {
      return;
    }

    const measure = () => {
      setFilling(before => rowsToFill(viewport) ?? before);
    };

    measure();

    const observer = new ResizeObserver(measure);

    observer.observe(viewport);

    return () => observer.disconnect();
  }, [isShown, viewport]);

  const most = Math.min(awaited ?? Infinity, pageSize ?? Infinity);

  if (filling !== undefined) {
    return Math.min(filling, most);
  }

  // Rows the host has counted are drawn as they are; else the page size counts them, between the
  // fewest and the most drawn unmeasured.
  return awaited === undefined ? Math.min(Math.max(most, FEWEST), MOST_UNMEASURED) : most;
}
