/**
 * Pinned geometry: which pinned columns are held at their edge, and where their cells and a pinned row
 * stick. Column offsets are referenced as CSS variables (written table-level next to the width
 * variables), so a resize drag updates one style object and never re-renders rows; TanStack v9's
 * logical `start`/`end` positions pair with logical insets, so RTL mirrors for free.
 */
import type { RowData } from "@tanstack/react-table";
import type { CSSProperties } from "react";

import type { Header } from "./types";

import { isInternalColumn } from "./build-columns";
import { columnAfterVar, columnStartVar } from "./utils";

/**
 * The pinned columns held at each edge, in display order: every one, but for those a narrow table lets
 * go (docs/pinning.md#room-for-what-scrolls).
 */
export interface HeldColumns {
  readonly start: readonly string[];
  readonly end: readonly string[];
}

/**
 * The least width what scrolls keeps beside what is held: a date or an amount with its padding.
 */
export const LEAST_SCROLLING_WIDTH = 120;

/**
 * The columns pinned at each edge, and the room they stand in.
 */
export interface PinnedRoom {
  readonly start: readonly string[];
  readonly end: readonly string[];
  /**
   * The width of the table's viewport; none before it is measured.
   */
  readonly viewportWidth: number;
  /**
   * The width of the columns that are not pinned.
   */
  readonly scrollingWidth: number;
  readonly widthOf: (columnId: string) => number;
}

/**
 * Which pinned columns are held: as many as leave what scrolls its room, taken by what a reader needs
 * of them — those pinned at the start from its edge inward, which say whose row it is, then those at the
 * end from its own, and last, together, ledger's own controls at the start, which name nothing. One let
 * go keeps its place in the row and scrolls with the rest.
 */
export function heldColumns({
  start,
  end,
  viewportWidth,
  scrollingWidth,
  widthOf
}: PinnedRoom): HeldColumns {
  if (viewportWidth === 0) {
    return { start, end };
  }

  const claims = [
    ...start.filter(id => !isInternalColumn(id)).map(id => [id]),
    ...end.map(id => [id]).toReversed(),
    start.filter(id => isInternalColumn(id))
  ];
  const held = new Set<string>();
  let room = viewportWidth - Math.min(LEAST_SCROLLING_WIDTH, scrollingWidth);

  for (const claim of claims) {
    const width = claim.reduce((sum, id) => sum + widthOf(id), 0);

    if (width <= room) {
      room -= width;

      for (const id of claim) {
        held.add(id);
      }
    }
  }

  return { start: start.filter(id => held.has(id)), end: end.filter(id => held.has(id)) };
}

type Edge = "start" | "end";

/**
 * Where a cell over held columns sticks.
 */
export interface HeldPlace {
  /**
   * The edge it is held at, and, on the boundary of its block, the edge the scroll shade is drawn for.
   */
  readonly attributes: { readonly "data-pinned": Edge; readonly "data-pinned-edge": Edge | undefined };
  readonly style: CSSProperties;
}

function placeAt(edge: Edge, isBoundary: boolean, style: CSSProperties): HeldPlace {
  return { attributes: { "data-pinned": edge, "data-pinned-edge": isBoundary ? edge : undefined }, style };
}

/**
 * Where the cell over the columns `leaves`, one or a header group's several, sticks; nowhere unless each
 * of them is held at one edge.
 */
export function heldPlace(leaves: readonly string[], held: HeldColumns): HeldPlace | undefined {
  const first = leaves[0];
  const last = leaves.at(-1);

  if (first === undefined || last === undefined) {
    return undefined;
  }

  if (leaves.every(id => held.start.includes(id))) {
    return placeAt("start", last === held.start.at(-1), { insetInlineStart: `var(${columnStartVar(first)})` });
  }

  if (leaves.every(id => held.end.includes(id))) {
    return placeAt("end", first === held.end[0], { insetInlineEnd: `var(${columnAfterVar(last)})` });
  }

  return undefined;
}

/**
 * Where a header or footer cell sticks: by the columns it stands over, since v9 splits a group at every
 * pinning boundary while the group's own column answers `getIsPinned()` for all its leaves at once.
 */
export function heldHeaderPlace<TData extends RowData>(header: Header<TData, unknown>, held: HeldColumns): HeldPlace | undefined {
  const leaves = header.getLeafHeaders().filter(({ subHeaders }) => subHeaders.length === 0);

  return heldPlace(leaves.map(({ column }) => column.id), held);
}

/**
 * A pinned row's sticky inset: the measured height of the pinned rows before it. The body
 * scroller holds no header, so top offsets start at the scroller's own edge.
 */
export function pinnedRowStyle(position: "top" | "bottom" | undefined, offset: number | undefined): CSSProperties | undefined {
  if (position === "top") {
    return { top: `${offset ?? 0}px` };
  }

  if (position === "bottom") {
    return { bottom: `${offset ?? 0}px` };
  }

  return undefined;
}
