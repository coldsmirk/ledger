/**
 * The whole of a text that is cut, in a tooltip over it: a cell's under `meta.truncate`, and a header label's
 * (docs/columns.md#truncation-tooltips).
 *
 * One for the table, which listens where the pointer goes: a listener and a tooltip in each cell would be
 * drawn with every row. Whether a text is cut is read from the element as its tooltip is due, for three
 * reasons: what is drawn is what is cut, a custom `cell`'s output included; a value that is no text still
 * reads as one; and measuring at render would lay the body out once for every cell.
 */
import { Text, Tooltip, useDelayedHover } from "@mantine/core";
import { useEffect, useRef, useState } from "react";

import { tableOf } from "./own-elements";
import { useEventCallback } from "./utils";

/**
 * Past this many lines a tooltip would cover the page, and is cut itself.
 */
const LONGEST = 16;

interface CutText {
  element: HTMLElement;
  text: string;
}

function isCut(element: HTMLElement): boolean {
  return element.scrollWidth > element.clientWidth;
}

/**
 * What is cut of a text: the whole of it, or a part that the column's own `cell` cuts, and leaves room beside.
 */
function cutText(element: HTMLElement): CutText | null {
  const cut = isCut(element)
    ? element
    : [...element.querySelectorAll<HTMLElement>("*")]
        .find(part => isCut(part) && getComputedStyle(part).textOverflow === "ellipsis");

  return cut?.textContent ? { element: cut, text: cut.textContent } : null;
}

export function TruncationTooltip({ main }: { main: HTMLElement | null }) {
  const pointedAt = useRef<HTMLElement | null>(null);
  // It goes on saying what it said while it fades.
  const [cut, setCut] = useState<CutText | null>(null);
  const [opened, setOpened] = useState(false);
  const { openDropdown, closeDropdown } = useDelayedHover({
    openDelay: 500,
    closeDelay: 0,
    open: () => {
      const found = pointedAt.current && cutText(pointedAt.current);

      if (found) {
        setCut(found);
        setOpened(true);
      }
    },
    close: () => setOpened(false)
  });

  const point = useEventCallback((element: HTMLElement | null) => {
    if (element === pointedAt.current) {
      return;
    }

    pointedAt.current = element;
    closeDropdown();

    if (element) {
      openDropdown();
    }
  });
  const dismiss = useEventCallback(closeDropdown);

  useEffect(() => {
    if (!main) {
      return;
    }

    const { ownerDocument } = main;

    const enter = ({
      target,
      pointerType,
      buttons
    }: PointerEvent) => {
      const element = (target as Element).closest<HTMLElement>("[data-truncate]");
      // A finger points at nothing it does not press, and a button held down drags.
      const isPointing = pointerType !== "touch" && buttons === 0;

      point(isPointing && element && tableOf(element) === main ? element : null);
    };

    const leave = () => point(null);

    main.addEventListener("pointerover", enter);
    main.addEventListener("pointerleave", leave);
    // Whoever presses or types has read it, and it does not come back until the pointer does.
    main.addEventListener("pointerdown", dismiss, { capture: true });
    ownerDocument.addEventListener("keydown", dismiss, { capture: true });

    return () => {
      main.removeEventListener("pointerover", enter);
      main.removeEventListener("pointerleave", leave);
      main.removeEventListener("pointerdown", dismiss, true);
      ownerDocument.removeEventListener("keydown", dismiss, true);
    };
  }, [main, point, dismiss]);

  // As wide as its text, wherever it stands: left to itself, one near the page's edge would be as narrow as the
  // room beside it.
  return cut && (
    <Tooltip
      multiline
      label={<Text inherit component="span" lineClamp={LONGEST}>{cut.text}</Text>}
      maw={480}
      opened={opened}
      style={{ overflowWrap: "anywhere" }}
      target={cut.element}
      w="max-content"
    />
  );
}
