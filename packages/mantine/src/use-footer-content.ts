import type { RefObject } from "react";

import { useEffect } from "react";

/**
 * Calls `onDrawn` each time what the footer in `region` says has changed, by whatever changed it
 * (docs/sizing.md#measured-widths). A total is mostly worked out elsewhere and arrives after the rows, drawn by the
 * host's own component from state of its own: no row, no column definition and no render of the table tells of it,
 * where every other part of a table is drawn from what the table is given.
 */
export function useFooterContent(region: RefObject<HTMLElement | null>, onDrawn: () => void): void {
  useEffect(() => {
    const footer = region.current;

    if (footer === null) {
      return;
    }

    // What it says alone: a measurement switches the cells' inline styles, and is no change of theirs.
    const observer = new MutationObserver(onDrawn);

    observer.observe(footer, {
      characterData: true,
      childList: true,
      subtree: true
    });

    return () => observer.disconnect();
  }, [region, onDrawn]);
}
