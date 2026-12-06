/**
 * Pointer-based header drag reordering — no drag-and-drop dependency. A press becomes a drag
 * after a 5px threshold, so the sortable header label keeps its click; the release of a drag
 * swallows the click it produces, and no later one. Escape gives the drag up while the press
 * goes on, pointercancel ends it, and a mid-drag unmount releases the listeners. Reordering is
 * limited to single-row headers: with column groups, sibling order inside a group is ambiguous.
 */
import type { RowData } from "@tanstack/react-table";
import type { PointerEvent as ReactPointerEvent } from "react";

import type { ColumnDropTarget } from "./column-order";
import type { TableInstance } from "./types";

import { useEffect, useRef, useState } from "react";

import { getColumnZone, isColumnIdOrderable, reorderColumnWithinZone } from "./column-order";
import { warnOnce } from "./env";

const DRAG_THRESHOLD_PX = 5;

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

/**
 * One press on a header, from pointerdown to the pointerup or pointercancel that ends it.
 */
interface DragSession {
  columnId: string;
  startX: number;
  started: boolean;
  /**
   * Escape gave the drag up: nothing more is tracked or committed, yet the press goes on, and
   * its release still produces the click to swallow.
   */
  abandoned: boolean;
  target: ColumnDropTarget | null;
  cleanup: () => void;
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

/**
 * A drag across header labels would select their text as it goes.
 */
function clearTextSelection(): void {
  getSelection()?.removeAllRanges();
}

export function useColumnReorder<TData extends RowData>(table: TableInstance<TData>): ColumnReorder {
  const [drag, setDrag] = useState<ColumnDragState>(IDLE);
  const session = useRef<DragSession | null>(null);

  // The listeners live on window and document, so a mid-drag unmount must release them here.
  useEffect(() => () => {
    session.current?.cleanup();
    session.current = null;
  }, []);

  const enabledOption = table.options.meta?.ledger?.enableColumnOrdering === true;
  const hasGroupedHeaders = table.getHeaderGroups().length > 1;

  if (enabledOption && hasGroupedHeaders) {
    warnOnce(
      "reorder-grouped-headers",
      "enableColumnOrdering is ignored for tables with header groups — sibling order inside a group is ambiguous."
    );
  }

  const enabled = enabledOption && !hasGroupedHeaders;

  const commitReorder = (draggedId: string, target: ColumnDropTarget) => {
    reorderColumnWithinZone(table, draggedId, target);
  };

  const getHeaderProps: ColumnReorder["getHeaderProps"] = columnId => {
    if (!enabled || !isColumnIdOrderable(table, columnId)) {
      return {};
    }

    return {
      onPointerDown: event => {
        if (
          event.button !== 0
          || session.current
          || (event.target as HTMLElement).closest("[data-ledger-no-drag]")
        ) {
          return;
        }

        const onPointerMove = (move: globalThis.PointerEvent) => {
          const { current } = session;

          if (!current || current.abandoned) {
            return;
          }

          if (!current.started) {
            if (Math.abs(move.clientX - current.startX) < DRAG_THRESHOLD_PX) {
              return;
            }

            current.started = true;
            clearTextSelection();
            document.addEventListener("selectionchange", clearTextSelection);
          }

          const headerCell = document
            .elementFromPoint(move.clientX, move.clientY)
            ?.closest<HTMLElement>("[data-ledger-column-id]");
          const targetId = headerCell?.dataset.ledgerColumnId;

          let target: DragSession["target"] = null;

          if (
            headerCell
            && targetId
            && targetId !== current.columnId
            && isColumnIdOrderable(table, targetId)
            && getColumnZone(table, targetId) === getColumnZone(table, current.columnId)
          ) {
            const rect = headerCell.getBoundingClientRect();
            // `before`/`after` are logical, like the drop indicator that renders them: in RTL a
            // cell's leading half is its RIGHT half, so the physical test has to be mirrored
            // (the same reasoning the resize drag applies to its delta).
            const rtl = getComputedStyle(headerCell).direction === "rtl";
            const inLeftHalf = move.clientX < rect.left + rect.width / 2;

            target = { id: targetId, side: inLeftHalf === rtl ? "after" : "before" };
          }

          current.target = target;
          setDrag({
            draggedId: current.columnId,
            targetId: target?.id ?? null,
            side: target?.side ?? null
          });
        };

        // Only a release is followed by a click: a pointer stream the browser aborted produces
        // none, so a cancelled press swallows nothing.
        const endSession = (released: boolean) => {
          const { current } = session;

          if (!current) {
            return;
          }

          current.cleanup();
          session.current = null;

          if (released && current.started) {
            swallowClickOfRelease();

            if (!current.abandoned && current.target) {
              commitReorder(current.columnId, current.target);
            }
          }

          setDrag(IDLE);
        };

        const onPointerUp = () => endSession(true);
        const onPointerCancel = () => endSession(false);

        const onKeyDown = (key: globalThis.KeyboardEvent) => {
          const { current } = session;

          if (key.key === "Escape" && current) {
            current.abandoned = true;
            current.target = null;
            setDrag(IDLE);
          }
        };

        session.current = {
          columnId,
          startX: event.clientX,
          started: false,
          abandoned: false,
          target: null,
          cleanup: () => {
            removeEventListener("pointermove", onPointerMove);
            removeEventListener("pointerup", onPointerUp);
            removeEventListener("pointercancel", onPointerCancel);
            removeEventListener("keydown", onKeyDown);
            document.removeEventListener("selectionchange", clearTextSelection);
          }
        };

        addEventListener("pointermove", onPointerMove);
        addEventListener("pointerup", onPointerUp);
        addEventListener("pointercancel", onPointerCancel);
        addEventListener("keydown", onKeyDown);
      }
    };
  };

  return {
    drag,
    getHeaderProps
  };
}
