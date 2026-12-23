/**
 * A control that takes the focus beneath what is pinned is brought out from under it (docs/pinning.md#columns).
 * A browser scrolls for a focused control only where it stands outside its region, and one that a pinned
 * column or row covers stands within it. Where it comes to rest is the stylesheet's to say, by the
 * `scroll-margin` of what scrolls.
 */
import { useEffect } from "react";

import { tableOf } from "./own-elements";

export function useFocusReveal(main: HTMLElement | null): void {
  useEffect(() => {
    if (!main) {
      return;
    }

    const { ownerDocument } = main;
    let pressing = false;
    let frame = 0;

    // A control under the pointer stays there: one moved between the press and its release loses the click.
    const press = () => {
      pressing = true;
    };

    const release = () => {
      pressing = false;
    };

    const reveal = (event: FocusEvent) => {
      const target = event.target as HTMLElement;

      if (pressing || tableOf(target) !== main || target.closest("td, th") === null) {
        return;
      }

      cancelAnimationFrame(frame);
      // The browser's own scroll comes first, and may be what leaves the control beneath something.
      frame = requestAnimationFrame(() => {
        if (ownerDocument.activeElement === target) {
          target.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      });
    };

    main.addEventListener("pointerdown", press, { capture: true });
    ownerDocument.addEventListener("pointerup", release, { capture: true });
    ownerDocument.addEventListener("pointercancel", release, { capture: true });
    main.addEventListener("focusin", reveal);

    return () => {
      cancelAnimationFrame(frame);
      main.removeEventListener("pointerdown", press, { capture: true });
      ownerDocument.removeEventListener("pointerup", release, { capture: true });
      ownerDocument.removeEventListener("pointercancel", release, { capture: true });
      main.removeEventListener("focusin", reveal);
    };
  }, [main]);
}
