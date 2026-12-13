import type { DragEndEvent, DragMoveEvent, DragStartEvent } from "@dnd-kit/react";
/**
 * Row drag reordering (docs/rows.md#row-ordering). Row order IS data order — there is no order
 * state — so ledger owns the interaction (the handle column, the session, the drop indicator,
 * the announcements) and hands the completed move to `onRowReorder`; the application reorders
 * `data`.
 *
 * Two input channels feed one session:
 *
 * - Pointer drags ride dnd-kit — the columns panel's dependency — for what is expensive to
 * hand-roll: activation constraints and edge auto-scrolling (`drag-preset.ts`). The drop target is
 * ledger's own math over the rendered rows, not droppables: per-row droppables would
 * re-register on every virtualizer round-trip, and the sortable plugin's optimistic DOM moves
 * would break the one-`<tr>`-per-virtual-item invariant. The Feedback and Accessibility plugins
 * stay out for the same reason — the row ghost and the live region are ledger's, fed from
 * `labels` — and so do Cursor and PreventSelection: the page is held through
 * `body[data-ledger-dragging]`, so no `<style>` comes or goes while a row drag runs.
 * - The keyboard steps the insertion point directly (Space lifts, ↑/↓ move, Home/End jump,
 * Space or Tab drops, Escape cancels; blur abandons) — exact positions, not synthetic pixels.
 *
 * Session state lives up in `DataTable`, so the affected rows re-render through their own
 * memoized props; the row ghost and the live region are written imperatively — a pointer
 * move never re-renders the table.
 */
import type { RowData } from "@tanstack/react-table";
import type { KeyboardEvent, ReactNode, RefObject } from "react";

import type { DataTableLabels } from "./labels";
import type { RowDragNarration } from "./row-drag-narration";
import type { RowReorderTarget } from "./row-order";
import type {
  DataTableRowReorder,
  DataTableTreeRowDrop,
  Row,
  TableInstance
} from "./types";

import { DragDropProvider, useDraggable } from "@dnd-kit/react";
import { ActionIcon, Portal, Tooltip } from "@mantine/core";
import { createContext, use, useEffect, useMemo, useRef, useState } from "react";

import { useDataTableContext } from "./context";
import { keepEscapeForDrag } from "./drag-escape";
import { holdPageForDrag } from "./drag-page-hold";
import { POINTER_DRAG_SENSORS, ROW_DRAG_PLUGINS } from "./drag-preset";
import { landingIndex } from "./reorder-landing";
import { narrateRowDrag } from "./row-drag-narration";
import { SIZES } from "./size";
import { buildTreeKeyboardStops, isTreeDropAllowed, pointerTreeDropTarget } from "./tree-reorder";
import { useEventCallback } from "./utils";

/**
 * The keyboard half of the session, handed to the handle cells through the render context. The
 * handlers are stable event callbacks; `active` reads the live session, so a handle can answer
 * "do the keys belong to me" in the render that draws it.
 */
export interface RowReorderKeyboard {
  lift: (rowId: string) => void;
  move: (delta: 1 | -1) => void;
  moveToEdge: (edge: "start" | "end") => void;
  drop: () => void;
  cancel: () => void;
  active: (rowId: string) => boolean;
}

/**
 * What lifted a row: a pointer, which carries a ghost of it away, or the keyboard, which steps
 * where it would land and leaves the row itself as all there is to read.
 */
export type RowReorderChannel = "pointer" | "keyboard";

/**
 * The row a live drag lifted, and the channel that lifted it.
 */
export interface RowReorderSource {
  rowId: string;
  via: RowReorderChannel;
}

/**
 * The channel that lifted the row of this id, where the live drag lifted that row.
 */
export function liftedBy(source: RowReorderSource | null, rowId: string): RowReorderChannel | undefined {
  return source?.rowId === rowId ? source.via : undefined;
}

export interface RowReorderSession {
  /**
   * The row a live drag lifted. Rows render `data-dragging` from it, valued by its channel.
   */
  source: RowReorderSource | null;
  /**
   * Where the lifted row would land — `null` while the drop would change nothing. The target
   * row renders the indicator (`data-drop-side`).
   */
  target: RowReorderTarget | null;
  providerProps: {
    onDragStart: (event: DragStartEvent) => void;
    onDragMove: (event: DragMoveEvent) => void;
    onDragEnd: (event: DragEndEvent) => void;
  };
  keyboard: RowReorderKeyboard;
  /**
   * True once a pointer drag has activated — the overlay mounts the ghost from it.
   */
  ghostActive: boolean;
  attachGhost: (element: HTMLDivElement | null) => void;
}

export interface RowReorderInput<TData extends RowData> {
  mode: "flat" | "tree";
  onRowReorder: ((reorder: DataTableRowReorder<TData>) => void) | undefined;
  onTreeRowDrop: ((drop: DataTableTreeRowDrop<TData>) => void) | undefined;
  canDropTreeRow: ((drop: DataTableTreeRowDrop<TData>) => boolean) | undefined;
  enableTreeSiblingOrdering: boolean;
  enableTreeRootDrop: boolean;
  labels: Required<DataTableLabels>;
  /**
   * Writes the table's polite live region, shared with the header drag.
   */
  announce: (message: string) => void;
  /**
   * The body scroll viewport — the element whose rendered `<tr>`s the pointer math reads.
   */
  viewportRef: RefObject<HTMLElement | null>;
  /**
   * The out-of-flow top-level drop zone rendered while dragging a nested tree row (`enableTreeRootDrop`).
   */
  rootDropZoneRef: RefObject<HTMLElement | null>;
  /**
   * The center rows of the committed display, in display order (pinned rows are not part of a
   * data-order move). Read once per lift into the session snapshot.
   */
  getCenterRows: () => Array<Row<TData>>;
  /**
   * Names a row the way the active-row announcements do — its leading visible cell.
   */
  nameRow: (row: Row<TData>) => string;
  /**
   * Keeps the keyboard target on screen, virtualized included.
   */
  scrollToRow: (rowId: string) => void;
}

interface DragSnapshot<TData extends RowData> {
  via: RowReorderChannel;
  mode: "flat" | "tree";
  sourceId: string;
  /**
   * The lifted row's index in `data` — what `onRowReorder` is handed.
   */
  fromIndex: number;
  /**
   * The lifted row's place among `rows`, and where the keyboard has stepped it to (flat mode);
   * `fromPosition` means "at rest". Counted in display order, which the data indexes are not
   * where pinned rows stand apart or a page starts past the first row.
   */
  fromPosition: number;
  toPosition: number;
  narration: RowDragNarration;
  /**
   * Ordered legal drop targets for keyboard stepping in tree mode, with the boundary separating
   * stops visually above (`0 ..< treeAnchorIndex`) and below (`treeAnchorIndex ..< length`) the
   * lifted row.
   */
  treeStops: RowReorderTarget[];
  treeAnchorIndex: number;
  stopIndex: number;
  rows: Array<Row<TData>>;
  rowsById: Map<string, Row<TData>>;
}

export function useRowReorder<TData extends RowData>({
  mode,
  onRowReorder,
  onTreeRowDrop,
  canDropTreeRow,
  enableTreeSiblingOrdering,
  enableTreeRootDrop,
  labels,
  announce,
  viewportRef,
  rootDropZoneRef,
  getCenterRows,
  nameRow,
  scrollToRow
}: RowReorderInput<TData>): RowReorderSession {
  const [source, setSource] = useState<RowReorderSource | null>(null);
  const [target, setTargetState] = useState<RowReorderTarget | null>(null);
  const [ghostActive, setGhostActive] = useState(false);

  const snapshot = useRef<DragSnapshot<TData> | null>(null);
  const targetRef = useRef<RowReorderTarget | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const ghostPosition = useRef({ x: 0, y: 0 });
  const ghostOrigin = useRef({ x: 0, y: 0 });
  const releasePageHold = useRef<(() => void) | null>(null);
  const releaseEscape = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    releasePageHold.current?.();
    releasePageHold.current = null;
    releaseEscape.current?.();
    releaseEscape.current = null;
  }, []);

  /**
   * The index in `data` the moved row lands at once dropped `side` of the target. `null` when the
   * move would change nothing.
   */
  const resolveToIndex = (targetRow: Row<TData>, side: "before" | "after"): number | null => {
    const session = snapshot.current;

    if (!session) {
      return null;
    }

    const toIndex = landingIndex(session.fromIndex, targetRow.index, side);

    return toIndex === session.fromIndex ? null : toIndex;
  };

  const setTarget = (next: RowReorderTarget | null) => {
    const { current } = targetRef;

    if (current?.rowId === next?.rowId && current?.side === next?.side) {
      return;
    }

    targetRef.current = next;
    setTargetState(next);
    snapshot.current?.narration.targeted(next);
  };

  const begin = (via: RowReorderChannel, rowId: string): DragSnapshot<TData> | null => {
    const rows = getCenterRows();
    const row = rows.find(candidate => candidate.id === rowId);

    if (!row) {
      return null;
    }

    const treeKeyboard = mode === "tree" && via === "keyboard"
      ? buildTreeKeyboardStops(rows, row, {
          siblingOrdering: enableTreeSiblingOrdering,
          includeRoot: enableTreeRootDrop,
          canDropTreeRow
        })
      : { stops: [], anchorIndex: 0 };

    const fromPosition = rows.indexOf(row);
    const session: DragSnapshot<TData> = {
      via,
      mode,
      sourceId: rowId,
      fromIndex: row.index,
      fromPosition,
      toPosition: fromPosition,
      narration: narrateRowDrag({
        mode,
        labels,
        announce,
        row,
        rows,
        nameRow
      }),
      treeStops: treeKeyboard.stops,
      treeAnchorIndex: treeKeyboard.anchorIndex,
      stopIndex: -1,
      rows,
      rowsById: new Map(rows.map(candidate => [candidate.id, candidate]))
    };
    snapshot.current = session;
    setSource({ rowId, via });
    session.narration.lifted();

    return session;
  };

  const commit = (session: DragSnapshot<TData>, finalTarget: RowReorderTarget) => {
    const row = session.rowsById.get(session.sourceId);

    if (!row) {
      return;
    }

    if (session.mode === "tree") {
      const targetRow = finalTarget.rowId === null ? null : session.rowsById.get(finalTarget.rowId) ?? null;

      if (finalTarget.rowId === null || targetRow !== null) {
        onTreeRowDrop?.({
          row,
          targetRow,
          position: finalTarget.side
        });
      }

      return;
    }

    if (finalTarget.rowId === null || finalTarget.side === "inside") {
      return;
    }

    const targetRow = session.rowsById.get(finalTarget.rowId);
    const toIndex = targetRow ? resolveToIndex(targetRow, finalTarget.side) : null;

    if (toIndex !== null) {
      onRowReorder?.({
        row,
        fromIndex: session.fromIndex,
        toIndex
      });
    }
  };

  const finish = (canceled: boolean) => {
    const session = snapshot.current;
    const finalTarget = targetRef.current;

    releasePageHold.current?.();
    releasePageHold.current = null;
    releaseEscape.current?.();
    releaseEscape.current = null;

    if (session && !canceled) {
      if (finalTarget) {
        commit(session, finalTarget);
      }

      session.narration.dropped();
    } else if (session) {
      session.narration.canceled();
    }

    snapshot.current = null;
    targetRef.current = null;
    setSource(null);
    setTargetState(null);
    setGhostActive(false);
  };

  /* ---- pointer channel (dnd-kit) ---- */

  const onDragStart = useEventCallback((event: DragStartEvent) => {
    const id = event.operation.source?.id;

    if (typeof id !== "string" || snapshot.current) {
      return;
    }

    // dnd-kit starts a drag only once the press has moved past the house threshold, so a plain
    // click lifts nothing and says nothing.
    if (!begin("pointer", id)) {
      return;
    }

    ghostPosition.current = event.operation.position.current;
    releasePageHold.current?.();
    releasePageHold.current = holdPageForDrag();
    setGhostActive(true);
  });

  /**
   * The rendered center rows, read where they are drawn: virtualization renders a window, and
   * the rows that exist are exactly the ones a pointer can be over. Pinned rows are sticky
   * overlays of the same scroller, so a pointer inside their bands must not read as "over the
   * row beneath" — they bound the scan instead of joining it.
   */
  const pointerTarget = (y: number): RowReorderTarget | null => {
    const viewport = viewportRef.current;
    const session = snapshot.current;

    if (!viewport || !session) {
      return null;
    }

    if (session.mode === "tree") {
      const source = session.rowsById.get(session.sourceId);

      if (!source) {
        return null;
      }

      if (enableTreeRootDrop) {
        const rootZone = rootDropZoneRef.current;

        if (rootZone) {
          const rect = rootZone.getBoundingClientRect();

          if (rect.bottom > rect.top && y <= rect.bottom) {
            return isTreeDropAllowed(source, null, "inside", session.rows, canDropTreeRow)
              ? { rowId: null, side: "inside" }
              : null;
          }
        }
      }

      const rows = viewport.querySelectorAll<HTMLTableRowElement>("tr[data-row-id]:not([data-pinned-row])");
      const nearest = pointerTreeDropTarget(rows, element => element.getBoundingClientRect(), y, enableTreeSiblingOrdering);

      if (!nearest) {
        return null;
      }

      const { rowId } = nearest.row.dataset;
      const targetRow = rowId === undefined ? undefined : session.rowsById.get(rowId);

      if (rowId === undefined || !targetRow || !isTreeDropAllowed(source, targetRow, nearest.side, session.rows, canDropTreeRow)) {
        return null;
      }

      return { rowId, side: nearest.side };
    }

    const rows = viewport.querySelectorAll<HTMLTableRowElement>("tr[data-row-id]:not([data-pinned-row])");
    const nearest = pointerDropEdge(rows, element => element.getBoundingClientRect(), y);

    if (!nearest) {
      return null;
    }

    const { rowId } = nearest.row.dataset;
    const row = rowId === undefined ? undefined : session.rowsById.get(rowId);

    if (rowId === undefined || !row || resolveToIndex(row, nearest.side) === null) {
      return null;
    }

    return { rowId, side: nearest.side };
  };

  const onDragMove = useEventCallback((event: DragMoveEvent) => {
    const session = snapshot.current;

    if (session?.via !== "pointer") {
      return;
    }

    const position = event.operation.position.current;
    ghostPosition.current = position;

    if (ghostRef.current) {
      ghostRef.current.style.transform = ghostTransform(position, ghostOrigin.current);
    }

    setTarget(pointerTarget(position.y));
  });

  const onDragEnd = useEventCallback((event: DragEndEvent) => {
    if (snapshot.current?.via !== "pointer") {
      return;
    }

    finish(event.canceled);
  });

  /* ---- keyboard channel (index stepping) ---- */

  const step = (session: DragSnapshot<TData>, candidate: number) => {
    const last = session.rows.length - 1;
    const toPosition = Math.max(0, Math.min(last, candidate));

    if (toPosition === session.fromPosition || toPosition === session.toPosition) {
      return;
    }

    // Map the landing place back to the row that shows the indicator: landing below the source
    // means "after that row" (every row in between has shifted one up), above means "before".
    const row = session.rows[toPosition];

    if (!row) {
      return;
    }

    session.toPosition = toPosition;
    setTarget({ rowId: row.id, side: toPosition > session.fromPosition ? "after" : "before" });
    scrollToRow(row.id);
  };

  const stepTree = (session: DragSnapshot<TData>, nextIndex: number) => {
    if (session.treeStops.length === 0) {
      return;
    }

    const clamped = Math.max(0, Math.min(session.treeStops.length - 1, nextIndex));

    if (clamped === session.stopIndex) {
      return;
    }

    const stop = session.treeStops[clamped];

    if (!stop) {
      return;
    }

    session.stopIndex = clamped;
    setTarget(stop);

    if (stop.rowId === null) {
      if (viewportRef.current) {
        viewportRef.current.scrollTop = 0;
      }
    } else {
      scrollToRow(stop.rowId);
    }
  };

  const lift = useEventCallback((rowId: string) => {
    if (snapshot.current) {
      return;
    }

    // dnd-kit's sensor keeps a pointer drag's Escape (`drag-preset.ts`); a lift by the keys keeps
    // its own.
    if (begin("keyboard", rowId)) {
      releaseEscape.current = keepEscapeForDrag(() => finish(true));
    }
  });

  const move = useEventCallback((delta: 1 | -1) => {
    const session = snapshot.current;

    if (session?.via !== "keyboard") {
      return;
    }

    if (session.mode === "tree") {
      if (session.stopIndex === -1) {
        const initialIndex = delta > 0 ? session.treeAnchorIndex : session.treeAnchorIndex - 1;

        if (initialIndex < 0 || initialIndex >= session.treeStops.length) {
          return;
        }

        stepTree(session, initialIndex);

        return;
      }

      stepTree(session, session.stopIndex + delta);

      return;
    }

    // Skip over the at-rest position — stepping back onto it would show nothing; Escape is how
    // a lift returns home.
    let candidate = session.toPosition + delta;

    if (candidate === session.fromPosition) {
      candidate += delta;
    }

    step(session, candidate);
  });

  const moveToEdge = useEventCallback((edge: "start" | "end") => {
    const session = snapshot.current;

    if (session?.via !== "keyboard") {
      return;
    }

    if (session.mode === "tree") {
      stepTree(session, edge === "start" ? 0 : session.treeStops.length - 1);

      return;
    }

    step(session, edge === "start" ? 0 : session.rows.length - 1);
  });

  const drop = useEventCallback(() => {
    if (snapshot.current?.via === "keyboard") {
      finish(false);
    }
  });

  const cancel = useEventCallback(() => {
    if (snapshot.current?.via === "keyboard") {
      finish(true);
    }
  });

  const keyboardActive = useEventCallback(
    (rowId: string) => snapshot.current?.via === "keyboard" && snapshot.current.sourceId === rowId
  );

  const attachGhost = useEventCallback((element: HTMLDivElement | null) => {
    ghostRef.current = element;

    if (!element) {
      return;
    }

    // Built once per lift: the ghost is a DOM snapshot of the whole source row — the source
    // table's shell around the cloned `<tr>`, under per-column pixel widths read from the live
    // cells (the width variables live on the ledger root and cannot reach the portal) — so a
    // pointer move stays a pure transform write and no live cell ever renders twice.
    const session = snapshot.current;
    const source = session
      ? viewportRef.current?.querySelector<HTMLTableRowElement>(
          `tr[data-row-id="${CSS.escape(session.sourceId)}"]`
        )
      : null;
    const sourceTable = source?.closest("table");

    if (source && sourceTable) {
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

      // Anchored to where the row was lifted from, so the ghost reads as the row itself
      // coming off the table under the pointer's grab point.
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
        element.style.setProperty(
          "--ledger-row-height",
          rowRect.height > 0 ? `${rowRect.height}px` : explicitRowHeight
        );
      }

      ghostOrigin.current = {
        x: rowRect.left - ghostPosition.current.x,
        y: rowRect.top - ghostPosition.current.y
      };
    }

    // Positioned before its first paint — a ghost that mounts at the portal origin and then
    // jumps to the pointer is exactly the drift the imperative transform exists to avoid.
    element.style.transform = ghostTransform(ghostPosition.current, ghostOrigin.current);
  });

  // Stable — every handler is an event callback — so the render context carrying it holds.
  const keyboard = useMemo<RowReorderKeyboard>(
    () => {
      return {
        active: keyboardActive,
        cancel,
        drop,
        lift,
        move,
        moveToEdge
      };
    },
    [keyboardActive, cancel, drop, lift, move, moveToEdge]
  );

  return {
    source,
    target,
    providerProps: {
      onDragEnd,
      onDragMove,
      onDragStart
    },
    keyboard,
    ghostActive,
    attachGhost
  };
}

/**
 * The drop edge a pointer at `y` indicates, scanned top to bottom over the rendered rows: above
 * every row reads "before" the first, inside a row splits at its midline, the gap between two
 * rows belongs to the row above, and below every row reads "after" the last. Zero-height rows
 * never claim the pointer. Pure over `measure` — the session feeds it live rects, and reads
 * lazily so the scan still stops at the row under the pointer.
 */
export function pointerDropEdge<T>(
  rows: Iterable<T>,
  measure: (row: T) => { top: number; bottom: number },
  y: number
): { row: T; side: "before" | "after" } | null {
  let nearest: { row: T; side: "before" | "after" } | null = null;

  for (const row of rows) {
    const { top, bottom } = measure(row);

    if (bottom <= top) {
      continue;
    }

    if (y < top) {
      nearest ??= { row, side: "before" };

      break;
    }

    nearest = { row, side: y < (top + bottom) / 2 ? "before" : "after" };

    if (y <= bottom) {
      break;
    }
  }

  return nearest;
}

function ghostTransform(
  { x, y }: { x: number; y: number },
  origin: { x: number; y: number }
): string {
  return `translate(${Math.round(x + origin.x)}px, ${Math.round(y + origin.y)}px)`;
}

/**
 * Mounts the pointer channel around the table when the gate is on: dnd-kit's provider (context
 * for the handles' draggables), the session's handlers, and the overlay. Renders no DOM of its
 * own, so the table markup is byte-identical either way.
 */
export function RowReorderScope({ session, children }: { session: RowReorderSession | null; children: ReactNode }) {
  if (!session) {
    return children;
  }

  return (
    <DragDropProvider plugins={ROW_DRAG_PLUGINS} sensors={POINTER_DRAG_SENSORS} {...session.providerProps}>
      {children}
      <RowReorderOverlay session={session} />
    </DragDropProvider>
  );
}

/**
 * The pointer ghost, portaled out of the ARIA table (a `role="table"` may only own rows; a
 * fixed-position ghost inside the scroller would clip and shear under sticky transforms). The
 * ghost's content is the row snapshot `attachGhost` clones in, and it is `aria-hidden`: the
 * table's live region already narrates the drag.
 */
function RowReorderOverlay({ session }: { session: RowReorderSession }) {
  const { getStyles } = useDataTableContext();

  if (!session.ghostActive) {
    return null;
  }

  return (
    <Portal>
      <div ref={session.attachGhost} aria-hidden {...getStyles("rowDragOverlay")} />
    </Portal>
  );
}

/**
 * The spoken name of the row a handle is drawn in (`row-name.ts`), handed down by the row.
 */
export const RowNameContext = createContext<string | undefined>(undefined);
RowNameContext.displayName = "@coldsmirk/ledger-mantine/RowNameContext";

/**
 * The keys a lifted row's handle answers beside `Space`/`Enter`; an idle handle leaves them to
 * the page. `Tab` drops, as it drops a column panel's grip (dnd-kit's keyboard sensor), and the
 * focus stays on the handle; `Escape` is the lift's before the handle hears it (`drag-escape.ts`).
 */
const LIFTED_KEYS = new Map<string, (keyboard: RowReorderKeyboard) => void>([
  ["ArrowUp", keyboard => keyboard.move(-1)],
  ["ArrowDown", keyboard => keyboard.move(1)],
  ["Home", keyboard => keyboard.moveToEdge("start")],
  ["End", keyboard => keyboard.moveToEdge("end")],
  ["Tab", keyboard => keyboard.drop()]
]);

/**
 * The keyboard channel on one handle: `Space`/`Enter` lifts the row or drops it, and while it is
 * lifted the arrows, `Home`/`End` and `Tab` move or drop it.
 */
function keyOnHandle(event: KeyboardEvent, keyboard: RowReorderKeyboard, rowId: string, lifted: boolean): void {
  const act = event.key === " " || event.key === "Enter"
    ? lifted ? keyboard.drop : () => keyboard.lift(rowId)
    : lifted ? LIFTED_KEYS.get(event.key) : undefined;

  if (!act) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  act(keyboard);
}

/**
 * The injected handle cell. The pointer half hands the button to dnd-kit as the draggable;
 * the keyboard half drives the session's index stepping directly. Disabled — visually and for
 * both channels — while something else controls the visible order, with the tooltip saying
 * why (docs/rows.md#row-ordering); orderable grips carry no tooltip.
 */
export function RowDragCell<TData extends RowData>({ row, table }: { row: Row<TData>; table: TableInstance<TData> }) {
  const {
    labels,
    icons,
    rowReorderKeyboard,
    rowReorderInstructionsId,
    size
  } = useDataTableContext();
  const rowOrdering = table.options.meta?.ledger?.rowOrdering;
  const orderable = rowOrdering?.orderable === true;
  const rowName = use(RowNameContext);

  // A pinned row's order is pinning state, not data order (docs/rows.md#row-ordering): it cannot
  // be lifted and is never a drop target, so it carries no handle at all. Gated on the switch,
  // not the state alone — with `enableRowPinning` off the zones never split, and a leftover
  // `rowPinning` value renders as an ordinary, draggable center row. Per-row predicates reject
  // immovable rows (e.g., locked nodes or inline placeholder rows) the same way.
  const pinned = table.options.enableRowPinning === true && row.getIsPinned() !== false;
  const unavailable = pinned || rowOrdering?.canDragRow(row) === false;

  // No Feedback plugin runs (ROW_DRAG_PLUGINS): the handle stays put and the session's own
  // row ghost is the drag's visual. An orderable grip bears no tooltip — one would stand under
  // the pointer about to drag — and is named for assistive technology instead.
  const { ref } = useDraggable({
    id: row.id,
    disabled: !orderable || unavailable
  });

  if (unavailable) {
    return null;
  }

  const lifted = rowReorderKeyboard?.active(row.id) === true;
  const activeRow = table.options.meta?.ledger?.activeRow;
  // With a current row the body is the table's one Tab stop, and a row's handle is reached within
  // that row (WAI-ARIA APG, grid: one Tab stop for the composite): Tab would otherwise cross a
  // handle in every row. Without one, each handle is its own stop — nothing else reaches it.
  const tabStop = activeRow?.enabled !== true || activeRow.id === row.id;

  const handleButton = (
    <ActionIcon
      ref={ref}
      aria-describedby={orderable ? rowReorderInstructionsId : undefined}
      aria-disabled={!orderable || undefined}
      aria-label={rowName === undefined ? undefined : labels.reorderItem(rowName)}
      aria-pressed={lifted || undefined}
      aria-roledescription={labels.dragRoleDescription}
      color="gray"
      size={SIZES[size].action}
      // Inline: Mantine's button ships an unlayered `cursor: pointer`, which beats any cursor
      // the stylesheet's layer could give the handle (docs/styling.md).
      style={{ cursor: orderable ? "grab" : "default" }}
      tabIndex={tabStop ? undefined : -1}
      variant="subtle"
      onBlur={() => {
        // A keyboard lift is bound to the handle that owns the keys — focus leaving it would
        // strand a session nothing can reach.
        if (lifted) {
          rowReorderKeyboard?.cancel();
        }
      }}
      onFocus={() => {
        // A handle focused by the pointer makes its row current, as a press on the row does.
        if (activeRow?.enabled === true && activeRow.id !== row.id && activeRow.canActivate(row)) {
          activeRow.set(row.id);
        }
      }}
      onKeyDown={event => {
        if (rowReorderKeyboard && orderable) {
          keyOnHandle(event, rowReorderKeyboard, row.id, lifted);
        }
      }}
    >
      <icons.reorderRow size={SIZES[size].glyph} />
    </ActionIcon>
  );

  if (orderable) {
    return handleButton;
  }

  return (
    <Tooltip label={labels.rowOrderingUnavailable} openDelay={500}>
      {handleButton}
    </Tooltip>
  );
}
