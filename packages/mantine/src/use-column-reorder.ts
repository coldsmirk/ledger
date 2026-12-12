/**
 * The header drag that moves a column along its zone (docs/columns.md#drag-reordering), as
 * ledger's own pointer session rather than dnd-kit's: the body scroller the drag must scroll is no
 * ancestor of the header (the regions are synced tables), so dnd-kit's `AutoScroller` cannot
 * reach it, and its drop is an edge across a fixed-layout table with sticky pinned columns, not a
 * list sort. It starts, holds the page and speaks as every ledger drag does (`drag.ts`,
 * `drag-announcements.tsx`): a mouse or pen press becomes a drag past the house threshold, so the
 * sortable header label keeps its click, and a touch after the hold; the release of a drag
 * swallows the click it produces, and no later one; Escape gives the drag up while the press goes
 * on, pointercancel ends it, and a mid-drag unmount releases everything it holds.
 */
import type { RowData } from "@tanstack/react-table";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";

import type { ColumnDropTarget, ColumnZone } from "./column-order";
import type { ReorderNarration } from "./drag-announcements";
import type { ResolvedDataTableLabels } from "./labels";
import type { TableInstance } from "./types";

import { useEffect, useRef, useState } from "react";

import { columnHeaderText } from "./build-columns";
import {
  getColumnZone,
  getOrderableZoneIds,
  isColumnIdOrderable,
  isColumnOrderingEnabled,
  moveColumnBeside,
  reorderColumnWithinZone
} from "./column-order";
import { DRAG_DISTANCE_PX, holdPageForDrag, TOUCH_HOLD_MS, TOUCH_HOLD_TOLERANCE_PX } from "./drag";
import { narrateReorder } from "./drag-announcements";
import { warnOnce } from "./env";

export interface ColumnDragState {
  draggedId: string | null;
  targetId: string | null;
  side: "before" | "after" | null;
}

const IDLE: ColumnDragState = {
  draggedId: null,
  targetId: null,
  side: null
};

export interface ColumnReorder {
  drag: ColumnDragState;
  getHeaderProps: (columnId: string) => { onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void };
}

export interface ColumnReorderOptions {
  labels: ResolvedDataTableLabels;
  /**
   * Writes the table's polite live region, shared with the row drag.
   */
  announce: (message: string) => void;
  /**
   * The body's scroll viewport, which a drag along the center zone scrolls near its edges.
   */
  scrollViewportRef: RefObject<HTMLElement | null>;
}

/**
 * How close to the scroller's edge a center-zone drag scrolls it, and the most it scrolls in one
 * frame — at the very edge; less the further in.
 */
const EDGE_SCROLL_BAND_PX = 40;
const EDGE_SCROLL_MAX_STEP_PX = 12;

/**
 * The scroll one frame gives a scroller spanning `left`–`right` with the pointer at `x`: toward the
 * edge the pointer is within the band of, faster the closer it is, and none between the bands.
 * Physical, like `scrollLeft`, so it holds under RTL as well.
 */
export function edgeScrollStep(x: number, left: number, right: number): number {
  const intoStart = left + EDGE_SCROLL_BAND_PX - x;
  const intoEnd = x - (right - EDGE_SCROLL_BAND_PX);
  const step = (depth: number) => Math.ceil(Math.min(1, depth / EDGE_SCROLL_BAND_PX) * EDGE_SCROLL_MAX_STEP_PX);

  if (intoStart > 0) {
    return -step(intoStart);
  }

  return intoEnd > 0 ? step(intoEnd) : 0;
}

/**
 * How long the click of a release may take to arrive. The browser dispatches it in the task of
 * the pointerup itself; the margin is dnd-kit's, for the same listener.
 */
const RELEASE_CLICK_WINDOW_MS = 50;

/**
 * Swallows the click the release of a drag produces, where it produces one. The browser
 * dispatches that click at the nearest common ancestor of where the press began and where it
 * ended — the dragged header's own label only when the pointer came back to it — so it is
 * caught on the window while it is captured, and the listener is gone before a click the user
 * means can come: a flag left armed for the header label would swallow that one instead.
 */
function swallowClickOfRelease(): void {
  addEventListener("click", swallowClick, { capture: true, once: true });
  setTimeout(stopSwallowingClick, RELEASE_CLICK_WINDOW_MS);
}

function swallowClick(click: MouseEvent): void {
  click.stopPropagation();
  click.preventDefault();
}

function stopSwallowingClick(): void {
  removeEventListener("click", swallowClick, { capture: true });
}

function preventTouchScroll(touch: TouchEvent): void {
  touch.preventDefault();
}

/**
 * The header edge under the pointer a drag of `columnId` would drop at: an orderable column of the
 * same zone, before or after it by the half the pointer is over. `before`/`after` are logical, like
 * the indicator that draws them: in RTL a cell's leading half is its RIGHT half.
 */
function dropTargetAt<TData extends RowData>(
  table: TableInstance<TData>,
  columnId: string,
  zone: ColumnZone,
  { clientX, clientY }: PointerEvent
): ColumnDropTarget | null {
  const headerCell = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-ledger-column-id]");
  const targetId = headerCell?.dataset.ledgerColumnId;

  if (
    !headerCell
    || targetId === undefined
    || targetId === columnId
    || !isColumnIdOrderable(table, targetId)
    || getColumnZone(table, targetId) !== zone
  ) {
    return null;
  }

  const rect = headerCell.getBoundingClientRect();
  const rtl = getComputedStyle(headerCell).direction === "rtl";
  const inLeftHalf = clientX < rect.left + rect.width / 2;

  return { id: targetId, side: inLeftHalf === rtl ? "after" : "before" };
}

interface HeaderPressInput<TData extends RowData> {
  table: TableInstance<TData>;
  options: ColumnReorderOptions;
  columnId: string;
  zone: ColumnZone;
  event: ReactPointerEvent<HTMLElement>;
  show: (state: ColumnDragState) => void;
  ended: () => void;
}

/**
 * One press on a header, from its pointerdown to the pointerup or pointercancel that ends it.
 */
interface HeaderPress<TData extends RowData> extends Omit<HeaderPressInput<TData>, "event"> {
  pointerId: number;
  touch: boolean;
  start: { x: number; y: number };
  lastX: number;
  orderableIds: string[];
  fromIndex: number;
  narration: ReorderNarration;
  started: boolean;
  /**
   * Escape gave the drag up: nothing more is tracked or committed, yet the press goes on, and
   * its release still produces the click to swallow.
   */
  abandoned: boolean;
  target: ColumnDropTarget | null;
  releasePage: (() => void) | null;
  scrollFrame: number | null;
  touchHold: ReturnType<typeof setTimeout> | null;
  listeners: {
    pointermove: (event: PointerEvent) => void;
    pointerup: (event: PointerEvent) => void;
    pointercancel: (event: PointerEvent) => void;
    keydown: (event: KeyboardEvent) => void;
  };
}

/**
 * Where the dragged column would land among its zone's orderable columns.
 */
function landing<TData extends RowData>(press: HeaderPress<TData>): number {
  return press.target === null
    ? press.fromIndex
    : moveColumnBeside(press.orderableIds, press.columnId, press.target).indexOf(press.columnId);
}

function stopHolding<TData extends RowData>(press: HeaderPress<TData>): void {
  if (press.scrollFrame !== null) {
    cancelAnimationFrame(press.scrollFrame);
    press.scrollFrame = null;
  }

  press.releasePage?.();
  press.releasePage = null;
  document.removeEventListener("touchmove", preventTouchScroll);
}

function scrollNearEdge<TData extends RowData>(press: HeaderPress<TData>): void {
  const viewport = press.options.scrollViewportRef.current;

  if (viewport && viewport.scrollWidth > viewport.clientWidth) {
    const { left, right } = viewport.getBoundingClientRect();
    viewport.scrollLeft += edgeScrollStep(press.lastX, left, right);
  }

  press.scrollFrame = requestAnimationFrame(() => scrollNearEdge(press));
}

function activate<TData extends RowData>(press: HeaderPress<TData>): void {
  press.started = true;
  press.releasePage = holdPageForDrag();
  press.narration.lifted();
  press.show({
    draggedId: press.columnId,
    targetId: null,
    side: null
  });

  if (press.touch) {
    document.addEventListener("touchmove", preventTouchScroll, { passive: false });
  }

  // Pinned zones are sticky: only the center moves under the scroller.
  if (press.zone === "center") {
    press.scrollFrame = requestAnimationFrame(() => scrollNearEdge(press));
  }
}

function movePress<TData extends RowData>(press: HeaderPress<TData>, move: PointerEvent): void {
  if (press.abandoned || move.pointerId !== press.pointerId) {
    return;
  }

  press.lastX = move.clientX;

  if (!press.started) {
    if (press.touch) {
      // A touch that drifts during its hold is the page's to scroll.
      if (Math.hypot(move.clientX - press.start.x, move.clientY - press.start.y) > TOUCH_HOLD_TOLERANCE_PX) {
        releasePress(press);
      }

      return;
    }

    if (Math.abs(move.clientX - press.start.x) < DRAG_DISTANCE_PX) {
      return;
    }

    activate(press);
  }

  const { target } = press;
  press.target = dropTargetAt(press.table, press.columnId, press.zone, move);
  press.narration.movedTo(landing(press));

  if (press.target?.id !== target?.id || press.target?.side !== target?.side) {
    press.show({
      draggedId: press.columnId,
      targetId: press.target?.id ?? null,
      side: press.target?.side ?? null
    });
  }
}

function giveUp<TData extends RowData>(press: HeaderPress<TData>): void {
  if (press.abandoned) {
    return;
  }

  press.abandoned = true;
  press.target = null;
  stopHolding(press);

  if (press.started) {
    press.narration.cancelled();
  }

  press.show(IDLE);
}

/**
 * Ends the press. Only a release is followed by a click, so only a release swallows one — an
 * abandoned drag's included; a pointer stream the browser aborted produces none.
 */
function endPress<TData extends RowData>(press: HeaderPress<TData>, released: boolean): void {
  releasePress(press);

  if (!press.started) {
    return;
  }

  if (released) {
    swallowClickOfRelease();
  }

  if (press.abandoned) {
    return;
  }

  if (!released) {
    press.narration.cancelled();

    return;
  }

  if (press.target) {
    reorderColumnWithinZone(press.table, press.columnId, press.target);
  }

  press.narration.dropped(landing(press));
}

function releasePress<TData extends RowData>(press: HeaderPress<TData>): void {
  if (press.touchHold !== null) {
    clearTimeout(press.touchHold);
    press.touchHold = null;
  }

  stopHolding(press);
  removeEventListener("pointermove", press.listeners.pointermove);
  removeEventListener("pointerup", press.listeners.pointerup);
  removeEventListener("pointercancel", press.listeners.pointercancel);
  removeEventListener("keydown", press.listeners.keydown);
  press.show(IDLE);
  press.ended();
}

/**
 * Starts tracking a press, and answers the release the hook calls should it unmount first.
 */
function pressHeader<TData extends RowData>({ event, ...input }: HeaderPressInput<TData>): () => void {
  const orderableIds = getOrderableZoneIds(input.table, input.zone);
  const fromIndex = orderableIds.indexOf(input.columnId);
  const column = input.table.getColumn(input.columnId);
  const press: HeaderPress<TData> = {
    ...input,
    pointerId: event.pointerId,
    touch: event.pointerType === "touch",
    start: { x: event.clientX, y: event.clientY },
    lastX: event.clientX,
    orderableIds,
    fromIndex,
    narration: narrateReorder({
      labels: input.options.labels,
      announce: input.options.announce,
      item: column ? columnHeaderText(column) : input.columnId,
      fromIndex,
      count: orderableIds.length
    }),
    started: false,
    abandoned: false,
    target: null,
    releasePage: null,
    scrollFrame: null,
    touchHold: null,
    listeners: {
      pointermove: move => movePress(press, move),
      pointerup: up => {
        if (up.pointerId === press.pointerId) {
          endPress(press, true);
        }
      },
      pointercancel: cancel => {
        if (cancel.pointerId === press.pointerId) {
          endPress(press, false);
        }
      },
      keydown: key => {
        if (key.key === "Escape") {
          giveUp(press);
        }
      }
    }
  };

  if (press.touch) {
    press.touchHold = setTimeout(() => {
      press.touchHold = null;
      activate(press);
    }, TOUCH_HOLD_MS);
  }

  addEventListener("pointermove", press.listeners.pointermove);
  addEventListener("pointerup", press.listeners.pointerup);
  addEventListener("pointercancel", press.listeners.pointercancel);
  addEventListener("keydown", press.listeners.keydown);

  return () => releasePress(press);
}

export function useColumnReorder<TData extends RowData>(
  table: TableInstance<TData>,
  options: ColumnReorderOptions
): ColumnReorder {
  const [drag, setDrag] = useState<ColumnDragState>(IDLE);
  const press = useRef<(() => void) | null>(null);

  // The listeners live on window and document, so a mid-drag unmount must release them here.
  useEffect(() => () => {
    press.current?.();
  }, []);

  if (table.options.meta?.ledger?.enableColumnOrdering === true && table.getHeaderGroups().length > 1) {
    warnOnce(
      "reorder-grouped-headers",
      "enableColumnOrdering is ignored for tables with header groups — sibling order inside a group is ambiguous."
    );
  }

  const enabled = isColumnOrderingEnabled(table);

  const getHeaderProps: ColumnReorder["getHeaderProps"] = columnId => {
    const zone = getColumnZone(table, columnId);

    if (!enabled || zone === null || !isColumnIdOrderable(table, columnId)) {
      return {};
    }

    return {
      onPointerDown: event => {
        if (
          event.button !== 0
          || press.current
          || (event.target as HTMLElement).closest("[data-ledger-no-drag]")
        ) {
          return;
        }

        press.current = pressHeader({
          table,
          options,
          columnId,
          zone,
          event,
          show: setDrag,
          ended: () => {
            press.current = null;
          }
        });
      }
    };
  };

  return {
    drag,
    getHeaderProps
  };
}
