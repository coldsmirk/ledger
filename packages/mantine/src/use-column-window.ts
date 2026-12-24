import type { RowData } from "@tanstack/react-table";
import type { ReactNode } from "react";

import type { HeldWidths } from "./pinning";
import type { Header } from "./types";

/**
 * Column virtualization (docs/virtualization.md#column-virtualization). Only the center zone
 * windows — pinned columns are sticky and always mounted — and the window is the width
 * engine's own numbers, not a second virtualizer: every column width is already an exact
 * integer pixel (column-widths.ts), so the rendered range is a binary search over their
 * prefix sums, derived in the same render pass that draws the colgroup. A measuring
 * virtualizer would hold a parallel copy of the horizontal geometry that resize, responsive
 * breakpoints, and grow redistribution would each have to invalidate by hand.
 */
import { createElement, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useEventCallback } from "./utils";

const DEFAULT_COLUMN_OVERSCAN = 4;

export { DEFAULT_COLUMN_OVERSCAN };

export interface ColumnWindowInput {
  enabled: boolean;
  /**
   * Extra columns rendered beyond the visible range on each side.
   */
  overscan: number;
  viewport: HTMLDivElement | null;
  /**
   * Visible center leaf column ids in display order — the zone that windows.
   */
  centerColumnIds: readonly string[];
  /**
   * The width engine's resolved integer pixels per visible leaf column id.
   */
  widths: Record<string, number>;
  /**
   * The held columns narrow the visible center strip by what they cover; those released at the start
   * scroll by ahead of it.
   */
  held: CoveredStrip;
}

type CoveredStrip = Pick<HeldWidths, "start" | "end" | "releasedStart">;

/**
 * A slice `[start, end)` of the center zone's columns.
 */
interface CenterRange {
  start: number;
  end: number;
}

/**
 * The rendered center slice and the space its two sides leave out.
 */
export interface ColumnWindow extends CenterRange {
  /**
   * Widths of the not-rendered runs — the two spacer `<col>`s.
   */
  leadingSpace: number;
  trailingSpace: number;
}

/**
 * The render-facing descriptor: the window plus the display geometry every renderer tiles by.
 */
export interface ColumnWindowView extends ColumnWindow {
  pinnedStartCount: number;
  pinnedEndCount: number;
  centerCount: number;
  /**
   * Total visible leaf columns — `aria-colcount`.
   */
  totalLeafCount: number;
  /**
   * Display index (pinned-aware) per visible leaf column id; `aria-colindex` is this + 1.
   */
  displayIndexById: ReadonlyMap<string, number>;
}

/**
 * First index whose value is greater than `target` (`values` ascending).
 */
function upperBound(values: readonly number[], target: number): number {
  let low = 0;
  let high = values.length;

  while (low < high) {
    const mid = (low + high) >> 1;

    if (values[mid]! <= target) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  return low;
}

/**
 * First index whose value is at least `target` (`values` ascending).
 */
function lowerBound(values: readonly number[], target: number): number {
  let low = 0;
  let high = values.length;

  while (low < high) {
    const mid = (low + high) >> 1;

    if (values[mid]! < target) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  return low;
}

/**
 * The measured window over `[0, centerCount)` given a scroll position: the columns whose spans
 * intersect the visible center strip, extended by `overscan` on each side. Pure — the hook's
 * unit-testable core.
 */
export function measureColumnWindow(input: {
  offsets: readonly number[];
  scrollLeft: number;
  clientWidth: number;
  held: CoveredStrip;
  overscan: number;
}): CenterRange {
  const count = input.offsets.length - 1;
  // RTL viewports report a negative scrollLeft; the window only needs the distance scrolled.
  const from = Math.abs(input.scrollLeft) - input.held.releasedStart;
  const to = from + Math.max(0, input.clientWidth - input.held.start - input.held.end);
  const first = Math.max(0, upperBound(input.offsets, from) - 1);
  const last = Math.max(first + 1, lowerBound(input.offsets, to));

  return {
    start: Math.max(0, first - input.overscan),
    end: Math.min(count, last + input.overscan)
  };
}

interface ChasedRange {
  /**
   * The committed range — what the table renders.
   */
  range: CenterRange;
  /**
   * Brings the range to `next`: at once, or as the chase's next transition where `chase` holds.
   */
  moveTo: (next: CenterRange, chase: boolean) => void;
  /**
   * Marks the transition in flight as committed, so the next chased move may start another.
   */
  landed: () => void;
}

/**
 * The committed center range and the chase that carries it after a scroll.
 *
 * At most one transition is ever in flight, and the freshest target rides a ref so that flight
 * lands on the newest window it can. Restarting the transition per scroll event instead would
 * starve it — a smooth scroll fires one event per frame, each restart abandons the sliced
 * render, and nothing commits until the scrolling stops.
 */
function useChasedRange(): ChasedRange {
  const [range, setRange] = useState<CenterRange>({ end: 0, start: 0 });
  const chaseTarget = useRef<CenterRange | null>(null);
  const transitionPending = useRef(false);

  const moveTo = useEventCallback((next: CenterRange, chase: boolean) => {
    // The committed window shares nothing with where the viewport now is — the visible strip
    // is already fully blank, so a transition has nothing left to keep responsive. Committing
    // synchronously puts content under the pointer now; this is what keeps a fast scrollbar
    // drag showing bands instead of white.
    const blank = next.start >= range.end || next.end <= range.start;

    if (!chase || blank) {
      chaseTarget.current = null;
      setRange(previous => previous.start === next.start && previous.end === next.end ? previous : next);

      return;
    }

    if (next.start === range.start && next.end === range.end) {
      chaseTarget.current = null;

      return;
    }

    // Scroll-driven shifts render as a TRANSITION — a shift re-renders every windowed cell,
    // and a blocking render freezes the main-thread scrollLeft mirror while the compositor
    // keeps moving the body, shearing the header away for the render's whole duration.
    // Time-sliced, the render yields and the mirror stays inside the frame; the window filling
    // in a beat behind a fast fling is the standard virtualization trade.
    chaseTarget.current = next;

    if (transitionPending.current) {
      return;
    }

    transitionPending.current = true;
    // Read at processing time, so the flight lands on the newest target. ALWAYS a fresh
    // object, even when a synchronous commit got there first (`chaseTarget` null) and the
    // values repeat: `transitionPending` is only cleared by `landed`, so a flight that bailed
    // out of committing would jam the chase shut for good — the jitter deadlock a scrollbar
    // drag reliably found.
    startTransition(() => {
      setRange(previous => {
        return { ...chaseTarget.current ?? previous };
      });
    });
  });

  const landed = useCallback(() => {
    transitionPending.current = false;
  }, []);

  return {
    landed,
    moveTo,
    range
  };
}

/**
 * Prefix sums over the center zone: `offsets[i]` is where column `i` starts, and the last entry
 * is the zone's total width.
 */
function centerOffsets(centerColumnIds: readonly string[], widths: Record<string, number>): number[] {
  const offsets: number[] = [0];
  let sum = 0;

  for (const id of centerColumnIds) {
    sum += widths[id] ?? 0;
    offsets.push(sum);
  }

  return offsets;
}

/**
 * The window a measured range gives the CURRENT columns: the range may predate a width or
 * composition change by one commit, so it is clamped to them, and the spaces always sum with
 * the rendered columns to the exact zone total.
 */
function windowOver(range: CenterRange, offsets: readonly number[]): ColumnWindow {
  const count = offsets.length - 1;
  const start = Math.min(range.start, count - 1);
  const end = Math.max(start + 1, Math.min(range.end, count));

  return {
    end,
    leadingSpace: offsets[start] ?? 0,
    start,
    trailingSpace: (offsets[count] ?? 0) - (offsets[end] ?? 0)
  };
}

export function useColumnWindow({
  enabled,
  overscan,
  viewport,
  centerColumnIds,
  widths,
  held
}: ColumnWindowInput): ColumnWindow | null {
  const offsets = useMemo(() => centerOffsets(centerColumnIds, widths), [centerColumnIds, widths]);
  const {
    range,
    moveTo,
    landed
  } = useChasedRange();
  const lastScrollLeft = useRef(0);

  const measure = useEventCallback((defer: boolean) => {
    if (!enabled || !viewport || centerColumnIds.length === 0) {
      return;
    }

    const scrollLeft = Math.abs(viewport.scrollLeft);
    const strip = Math.max(0, viewport.clientWidth - held.start - held.end);
    // A discrete leap (scrollToColumn, a scrollbar jump) has no continuation to starve and no
    // shear to fear — one event, and the mirror already ran ahead of this listener — while a
    // transition would leave the landing blank for a render. It applies synchronously.
    const jumped = Math.abs(scrollLeft - lastScrollLeft.current) > strip;
    lastScrollLeft.current = scrollLeft;

    moveTo(
      measureColumnWindow({
        clientWidth: viewport.clientWidth,
        offsets,
        overscan,
        held,
        scrollLeft: viewport.scrollLeft
      }),
      defer && !jumped
    );
  });

  // The chase step: a commit landed, so re-measure from the live scroll position — a smooth
  // scroll has moved on while the transition rendered, and the next hop starts from here.
  // Terminates because the measure above no-ops once the window matches the scroll.
  useEffect(() => {
    landed();
    measure(true);
  }, [range, landed, measure]);

  // A layout effect so the first real window replaces the minimal initial render before paint.
  // Subscriptions only — re-measuring on geometry changes is the next effect's job, so a width
  // change never churns the listener and the observer (a resize drag reshapes `offsets` on
  // every pointer move).
  useLayoutEffect(() => {
    if (!enabled || !viewport) {
      return;
    }

    measure(false);
    const onScroll = () => measure(true);
    viewport.addEventListener("scroll", onScroll, { passive: true });
    const observer = new ResizeObserver(() => measure(false));
    observer.observe(viewport);

    return () => {
      viewport.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [enabled, viewport, measure]);

  // A width or pinned-boundary change re-derives the range from the same scroll position in
  // the same commit that moved the columns; `measure` itself guards the disabled states.
  useLayoutEffect(() => {
    measure(false);
  }, [measure, offsets, held.start, held.end, held.releasedStart]);

  const count = centerColumnIds.length;

  return useMemo(
    () => enabled && count > 0 ? windowOver(range, offsets) : null,
    [enabled, count, range, offsets]
  );
}

// ------------------------------------------------------------------------------------------------
// Tiling helpers — how the three synced tables render against a window
// ------------------------------------------------------------------------------------------------

/**
 * What a rendered col holds: a column, a spacer standing for the columns a window left out, or the filler
 * (docs/sizing.md#the-filler).
 */
export type RenderedCol
  = | { readonly kind: "column"; readonly columnId: string }
    | { readonly kind: "spacer" | "filler" | "list" };

/**
 * What each rendered col holds, in colgroup order, of the visible columns `columnIds`, which stand in the
 * order they are displayed in. Its length is what a full-width cell (detail panel, loader row) spans; a
 * row with no cells of its own (the skeleton) draws one cell per entry.
 */
export function renderedCols(
  view: ColumnWindowView | null,
  columnIds: readonly string[],
  pinnedEndCount: number,
  filler: boolean
): RenderedCol[] {
  const columns = (ids: readonly string[]): RenderedCol[] => ids.map(columnId => {
    return { kind: "column", columnId };
  });
  const spacer: RenderedCol = { kind: "spacer" };
  const fillerCol: RenderedCol[] = filler ? [{ kind: "filler" }] : [];
  const endStart = columnIds.length - pinnedEndCount;

  if (view === null) {
    return [...columns(columnIds.slice(0, endStart)), ...fillerCol, ...columns(columnIds.slice(endStart))];
  }

  const { pinnedStartCount } = view;

  return [
    ...columns(columnIds.slice(0, pinnedStartCount)),
    ...view.start > 0 ? [spacer] : [],
    ...columns(columnIds.slice(pinnedStartCount + view.start, pinnedStartCount + view.end)),
    ...view.end < view.centerCount ? [spacer] : [],
    ...fillerCol,
    ...columns(columnIds.slice(endStart))
  ];
}

/**
 * What each col holds in list view: ledger's control columns `controlColumnIds`, then the one col that
 * takes the rest (docs/list-view.md).
 */
export function renderedListCols(controlColumnIds: readonly string[]): RenderedCol[] {
  return [
    ...controlColumnIds.map(columnId => {
      return { kind: "column" as const, columnId };
    }),
    { kind: "list" }
  ];
}

/**
 * Where the filler's cell stands in a row (docs/sizing.md#the-filler): before the first cell of
 * the end-pinned zone — so after the scrolling columns and a trailing spacer — or last where no
 * column is pinned to the end. The same index in every row, since every row tiles one colgroup.
 */
export function fillerIndex<T>(cells: readonly T[], inEndZone: (cell: T) => boolean): number {
  const index = cells.findIndex(cell => inEndZone(cell));

  return index === -1 ? cells.length : index;
}

/**
 * A row's rendered cells with the filler's cell put in its place (`fillerIndex`) — a `td`, or a
 * `th` in the header — or as they are where the row carries none. The cell is empty and, like a
 * spacer's, out of the accessibility tree: no cell of the ARIA table.
 */
export function withFillerCell(
  cells: ReadonlyArray<{ node: ReactNode; endZone: boolean }>,
  filler: "td" | "th" | null
): ReactNode[] {
  const nodes = cells.map(cell => cell.node);

  if (filler === null) {
    return nodes;
  }

  const at = fillerIndex(cells, cell => cell.endZone);
  const fillerCell = createElement(filler, {
    key: "ledger:filler",
    "aria-hidden": true,
    "data-ledger-filler": true
  });

  return [...nodes.slice(0, at), fillerCell, ...nodes.slice(at)];
}

/**
 * A header or footer cell's zone is its own leaves': v9 splits a group at every pinning
 * boundary, so each instance covers one zone — while the group column's `getIsPinned()` answers
 * for all its leaves at once, and would put a group's scrolling half in the end zone.
 */
export function headerInEndZone<TData extends RowData>(header: Header<TData, unknown>): boolean {
  return header.getLeafHeaders()[0]?.column.getIsPinned() === "end";
}

export interface WindowedRowCells<T> {
  leading: T[];
  windowed: T[];
  trailing: T[];
}

/**
 * A leaf-level row's cells against the window. `cells` is the full display-ordered list, so a
 * segment cell's display index is its segment offset plus the segment's start.
 */
export function windowRowCells<T>(cells: readonly T[], view: ColumnWindowView): WindowedRowCells<T> {
  return {
    leading: cells.slice(0, view.pinnedStartCount),
    trailing: view.pinnedEndCount === 0 ? [] : cells.slice(cells.length - view.pinnedEndCount),
    windowed: cells.slice(view.pinnedStartCount + view.start, view.pinnedStartCount + view.end)
  };
}

export type WindowedHeaderCell<TData extends RowData>
  = | { kind: "header"; header: Header<TData, unknown>; colSpan: number; ariaColIndex: number }
    | { kind: "spacer"; edge: "leading" | "trailing" };

/**
 * One clamp rule for every header and footer row (docs/virtualization.md#column-virtualization):
 * a header's colSpan is the number of its leaf columns actually rendered, plus a spacer col its
 * span fully contains (a header whose rendered leaves sit on both sides of a hidden run is one
 * rectangle and must absorb it); headers with nothing rendered vanish, and a spacer col nobody
 * absorbed stands alone. Well-defined because v9 builds header groups over the display-ordered
 * leaves — every header instance covers a contiguous run, pinning splits included.
 */
export function windowHeaderCells<TData extends RowData>(
  headers: Array<Header<TData, unknown>>,
  view: ColumnWindowView
): Array<WindowedHeaderCell<TData>> {
  const windowStart = view.pinnedStartCount + view.start;
  const windowEnd = view.pinnedStartCount + view.end;
  const centerEnd = view.pinnedStartCount + view.centerCount;

  const isRendered = (index: number) => index < view.pinnedStartCount || index >= centerEnd || (index >= windowStart && index < windowEnd);

  const out: Array<WindowedHeaderCell<TData>> = [];
  let leadingPending = view.start > 0;
  let trailingPending = view.end < view.centerCount;

  for (const header of headers) {
    let low = Infinity;
    let high = -Infinity;
    let renderedCount = 0;
    let firstRendered = Infinity;
    // Unique indexes: for a placeholder chain (an ungrouped column passing through a group
    // row) v9's getLeafHeaders yields the same leaf column more than once.
    const seen = new Set<number>();

    for (const leaf of header.getLeafHeaders()) {
      const index = view.displayIndexById.get(leaf.column.id);

      if (index !== undefined && !seen.has(index)) {
        seen.add(index);
        low = Math.min(low, index);
        high = Math.max(high, index);

        if (isRendered(index)) {
          renderedCount += 1;
          firstRendered = Math.min(firstRendered, index);
        }
      }
    }

    if (renderedCount === 0) {
      continue;
    }

    // A rendered leaf in the pinned-start zone AND one at or past the window start puts the
    // leading hidden run inside this header's rectangle; same shape on the trailing side.
    const absorbLeading = leadingPending && low < view.pinnedStartCount && high >= windowStart;
    const absorbTrailing = trailingPending && low < windowEnd && high >= centerEnd;

    if (leadingPending && !absorbLeading && high >= windowStart) {
      out.push({ edge: "leading", kind: "spacer" });
      leadingPending = false;
    }

    if (trailingPending && !absorbTrailing && low >= windowEnd) {
      out.push({ edge: "trailing", kind: "spacer" });
      trailingPending = false;
    }

    if (absorbLeading) {
      leadingPending = false;
    }

    if (absorbTrailing) {
      trailingPending = false;
    }

    out.push({
      ariaColIndex: firstRendered + 1,
      colSpan: renderedCount + (absorbLeading ? 1 : 0) + (absorbTrailing ? 1 : 0),
      header,
      kind: "header"
    });
  }

  if (trailingPending) {
    out.push({ edge: "trailing", kind: "spacer" });
  }

  return out;
}
