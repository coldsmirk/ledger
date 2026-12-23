import type { RefObject } from "react";

/**
 * The pointer drag's row ghost: a snapshot of the lifted row that follows the pointer, written
 * imperatively so a pointer move never re-renders the table.
 */
import { useRef } from "react";

import { ownElements } from "./own-elements";
import { useEventCallback } from "./utils";

interface Point {
  x: number;
  y: number;
}

export interface RowDragGhost {
  /**
   * The overlay's element, which the ghost is built into as it mounts.
   */
  attach: (element: HTMLDivElement | null) => void;
  /**
   * Moves the ghost to the pointer — or, before the overlay mounts, where it will be built.
   */
  follow: (position: Point) => void;
}

/**
 * The ghost of the row `liftedRowId` names, read from the rows the body scroller draws.
 */
export function useRowDragGhost(viewportRef: RefObject<HTMLElement | null>, liftedRowId: () => string | undefined): RowDragGhost {
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const pointer = useRef<Point>({ x: 0, y: 0 });
  // The offset from the pointer to the corner of the row it lifted.
  const origin = useRef<Point>({ x: 0, y: 0 });

  const attach = useEventCallback((element: HTMLDivElement | null) => {
    ghostRef.current = element;

    if (!element) {
      return;
    }

    const rowId = liftedRowId();
    const source = rowId === undefined || viewportRef.current === null
      ? undefined
      : ownElements<HTMLTableRowElement>(viewportRef.current, `tr[data-row-id="${CSS.escape(rowId)}"]`)[0];

    if (source) {
      origin.current = cloneRowInto(element, source, pointer.current) ?? origin.current;
    }

    // Positioned before its first paint — a ghost that mounts at the portal origin and then
    // jumps to the pointer is exactly the drift the imperative transform exists to avoid.
    element.style.transform = ghostTransform(pointer.current, origin.current);
  });

  const follow = useEventCallback((position: Point) => {
    pointer.current = position;

    if (ghostRef.current) {
      ghostRef.current.style.transform = ghostTransform(position, origin.current);
    }
  });

  return { attach, follow };
}

/**
 * Builds the ghost once per lift: a DOM snapshot of the whole source row — the source table's
 * shell around the cloned `<tr>`, under per-column pixel widths read from the live cells (the
 * width variables live on the ledger root and cannot reach the portal) — so a pointer move stays a
 * pure transform write and no live cell ever renders twice. Answers the ghost's offset from the
 * pointer, or `null` where the row stands in no table.
 */
function cloneRowInto(element: HTMLDivElement, source: HTMLTableRowElement, pointer: Point): Point | null {
  const sourceTable = source.closest("table");

  if (!sourceTable) {
    return null;
  }

  const ghostTable = sourceTable.cloneNode(false) as HTMLTableElement;
  ghostTable.style.width = `${sourceTable.getBoundingClientRect().width}px`;

  const colgroup = document.createElement("colgroup");

  for (const cell of source.cells) {
    const col = document.createElement("col");
    col.style.width = `${cell.getBoundingClientRect().width}px`;
    colgroup.append(col);
  }

  const body = document.createElement("tbody");
  const rowClone = source.cloneNode(true) as HTMLTableRowElement;
  delete rowClone.dataset.dragging;
  body.append(rowClone);
  ghostTable.append(colgroup, body);
  element.replaceChildren(ghostTable);

  // Anchored to where the row was lifted from, so the ghost reads as the row itself coming off
  // the table under the pointer's grab point.
  const rowRect = source.getBoundingClientRect();

  // The surface the row sits on, the table's line color, and any explicit row height cannot
  // reach the portal either: carried over the same way, so the ghost lifts off a card in the
  // card's color, keeps the table's lines, and keeps its density's row height even when the
  // custom property is scoped to a subtree rather than `:root`.
  const sourceStyle = getComputedStyle(source);

  for (const variable of ["--ledger-body-bg", "--ledger-border-color"]) {
    const value = sourceStyle.getPropertyValue(variable).trim();

    if (value !== "") {
      element.style.setProperty(variable, value);
    }
  }

  const explicitRowHeight = sourceStyle.getPropertyValue("--ledger-row-height").trim();

  if (explicitRowHeight !== "") {
    element.style.setProperty("--ledger-row-height", rowRect.height > 0 ? `${rowRect.height}px` : explicitRowHeight);
  }

  return { x: rowRect.left - pointer.x, y: rowRect.top - pointer.y };
}

function ghostTransform({ x, y }: Point, origin: Point): string {
  return `translate(${Math.round(x + origin.x)}px, ${Math.round(y + origin.y)}px)`;
}
