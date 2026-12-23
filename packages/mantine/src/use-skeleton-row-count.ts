/**
 * How many skeleton rows stand for the rows on their way (docs/rows.md#loading-empty-and-error-states):
 * as many as the body has room for, so that the table looks on its first frame as it will with its rows.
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
   * The rows of a page, where the table is paginated: no page brings more.
   */
  readonly pageSize: number | undefined;
}

/**
 * The whole rows that fit in `viewport`, each as tall as the skeleton's first; `undefined` where nothing is
 * laid out, or where the body is as tall as the rows in it, which leaves no room to fill and cuts none.
 */
function rowsThatFit(viewport: HTMLElement): number | undefined {
  const content = viewport.firstElementChild;
  const row = viewport.querySelector<HTMLElement>("tr[data-skeleton]");

  if (!(content instanceof HTMLElement) || row === null || row.offsetHeight === 0) {
    return undefined;
  }

  const isAsTallAsItsRows = Math.abs(viewport.clientHeight - content.offsetHeight) <= 1;

  return isAsTallAsItsRows ? undefined : Math.max(1, Math.floor(viewport.clientHeight / row.offsetHeight));
}

export function useSkeletonRowCount({
  viewport,
  isShown,
  pageSize
}: SkeletonRowsAsked): number {
  const [fitting, setFitting] = useState<number>();

  useLayoutEffect(() => {
    if (!isShown || !viewport) {
      return;
    }

    const measure = () => {
      setFitting(before => rowsThatFit(viewport) ?? before);
    };

    measure();

    const observer = new ResizeObserver(measure);

    observer.observe(viewport);

    return () => observer.disconnect();
  }, [isShown, viewport]);

  const most = pageSize ?? Infinity;

  return fitting === undefined ? Math.min(Math.max(most, FEWEST), MOST_UNMEASURED) : Math.min(fitting, most);
}
