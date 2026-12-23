/**
 * Pinned geometry (docs/pinning.md#room-for-what-scrolls): which pinned columns are held at their edge,
 * what they come to there, and where their cells and a pinned row stick. Column offsets are referenced as
 * CSS variables (written table-level next to the width variables), so a resize drag updates one style
 * object and never re-renders rows; TanStack v9's logical `start`/`end` positions pair with logical insets,
 * so RTL mirrors for free.
 */
import type { CSSProperties } from "react";

import { isInternalColumn } from "./build-columns";
import { columnAfterVar, columnStartVar } from "./utils";

/**
 * The visible columns by the zone they are drawn in, each in display order.
 */
export interface ColumnZones {
  readonly start: readonly string[];
  readonly center: readonly string[];
  readonly end: readonly string[];
}

/**
 * The pinned columns held at each edge, in display order: every one, but for those a narrow table
 * releases.
 */
export type HeldColumns = Pick<ColumnZones, "start" | "end">;

type WidthsById = Readonly<Record<string, number>>;

/**
 * Widths somebody gave columns, met in part: how wide each stands instead.
 */
export type MetWidths = WidthsById;

/**
 * The pinned columns held, and the widths given to some of them that are met in part for it.
 */
export interface Holding {
  readonly held: HeldColumns;
  readonly met: MetWidths;
}

/**
 * What meeting in part the widths somebody gave would come to.
 */
export interface GivenWidths {
  /**
   * The width a column would have had nobody given it one, the least it is met by; none where nobody did.
   */
  readonly leastOf: (columnId: string) => number | undefined;
  /**
   * The widths of all the columns with some met as `met` says.
   */
  readonly meeting: (met: MetWidths) => WidthsById;
}

/**
 * The columns, and the room they stand in.
 */
export interface PinnedRoom extends ColumnZones {
  /**
   * The width of the table's viewport; none before it is measured.
   */
  readonly viewportWidth: number;
  /**
   * The least width what scrolls keeps beside what is held (`DataTable`'s `scrollingMinWidth`).
   */
  readonly scrollingMinWidth: number;
  readonly widths: WidthsById;
}

/**
 * `scrollingMinWidth` where the host says none: a date or an amount with its padding.
 */
export const DEFAULT_SCROLLING_MIN_WIDTH = 120;

function widthOf(columnId: string, { widths }: Pick<PinnedRoom, "widths">): number {
  return widths[columnId] ?? 0;
}

function totalWidth(columnIds: readonly string[], room: Pick<PinnedRoom, "widths">): number {
  return columnIds.reduce((sum, id) => sum + widthOf(id, room), 0);
}

function displayed({
  start,
  center,
  end
}: ColumnZones): string[] {
  return [...start, ...center, ...end];
}

/**
 * Whether the columns in `scrolling` have the room to be read as they pass, every other held beside them:
 * the widest of them whole, or as much of it as the host asks.
 */
function keepRoom(scrolling: readonly string[], room: PinnedRoom): boolean {
  const { viewportWidth, scrollingMinWidth } = room;
  const covered = totalWidth(displayed(room), room) - totalWidth(scrolling, room);
  const widest = Math.max(0, ...scrolling.map(id => widthOf(id, room)));

  return viewportWidth - covered >= Math.min(scrollingMinWidth, widest);
}

/**
 * The widest that `fits` between a width that does and one that does not, or is not asked.
 */
function widestBetween(fitting: number, tooWide: number, fits: (width: number) => boolean): number {
  let widest = fitting;
  let past = tooWide;

  while (past - widest > 1) {
    const width = Math.floor((widest + past) / 2);

    if (fits(width)) {
      widest = width;
    } else {
      past = width;
    }
  }

  return widest;
}

/**
 * Which pinned columns are held: as many as leave what would scroll beside them its room, taken by what a
 * reader needs of them — those pinned at the start from its edge inward, which say whose row it is, then
 * those at the end from its own, and last, together, ledger's own controls at the start, which name
 * nothing. One released keeps its place in the row and scrolls with the rest.
 *
 * A width somebody gave a column is a wish as its pinning is, and gives way before any column does: each is
 * held at no more than the width it has by itself, and what room is left then goes to the wishes, in the
 * same order.
 */
export function heldColumns(room: PinnedRoom, { leastOf, meeting }: GivenWidths): Holding {
  const { start, end } = room;

  if (room.viewportWidth === 0) {
    return { held: { start, end }, met: {} };
  }

  const claims = [
    ...start.filter(id => !isInternalColumn(id)).map(id => [id]),
    ...end.toReversed().map(id => [id]),
    start.filter(id => isInternalColumn(id))
  ];
  const wishes: string[] = [];
  let scrolling = displayed(room);
  let met: MetWidths = {};

  for (const claim of claims) {
    const rest = scrolling.filter(id => !claim.includes(id));
    const wished = claim.filter(id => (leastOf(id) ?? Infinity) < widthOf(id, room));
    const atLeast = { ...met, ...Object.fromEntries(wished.map(id => [id, leastOf(id)!])) };

    if (keepRoom(rest, { ...room, widths: meeting(atLeast) })) {
      scrolling = rest;
      met = atLeast;
      wishes.push(...wished);
    }
  }

  for (const columnId of wishes) {
    const { [columnId]: least, ...others } = met;
    const given = widthOf(columnId, room);
    const fits = (width: number) => keepRoom(scrolling, { ...room, widths: meeting({ ...others, [columnId]: width }) });

    met = fits(given) ? others : { ...others, [columnId]: widestBetween(least!, given, fits) };
  }

  return {
    held: { start: start.filter(id => !scrolling.includes(id)), end: end.filter(id => !scrolling.includes(id)) },
    met
  };
}

export function isHeld(columnId: string, { start, end }: HeldColumns): boolean {
  return start.includes(columnId) || end.includes(columnId);
}

/**
 * The pinned columns the table has no room to hold, in display order: those a host or a reader pinned,
 * ledger's own being nobody's.
 */
export function releasedColumns({ start, end }: ColumnZones, held: HeldColumns): string[] {
  return [...start, ...end].filter(id => !isInternalColumn(id) && !isHeld(id, held));
}

/**
 * What the pinned columns come to in the room they stand in.
 */
export interface HeldWidths {
  /**
   * What the held columns cover at each edge of the viewport.
   */
  readonly start: number;
  readonly end: number;
  /**
   * The columns pinned at the start and released, which scroll by ahead of the center.
   */
  readonly releasedStart: number;
  /**
   * How far from each end of its content the table is scrolled before the held block there stands at its
   * edge, any column released beside it gone by.
   */
  readonly reach: { readonly start: number; readonly end: number };
}

export function heldWidths(room: PinnedRoom, held: HeldColumns): HeldWidths {
  const { start, end } = room;
  const total = (columnIds: readonly string[]) => totalWidth(columnIds, room);
  const released = (columnIds: readonly string[]) => columnIds.filter(id => !isHeld(id, held));
  const startEdge = held.start.length === 0 ? 0 : start.indexOf(held.start.at(-1)!);
  const endEdge = held.end.length === 0 ? end.length : end.indexOf(held.end[0]!);

  return {
    start: total(held.start),
    end: total(held.end),
    releasedStart: total(released(start)),
    reach: { start: total(released(start.slice(0, startEdge))), end: total(released(end.slice(endEdge))) }
  };
}

/**
 * The widest the held column `columnId` may be made before what scrolls would have less than its room beside
 * `held`. As it widens the columns beside it give way, other held ones among them, so a width is judged by
 * the widths they would all stand at then, `widthsAt` it.
 */
export function widestHeld(
  columnId: string,
  room: PinnedRoom,
  held: HeldColumns,
  widthsAt: (width: number) => WidthsById
): number {
  if (room.viewportWidth === 0) {
    return Infinity;
  }

  const scrolling = displayed(room).filter(id => !isHeld(id, held));

  return widestBetween(
    widthOf(columnId, room),
    room.viewportWidth + 1,
    width => keepRoom(scrolling, { ...room, widths: widthsAt(width) })
  );
}

type Edge = keyof HeldColumns;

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
 * The runs of `leaves` held alike, which a header over them all is drawn in: what is held stands at its
 * edge while what is released beside it scrolls away, so no one cell can stay over both.
 */
export function heldRuns(leaves: readonly string[], held: HeldColumns): string[][] {
  const runs: string[][] = [];

  for (const id of leaves) {
    const run = runs.at(-1);

    if (run && isHeld(run[0]!, held) === isHeld(id, held)) {
      run.push(id);
    } else {
      runs.push([id]);
    }
  }

  return runs;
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
