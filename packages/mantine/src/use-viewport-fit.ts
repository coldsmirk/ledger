import { useLayoutEffect, useState } from "react";

/**
 * How the body's content sits in its viewport — measured whenever the viewport or its content
 * resizes: rows arriving, columns widening, or the host resizing the table each change the
 * answer without a scroll event.
 */
export interface ViewportFit {
  /**
   * The viewport scrolls sideways: its content is wider than it is.
   */
  overflowsX: boolean;
  /**
   * The viewport scrolls up and down: its content is taller than it is — never, under an
   * indefinite parent, where the table grows with its rows and the page scrolls instead.
   */
  overflowsY: boolean;
  /**
   * There is empty body under the last row, past the room the sideways bar has there, which makes the last
   * row a row between, owed a separator like any other (docs/styling.md#borders).
   */
  underfilled: boolean;
  /**
   * The height of the room the sideways bar has beneath the last row, which the stylesheet gives it where
   * the viewport scrolls sideways (docs/sizing.md#room-for-the-sideways-bar).
   */
  barRoom: number;
}

const UNMEASURED: ViewportFit = {
  overflowsX: false,
  overflowsY: false,
  underfilled: false,
  barRoom: 0
};

function heightOf(element: Element | null | undefined): number {
  return element instanceof HTMLElement ? element.offsetHeight : 0;
}

/**
 * How many pixels of empty body give the last row its separator, and how many keep it. A row whose height is
 * its content's is a pixel taller with the separator, and that pixel must not be what takes it away again.
 */
const EMPTY_BODY = { gives: 2, keeps: 1 };

function fitOf(viewport: HTMLElement, standing: ViewportFit): ViewportFit {
  const content = viewport.firstElementChild;
  const height = heightOf(content);

  return {
    overflowsX: viewport.scrollWidth - viewport.clientWidth > 1,
    overflowsY: viewport.scrollHeight - viewport.clientHeight > 1,
    underfilled: viewport.clientHeight - height >= EMPTY_BODY[standing.underfilled ? "keeps" : "gives"],
    barRoom: height - heightOf(content?.firstElementChild)
  };
}

/**
 * Layout sizes only, never rects: a transform (a modal scaling in) would shrink a rect but not
 * the viewport's client box, and nothing re-measures when the transform ends. A 1px tolerance
 * absorbs fractional layout rounding, which would otherwise flicker either answer.
 */
export function useViewportFit(viewport: HTMLElement | null): ViewportFit {
  const [fit, setFit] = useState(UNMEASURED);

  useLayoutEffect(() => {
    if (!viewport) {
      return;
    }

    let standing = UNMEASURED;

    const measure = () => {
      const next = fitOf(viewport, standing);

      standing = next;
      setFit(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };

    measure();

    const observer = new ResizeObserver(measure);

    observer.observe(viewport);

    if (viewport.firstElementChild) {
      observer.observe(viewport.firstElementChild);
    }

    return () => observer.disconnect();
  }, [viewport]);

  return fit;
}
