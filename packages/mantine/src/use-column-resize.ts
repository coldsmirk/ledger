import type { ColumnSizingState } from "@tanstack/react-table";
import type { PointerEvent as ReactPointerEvent } from "react";

/**
 * Pointer-based column resizing, exact by construction: the drag starts from the width the
 * engine actually rendered (docs/sizing.md), so a grow column's first drag is 1:1 instead of
 * jumping to a default. Live updates write `columnSizing` (the CSS-variable pipeline keeps this
 * cheap); Escape and pointercancel restore the width the drag started from; direction follows
 * the computed `direction` of the handle, so RTL drags resolve correctly. A mid-drag unmount
 * releases the window listeners without touching table state.
 *
 * Nothing here reaches for the table at event time. Everything a drag decides with — the column,
 * the width on screen, the constraints, the entry to restore — arrives as a `ResizerSpec` from the
 * render that put the handle on screen, because the shared TanStack core carries whatever render
 * pass ran last, a discarded one included (docs/architecture.md).
 */
import { useEffect, useRef, useState } from "react";

export interface ResizerSpec {
  columnId: string;
  /**
   * The engine-resolved width this render drew — the edge the user is grabbing.
   */
  width: number;
  minSize: number;
  /**
   * Asked once, as the edge is pressed: what a held column may come to depends on every other beside it.
   */
  maxSize: () => number;
  /**
   * This render's `columnSizing` entry. Escape restores it; absent means a grow column, which
   * Escape returns to having no entry at all.
   */
  sizingEntry: number | undefined;
}

export interface ColumnResize {
  resizingId: string | null;
  getResizerProps: (spec: ResizerSpec) => { onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void };
}

interface ResizeSession {
  startX: number;
  rtl: boolean;
  maxSize: number;
  /**
   * The width the drag has given the column; none while the edge stands where it was pressed.
   */
  given: number | undefined;
  /**
   * Whether the handle for this column is still on screen, in *this* table. Asked of the table's
   * own root rather than of a captured handle — that node is replaced whenever the header
   * re-renders, which a live drag does on every move — and scoped to that root rather than to the
   * document, because two tables on a page routinely share a column id and a `name` handle in the
   * other one says nothing about this drag. It is the only signal a window-level pointer stream
   * gets that a real render has taken its column away.
   */
  onScreen: () => boolean;
  cleanup: () => void;
}

/**
 * Whether the handle for `columnId` is still on screen in the table `handle` belongs to, the
 * question `ResizeSession.onScreen` answers.
 */
function columnOnScreen(handle: HTMLElement, columnId: string): () => boolean {
  // The table this handle belongs to. `.ledger-main` is structural — it is there for as long
  // as the table is — so it survives the header re-rendering under the drag, while the
  // handle itself does not.
  const root = handle.closest(".ledger-main");
  const handleSelector = `.ledger-header [data-ledger-column-id="${CSS.escape(columnId)}"] [data-ledger-resizer]`;

  return () => root !== null && root.isConnected && root.querySelector(handleSelector) !== null;
}

/**
 * `columnSizing` with the column's width given as it was when its edge was pressed.
 */
function givenAsPressed(columnSizing: ColumnSizingState, { columnId, sizingEntry }: ResizerSpec): ColumnSizingState {
  const { [columnId]: _dropped, ...rest } = columnSizing;

  return sizingEntry === undefined ? rest : { ...rest, [columnId]: sizingEntry };
}

/**
 * The width a drag that started at `startX` gives the column with the pointer at `clientX`, held
 * to the column's constraints.
 */
function draggedWidth(spec: ResizerSpec, session: ResizeSession, clientX: number): number {
  const delta = (clientX - session.startX) * (session.rtl ? -1 : 1);

  return Math.min(Math.max(Math.round(spec.width + delta), spec.minSize), session.maxSize);
}

/**
 * Listens on window for the rest of a drag: every move goes to `move`, and the drag ends at
 * `end` — kept on pointerup, restored on Escape or pointercancel. Returns what releases the
 * listeners.
 */
function listenToDrag(
  move: (event: globalThis.PointerEvent) => void,
  end: (restore: boolean) => void
): () => void {
  const onPointerUp = () => end(false);

  // The browser aborted the pointer stream (touch pan takeover, OS gesture) — no
  // pointerup will follow, so treat it like Escape and restore.
  const onPointerCancel = () => end(true);

  const onKeyDown = (key: globalThis.KeyboardEvent) => {
    if (key.key === "Escape") {
      end(true);
    }
  };

  addEventListener("pointermove", move);
  addEventListener("pointerup", onPointerUp);
  addEventListener("pointercancel", onPointerCancel);
  addEventListener("keydown", onKeyDown);

  return () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", onPointerUp);
    removeEventListener("pointercancel", onPointerCancel);
    removeEventListener("keydown", onKeyDown);
  };
}

export function useColumnResize(
  setColumnSizing: (updater: (previous: ColumnSizingState) => ColumnSizingState) => void
): ColumnResize {
  const [resizingId, setResizingId] = useState<string | null>(null);
  const session = useRef<ResizeSession | null>(null);

  // The listeners live on window, so a mid-drag unmount must release them here.
  useEffect(() => () => {
    session.current?.cleanup();
    session.current = null;
  }, []);

  const getResizerProps: ColumnResize["getResizerProps"] = spec => {
    const { columnId } = spec;

    return {
      onPointerDown: event => {
        if (event.button !== 0 || session.current) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();

        // Captured now: React clears `currentTarget` once the dispatch returns, and the handlers
        // below outlive it.
        const handle = event.currentTarget;

        const endSession = (restore: boolean) => {
          const { current } = session;

          if (!current) {
            return;
          }

          current.cleanup();
          session.current = null;
          setResizingId(null);

          if (restore && current.given !== undefined) {
            setColumnSizing(previous => givenAsPressed(previous, spec));
          }
        };

        const onPointerMove = (move: globalThis.PointerEvent) => {
          const { current } = session;

          if (!current) {
            return;
          }

          // The column really left the screen mid-drag. There is nothing under the pointer to
          // resize any more, and writing a width for a column the table no longer has is worse
          // than stopping — restoring would be too, since the entry it would restore is for a
          // column that is gone.
          if (!current.onScreen()) {
            endSession(false);

            return;
          }

          // An edge pressed and not moved, or brought back, gives nothing: the width on screen may be less
          // than the one given, where there is no room for that.
          const width = draggedWidth(spec, current, move.clientX);
          const given = width === spec.width ? undefined : width;

          if (given === current.given) {
            return;
          }

          current.given = given;
          setColumnSizing(previous => given === undefined ? givenAsPressed(previous, spec) : { ...previous, [columnId]: given });
        };

        session.current = {
          startX: event.clientX,
          rtl: getComputedStyle(handle).direction === "rtl",
          maxSize: spec.maxSize(),
          given: undefined,
          onScreen: columnOnScreen(handle, columnId),
          cleanup: listenToDrag(onPointerMove, endSession)
        };
        setResizingId(columnId);
      }
    };
  };

  return {
    resizingId,
    getResizerProps
  };
}
