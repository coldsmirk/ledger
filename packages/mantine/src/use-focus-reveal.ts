/**
 * A control the keyboard brings the focus to beneath what is pinned is brought out from under it
 * (docs/pinning.md#column-pinning). A browser scrolls for a focused control only where it stands outside its
 * region, and one that a pinned column or row covers stands within it.
 */
import type { RefObject } from "react";

import type { ScrollRegions } from "./use-scroll-regions";

import { useEffect } from "react";

import { tableOf } from "./own-elements";
import { leadingNumber } from "./utils";

/**
 * A control whose focus is to be seen, as the browser judges it.
 */
const SHOWS_ITS_FOCUS = ":focus-visible";

/**
 * How many frames the browser's own scroll to a control is waited for. Chromium and Firefox have scrolled as
 * they say what is focused; Safari scrolls after it, to a text box in the second frame and no further than its
 * caret.
 */
const FRAMES_TO_COME = 4;

/**
 * How far a region scrolls along one axis for a box to stand within it, by how far the box's start and its
 * end stand past the region's: the shortest way, as a browser goes for `nearest`, and none where the box
 * stands within already or reaches past both.
 */
function shortestWay(pastStart: number, pastEnd: number): number {
  return Math.min(Math.max(0, Math.min(pastStart, pastEnd)), Math.max(pastStart, pastEnd));
}

function isInSight(control: Element, region: Element): boolean {
  const box = control.getBoundingClientRect();
  const sight = region.getBoundingClientRect();

  return box.right > sight.left && box.left < sight.right && box.bottom > sight.top && box.top < sight.bottom;
}

/**
 * Scrolls `region` by as much of `control` as is covered in it, which the stylesheet says by the
 * `scroll-margin` of what scrolls.
 */
function uncover(control: Element, region: Element): void {
  const box = control.getBoundingClientRect();
  const sight = region.getBoundingClientRect();
  const covered = getComputedStyle(control);

  region.scrollLeft += shortestWay(
    box.left - leadingNumber(covered.scrollMarginLeft) - sight.left,
    box.right + leadingNumber(covered.scrollMarginRight) - sight.right
  );
  region.scrollTop += shortestWay(
    box.top - leadingNumber(covered.scrollMarginTop) - sight.top,
    box.bottom + leadingNumber(covered.scrollMarginBottom) - sight.bottom
  );
}

export function useFocusReveal(
  main: HTMLElement | null,
  viewportRef: RefObject<HTMLElement | null>,
  { headerViewportRef, footerViewportRef }: Pick<ScrollRegions, "headerViewportRef" | "footerViewportRef">
): void {
  useEffect(() => {
    if (!main) {
      return;
    }

    const { ownerDocument } = main;
    let frame = 0;
    // Set while the focus that comes is a press's: a browser moves it as it says that a press begins, which of a
    // finger's it does once that is lifted.
    let pressing: ReturnType<typeof setTimeout> | undefined;
    // As its window is left, the focused control hears `focusout` though the document goes on holding it, and
    // `focusin` again as the window is returned to: the focus has come from nowhere.
    let heldByWindow: EventTarget | null = null;

    const release = () => {
      clearTimeout(pressing);
      pressing = undefined;
    };

    // What a pointer presses stays under it: moved before the release, it would lose the click. The focus has come
    // by whatever runs next, and a release outside the table is not heard in it.
    const press = () => {
      cancelAnimationFrame(frame);
      release();
      pressing = setTimeout(release, 0);
    };

    const leave = ({ target }: FocusEvent) => {
      heldByWindow = target === ownerDocument.activeElement ? target : null;
    };

    const arrive = (event: FocusEvent) => {
      const control = event.target as Element;
      const region = [viewportRef, headerViewportRef, footerViewportRef]
        .find(({ current }) => current?.contains(control))
        ?.current;
      const returned = control === heldByWindow;

      heldByWindow = null;

      if (returned || pressing !== undefined || !region || tableOf(control) !== main) {
        return;
      }

      // A control out of sight is the browser's to scroll to, which may leave it beneath something. One given
      // the focus with `preventScroll` stays there.
      const look = (frames: number) => {
        frame = requestAnimationFrame(() => {
          if (!control.matches(SHOWS_ITS_FOCUS)) {
            return;
          }

          if (isInSight(control, region)) {
            uncover(control, region);
          } else if (frames > 1) {
            look(frames - 1);
          }
        });
      };

      cancelAnimationFrame(frame);
      look(FRAMES_TO_COME);
    };

    // Captured, so that they are heard before what is pressed hears them, and may take the focus by itself.
    main.addEventListener("pointerdown", press, { capture: true });
    main.addEventListener("mousedown", press, { capture: true });
    main.addEventListener("mouseup", release, { capture: true });
    main.addEventListener("focusout", leave);
    main.addEventListener("focusin", arrive);

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(pressing);
      main.removeEventListener("pointerdown", press, true);
      main.removeEventListener("mousedown", press, true);
      main.removeEventListener("mouseup", release, true);
      main.removeEventListener("focusout", leave);
      main.removeEventListener("focusin", arrive);
    };
  }, [main, viewportRef, headerViewportRef, footerViewportRef]);
}
