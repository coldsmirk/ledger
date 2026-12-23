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
import type { ReactNode, RefObject } from "react";

import type { DataTableLabels } from "./labels";
import type { RowDragGhost } from "./row-drag-ghost";
import type { RowDragNarration } from "./row-drag-narration";
import type { RowReorderTarget } from "./row-order";
import type { DataTableRowReorder, DataTableTreeRowDrop, Row } from "./types";

import { DragDropProvider } from "@dnd-kit/react";
import { Portal } from "@mantine/core";
import { useEffect, useMemo, useRef, useState } from "react";

import { useDataTableContext } from "./context";
import { keepEscapeForDrag } from "./drag-escape";
import { holdPageForDrag } from "./drag-page-hold";
import { POINTER_DRAG_SENSORS, ROW_DRAG_PLUGINS } from "./drag-preset";
import { ownElements } from "./own-elements";
import { landingIndex } from "./reorder-landing";
import { useRowDragGhost } from "./row-drag-ghost";
import { narrateRowDrag } from "./row-drag-narration";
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

/**
 * The row of `rowId` lifted from the rows on screen: the session's snapshot, or `null` where the
 * row is not among them.
 */
function liftRow<TData extends RowData>(via: RowReorderChannel, rowId: string, input: RowReorderInput<TData>): DragSnapshot<TData> | null {
  const { mode } = input;
  const rows = input.getCenterRows();
  const row = rows.find(candidate => candidate.id === rowId);

  if (!row) {
    return null;
  }

  const treeKeyboard = mode === "tree" && via === "keyboard"
    ? buildTreeKeyboardStops(rows, row, {
        siblingOrdering: input.enableTreeSiblingOrdering,
        includeRoot: input.enableTreeRootDrop,
        canDropTreeRow: input.canDropTreeRow
      })
    : { stops: [], anchorIndex: 0 };
  const fromPosition = rows.indexOf(row);

  return {
    via,
    mode,
    sourceId: rowId,
    fromIndex: row.index,
    fromPosition,
    toPosition: fromPosition,
    narration: narrateRowDrag({
      mode,
      labels: input.labels,
      announce: input.announce,
      row,
      rows,
      nameRow: input.nameRow
    }),
    treeStops: treeKeyboard.stops,
    treeAnchorIndex: treeKeyboard.anchorIndex,
    stopIndex: -1,
    rows,
    rowsById: new Map(rows.map(candidate => [candidate.id, candidate]))
  };
}

/**
 * The index in `data` the moved row lands at once dropped `side` of the target. `null` when the
 * move would change nothing.
 */
function resolveToIndex<TData extends RowData>(session: DragSnapshot<TData>, targetRow: Row<TData>, side: "before" | "after"): number | null {
  const toIndex = landingIndex(session.fromIndex, targetRow.index, side);

  return toIndex === session.fromIndex ? null : toIndex;
}

/**
 * Hands a finished drag's move to the application: `onTreeRowDrop` in a tree, `onRowReorder`
 * where the flat move changes the order.
 */
function commitDrop<TData extends RowData>(session: DragSnapshot<TData>, finalTarget: RowReorderTarget, input: RowReorderInput<TData>): void {
  const row = session.rowsById.get(session.sourceId);

  if (!row) {
    return;
  }

  if (session.mode === "tree") {
    const targetRow = finalTarget.rowId === null ? null : session.rowsById.get(finalTarget.rowId) ?? null;

    if (finalTarget.rowId === null || targetRow !== null) {
      input.onTreeRowDrop?.({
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
  const toIndex = targetRow ? resolveToIndex(session, targetRow, finalTarget.side) : null;

  if (toIndex !== null) {
    input.onRowReorder?.({
      row,
      fromIndex: session.fromIndex,
      toIndex
    });
  }
}

/**
 * The session both channels drive: the lifted row, where it would land, and the drag's end.
 */
interface DragCore<TData extends RowData> {
  snapshot: RefObject<DragSnapshot<TData> | null>;
  source: RowReorderSource | null;
  target: RowReorderTarget | null;
  begin: (via: RowReorderChannel, rowId: string) => DragSnapshot<TData> | null;
  setTarget: (next: RowReorderTarget | null) => void;
  finish: (canceled: boolean) => void;
  /**
   * Keeps what a channel took for its drag — the page held still, the Escape kept — until the
   * drag finishes or the table goes.
   */
  holdUntilFinished: (release: () => void) => void;
}

/**
 * Lets go of everything a drag held, in the order it was taken.
 */
function releaseHeld(releases: RefObject<Array<() => void>>): void {
  const held = releases.current;
  releases.current = [];

  for (const release of held) {
    release();
  }
}

function useDragCore<TData extends RowData>(input: RowReorderInput<TData>): DragCore<TData> {
  const [source, setSource] = useState<RowReorderSource | null>(null);
  const [target, setTargetState] = useState<RowReorderTarget | null>(null);
  const snapshot = useRef<DragSnapshot<TData> | null>(null);
  const targetRef = useRef<RowReorderTarget | null>(null);
  const releases = useRef<Array<() => void>>([]);

  useEffect(() => () => releaseHeld(releases), []);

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
    const session = liftRow(via, rowId, input);

    if (session) {
      snapshot.current = session;
      setSource({ rowId, via });
      session.narration.lifted();
    }

    return session;
  };

  const finish = (canceled: boolean) => {
    const session = snapshot.current;
    const finalTarget = targetRef.current;

    releaseHeld(releases);

    if (session && !canceled) {
      if (finalTarget) {
        commitDrop(session, finalTarget, input);
      }

      session.narration.dropped();
    } else if (session) {
      session.narration.canceled();
    }

    snapshot.current = null;
    targetRef.current = null;
    setSource(null);
    setTargetState(null);
  };

  const holdUntilFinished = (held: () => void) => {
    releases.current.push(held);
  };

  return {
    begin,
    finish,
    holdUntilFinished,
    setTarget,
    snapshot,
    source,
    target
  };
}

/**
 * Where a pointer at `y` would drop a tree row: on the top-level drop zone where one stands, else
 * beside or inside the rendered row nearest it — wherever the tree's rules let the row land.
 */
function treePointerTarget<TData extends RowData>(
  session: DragSnapshot<TData>,
  rows: readonly HTMLTableRowElement[],
  y: number,
  input: RowReorderInput<TData>
): RowReorderTarget | null {
  const source = session.rowsById.get(session.sourceId);

  if (!source) {
    return null;
  }

  const rootZone = input.enableTreeRootDrop ? input.rootDropZoneRef.current : null;

  if (rootZone) {
    const rect = rootZone.getBoundingClientRect();

    if (rect.bottom > rect.top && y <= rect.bottom) {
      return isTreeDropAllowed(source, null, "inside", session.rows, input.canDropTreeRow)
        ? { rowId: null, side: "inside" }
        : null;
    }
  }

  const nearest = pointerTreeDropTarget(rows, element => element.getBoundingClientRect(), y, input.enableTreeSiblingOrdering);

  if (!nearest) {
    return null;
  }

  const { rowId } = nearest.row.dataset;
  const targetRow = rowId === undefined ? undefined : session.rowsById.get(rowId);

  if (rowId === undefined || !targetRow || !isTreeDropAllowed(source, targetRow, nearest.side, session.rows, input.canDropTreeRow)) {
    return null;
  }

  return { rowId, side: nearest.side };
}

/**
 * Where a pointer at `y` would drop a flat row: the nearest rendered row's edge, where landing
 * there changes the order.
 */
function flatPointerTarget<TData extends RowData>(session: DragSnapshot<TData>, rows: readonly HTMLTableRowElement[], y: number): RowReorderTarget | null {
  const nearest = pointerDropEdge(rows, element => element.getBoundingClientRect(), y);

  if (!nearest) {
    return null;
  }

  const { rowId } = nearest.row.dataset;
  const row = rowId === undefined ? undefined : session.rowsById.get(rowId);

  if (rowId === undefined || !row || resolveToIndex(session, row, nearest.side) === null) {
    return null;
  }

  return { rowId, side: nearest.side };
}

/**
 * The pointer channel: dnd-kit's drag of a handle, its ghost, and the drop target under it.
 */
function usePointerChannel<TData extends RowData>(core: DragCore<TData>, ghost: RowDragGhost, input: RowReorderInput<TData>): RowReorderSession["providerProps"] {
  const { snapshot } = core;

  const onDragStart = useEventCallback((event: DragStartEvent) => {
    const id = event.operation.source?.id;

    // dnd-kit starts a drag only once the press has moved past the house threshold, so a plain
    // click lifts nothing and says nothing.
    if (typeof id !== "string" || snapshot.current || !core.begin("pointer", id)) {
      return;
    }

    core.holdUntilFinished(holdPageForDrag());
    ghost.follow(event.operation.position.current);
  });

  /**
   * The rendered center rows, read where they are drawn: virtualization renders a window, and
   * the rows that exist are exactly the ones a pointer can be over. Pinned rows are sticky
   * overlays of the same scroller, so a pointer inside their bands must not read as "over the
   * row beneath" — they bound the scan instead of joining it.
   */
  const pointerTarget = (session: DragSnapshot<TData>, y: number): RowReorderTarget | null => {
    const viewport = input.viewportRef.current;

    if (!viewport) {
      return null;
    }

    const rows = ownElements<HTMLTableRowElement>(viewport, "tr[data-row-id]:not([data-pinned-row])");

    return session.mode === "tree" ? treePointerTarget(session, rows, y, input) : flatPointerTarget(session, rows, y);
  };

  const onDragMove = useEventCallback((event: DragMoveEvent) => {
    const session = snapshot.current;

    if (session?.via !== "pointer") {
      return;
    }

    const position = event.operation.position.current;
    ghost.follow(position);
    core.setTarget(pointerTarget(session, position.y));
  });

  const onDragEnd = useEventCallback((event: DragEndEvent) => {
    if (snapshot.current?.via === "pointer") {
      core.finish(event.canceled);
    }
  });

  return {
    onDragEnd,
    onDragMove,
    onDragStart
  };
}

/**
 * Where the keyboard steps a flat row to from `candidate`, clamped to the rows: the row showing
 * the indicator — landing below the source means "after that row" (every row in between has
 * shifted one up), above means "before" — or `null` where the step goes nowhere new.
 */
function flatStop<TData extends RowData>(session: DragSnapshot<TData>, candidate: number): { position: number; target: RowReorderTarget } | null {
  const position = Math.max(0, Math.min(session.rows.length - 1, candidate));
  const row = session.rows[position];

  if (position === session.fromPosition || position === session.toPosition || !row) {
    return null;
  }

  return { position, target: { rowId: row.id, side: position > session.fromPosition ? "after" : "before" } };
}

/**
 * The tree's keyboard stop at `index`, clamped to the stops, or `null` where the step goes nowhere
 * new.
 */
function treeStop<TData extends RowData>(session: DragSnapshot<TData>, index: number): { index: number; target: RowReorderTarget } | null {
  const clamped = Math.max(0, Math.min(session.treeStops.length - 1, index));
  const target = session.treeStops[clamped];

  return clamped === session.stopIndex || !target ? null : { index: clamped, target };
}

/**
 * The tree stop one key press moves to: the first one beyond the lifted row on that side, then
 * one stop at a time.
 */
function nextTreeIndex<TData extends RowData>(session: DragSnapshot<TData>, delta: 1 | -1): number | null {
  if (session.stopIndex !== -1) {
    return session.stopIndex + delta;
  }

  const initialIndex = delta > 0 ? session.treeAnchorIndex : session.treeAnchorIndex - 1;

  return initialIndex < 0 || initialIndex >= session.treeStops.length ? null : initialIndex;
}

/**
 * The keyboard channel: a handle's keys stepping the insertion point through exact positions.
 */
function useKeyboardChannel<TData extends RowData>(core: DragCore<TData>, input: RowReorderInput<TData>): RowReorderKeyboard {
  const { snapshot } = core;

  const showTarget = (target: RowReorderTarget) => {
    core.setTarget(target);

    if (target.rowId !== null) {
      input.scrollToRow(target.rowId);
    } else if (input.viewportRef.current) {
      input.viewportRef.current.scrollTop = 0;
    }
  };

  const stepFlat = (session: DragSnapshot<TData>, candidate: number) => {
    const stop = flatStop(session, candidate);

    if (stop) {
      session.toPosition = stop.position;
      showTarget(stop.target);
    }
  };

  const stepTree = (session: DragSnapshot<TData>, index: number | null) => {
    const stop = index === null ? null : treeStop(session, index);

    if (stop) {
      session.stopIndex = stop.index;
      showTarget(stop.target);
    }
  };

  const keyboardSession = () => snapshot.current?.via === "keyboard" ? snapshot.current : null;

  const lift = useEventCallback((rowId: string) => {
    // dnd-kit's sensor keeps a pointer drag's Escape (`drag-preset.ts`); a lift by the keys keeps
    // its own.
    if (!snapshot.current && core.begin("keyboard", rowId)) {
      core.holdUntilFinished(keepEscapeForDrag(() => core.finish(true)));
    }
  });

  const move = useEventCallback((delta: 1 | -1) => {
    const session = keyboardSession();

    if (session?.mode === "tree") {
      stepTree(session, nextTreeIndex(session, delta));
    } else if (session) {
      // Skip over the at-rest position — stepping back onto it would show nothing; Escape is how
      // a lift returns home.
      const candidate = session.toPosition + delta;

      stepFlat(session, candidate === session.fromPosition ? candidate + delta : candidate);
    }
  });

  const moveToEdge = useEventCallback((edge: "start" | "end") => {
    const session = keyboardSession();

    if (session?.mode === "tree") {
      stepTree(session, edge === "start" ? 0 : session.treeStops.length - 1);
    } else if (session) {
      stepFlat(session, edge === "start" ? 0 : session.rows.length - 1);
    }
  });

  const drop = useEventCallback(() => {
    if (keyboardSession()) {
      core.finish(false);
    }
  });
  const cancel = useEventCallback(() => {
    if (keyboardSession()) {
      core.finish(true);
    }
  });
  const active = useEventCallback((rowId: string) => keyboardSession()?.sourceId === rowId);

  // Stable — every handler is an event callback — so the render context carrying it holds.
  return useMemo(() => {
    return {
      active,
      cancel,
      drop,
      lift,
      move,
      moveToEdge
    };
  }, [active, cancel, drop, lift, move, moveToEdge]);
}

export function useRowReorder<TData extends RowData>(input: RowReorderInput<TData>): RowReorderSession {
  const core = useDragCore(input);
  const ghost = useRowDragGhost(input.viewportRef, () => core.snapshot.current?.sourceId);
  const providerProps = usePointerChannel(core, ghost, input);
  const keyboard = useKeyboardChannel(core, input);

  return {
    source: core.source,
    target: core.target,
    providerProps,
    keyboard,
    // A pointer lift carries a ghost away; a keyboard lift leaves the row as all there is to read.
    ghostActive: core.source?.via === "pointer",
    attachGhost: ghost.attach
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
