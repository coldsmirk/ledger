/**
 * A column's edge in hand, for the browser tests (`*.browser.test.tsx`). No part of the package.
 */
import { act } from "@testing-library/react";

import { frames } from "./frames.testing";

/**
 * Lets `event` happen at `target`, and all that follows from it be drawn: left to itself, React draws what a
 * listener on the window sets when it has the time.
 */
export async function happen(target: EventTarget, event: Event): Promise<void> {
  act(() => {
    target.dispatchEvent(event);
  });
  await frames(3);
}

/**
 * No pointer of the browser's own has it, so that the mouse is another one, which a test may use meanwhile.
 */
const POINTER_ID = 100;

/**
 * The handle a column's edge is dragged by, in its `head`.
 */
export function handleOf(head: HTMLElement): HTMLElement {
  return head.querySelector<HTMLElement>("[data-ledger-resizer]")!;
}

/**
 * What carries an edge in hand sideways, what lets go of it, and what a browser does that takes the pointer for a
 * gesture of its own.
 */
export interface HeldEdge {
  carry: (by: number) => Promise<void>;
  release: () => Promise<void>;
  cancel: () => Promise<void>;
}

/**
 * Presses the edge of the column under `head`.
 */
export async function pressEdge(head: HTMLElement): Promise<HeldEdge> {
  const handle = handleOf(head);
  const box = handle.getBoundingClientRect();
  let clientX = box.left + box.width / 2;

  const send = (target: EventTarget, type: string) => happen(target, new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX,
    clientY: box.top + 4,
    isPrimary: true,
    pointerId: POINTER_ID
  }));

  await send(handle, "pointerdown");

  return {
    carry: async by => {
      clientX += by;
      await send(globalThis, "pointermove");
    },
    release: () => send(globalThis, "pointerup"),
    cancel: () => send(globalThis, "pointercancel")
  };
}

/**
 * The line that shows where the edge in hand would land; none while there is no such line.
 */
export function guideLine(): DOMRect | null {
  const guide = document.querySelector<HTMLElement>(".ledger-resize-guide");

  return guide === null || guide.hidden ? null : guide.getBoundingClientRect();
}
