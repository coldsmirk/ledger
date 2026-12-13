import type { LedgerCellEditor } from "./ledger-meta";
import type { DataTableEditingCell } from "./types";
import type { CommittedTable } from "./use-committed-table";

/**
 * The cell-mode editing session's state (docs/architecture.md — "Editing sessions live in the
 * controller, not in the editors"): the cell it is on, what it holds, the write it has out and the
 * editors showing it, with the boundaries every session opens and ends at. An editor is unmounted
 * by a hidden column or a virtual scroll at any moment, and a session is not.
 */
import { useLayoutEffect, useState } from "react";

import { useEventCallback } from "./utils";

export interface CellStore {
  rowId: string | null;
  columnId: string | null;
  /**
   * The pending value; null while the session holds nothing the application has not seen.
   */
  draft: { value: unknown } | null;
  /**
   * What this session wrote, against what the data read when it went out. While it stands it is
   * what the cell holds; `reconcileSession` retires it for good once the data moves past it.
   */
  written: { value: unknown; source: unknown } | null;
  error: string | null;
  /**
   * The session has sent, or discarded, what it holds. A new value reopens it.
   */
  settled: boolean;
  /**
   * Eligibility was lost during this session. It latches: a gate that reopens before an in-flight
   * write settles is the *next* session's eligibility, not a reprieve for this one.
   */
  gateLost: boolean;
  /**
   * The automatic reconciliation has already answered this session's gate closing.
   */
  reconciled: boolean;
  /**
   * The write currently out, and whether the data has moved since it left. A record is only true
   * while the data has not moved past it, and the moving can happen *during* the request —
   * including out and back again, which comparing at settle time could never see.
   */
  writing: { source: unknown; moved: boolean } | null;
}

function closedStore(): CellStore {
  return {
    columnId: null,
    draft: null,
    error: null,
    gateLost: false,
    reconciled: false,
    rowId: null,
    settled: false,
    writing: null,
    written: null
  };
}

/**
 * The commit an editor's departure armed, with the session and cell whose departure armed it.
 */
export interface ArmedUnmountCommit {
  session: number;
  target: DataTableEditingCell;
  timer: ReturnType<typeof setTimeout> | null;
}

/**
 * One table's cell session, for as long as the table lives: one object, whose fields the
 * session's commands and effects write and nothing renders from directly.
 */
export interface CellSession {
  store: CellStore;
  /**
   * One session, one token: a settled request may only act on the session that issued it.
   */
  token: number;
  inFlight: { promise: Promise<boolean>; session: number } | null;
  pending: boolean;
  /**
   * The editors on screen, each with the cell it belongs to — see `register`.
   */
  editors: Map<LedgerCellEditor, DataTableEditingCell>;
  /**
   * The cell that actually reached the screen — see `useCellSession`.
   */
  rendered: DataTableEditingCell | null;
  unmountCommit: ArmedUnmountCommit | null;
  /**
   * Only the latest navigation request may win after an async commit settles.
   */
  navigation: number;
  /**
   * Asks for the session to close. Deliberately not a navigation request: a commit closing the
   * cell it just wrote is the very thing a `start` waiting on that commit is waiting *for*, and
   * cancelling the move it is about to make would strand it. Only explicit navigation — another
   * `start`, or a `stop` — invalidates a pending one.
   */
  requestClose: () => void;
  /**
   * Bumped whenever a session starts or ends without the slice moving — a gate shutting under a
   * controlled application that declines to close it, or an explicit start on the cell already
   * named. Whether an editor may be on screen is part of the render output, so a change in it has
   * to be a change in state; a field would leave the last render standing.
   */
  bumpEpoch: () => void;
}

/**
 * The session, and the epoch its `active` answers are keyed to. Reconciled with the cell that
 * actually reached the screen in a layout effect, never during render: React may throw a tree
 * away, and a session opened for a cell nobody saw would take the commits meant for the one on
 * screen.
 */
export function useCellSession(
  editingCell: DataTableEditingCell | null,
  setEditingCell: (cell: DataTableEditingCell | null) => void
): { session: CellSession; epoch: number } {
  const [epoch, setEpoch] = useState(0);
  const requestClose = useEventCallback(() => setEditingCell(null));
  const [session] = useState<CellSession>(() => {
    return {
      bumpEpoch: () => setEpoch(token => token + 1),
      editors: new Map(),
      inFlight: null,
      navigation: 0,
      pending: false,
      rendered: editingCell,
      requestClose,
      store: closedStore(),
      token: 0,
      unmountCommit: null
    };
  });

  useLayoutEffect(() => {
    session.rendered = editingCell;

    const owner = session.store;
    const moved = owner.rowId !== (editingCell?.rowId ?? null) || owner.columnId !== (editingCell?.columnId ?? null);

    // Judged against what the store holds, not against a mirror of the prop: a table that renders
    // with `editingCell` already set has a session to open on its very first pass, and comparing
    // mirrors would call that "unmoved" and never key the store at all.
    if (moved) {
      beginSession(session, editingCell);
    }
  });

  return { epoch, session };
}

export function disarmUnmountCommit(session: CellSession): void {
  const armed = session.unmountCommit;

  if (armed === null) {
    return;
  }

  session.unmountCommit = null;

  if (armed.timer !== null) {
    clearTimeout(armed.timer);
  }
}

/**
 * Ends whatever session the store holds and opens the one for `target`, or none. Every session
 * boundary goes through here — the render one, and the in-place restart in `start` — so that a
 * session ends whole: a boundary that disowned only some of what the last one held would leave
 * the rest of it speaking for its successor. A departure that has not fired yet belongs to the
 * session ending here, and a write still out belongs to nobody: its settlement finds a token that
 * no longer matches and touches nothing, so the flag it would have cleared has to be cleared now
 * or the next session opens permanently pending.
 */
export function beginSession(session: CellSession, target: DataTableEditingCell | null): void {
  disarmUnmountCommit(session);
  session.token += 1;
  session.inFlight = null;
  session.pending = false;
  session.store = target === null
    ? closedStore()
    : {
        ...closedStore(),
        columnId: target.columnId,
        rowId: target.rowId
      };
}

export function redrawEditors(session: CellSession): void {
  for (const editor of session.editors.keys()) {
    editor.redraw();
  }
}

/**
 * How many editors for `target` are on screen right now.
 */
export function mountedFor(session: CellSession, target: DataTableEditingCell): number {
  let count = 0;

  for (const owner of session.editors.values()) {
    if (owner.rowId === target.rowId && owner.columnId === target.columnId) {
      count += 1;
    }
  }

  return count;
}

export function isSessionCell(session: CellSession, rowId: string, columnId: string): boolean {
  return session.store.rowId === rowId && session.store.columnId === columnId;
}

/**
 * What the cell holds as far as the application is concerned: the value this session wrote while
 * the data has not moved past it, otherwise the data itself.
 */
export function settledValue(session: CellSession, source: unknown): unknown {
  const record = session.store.written;

  return record && Object.is(record.source, source) ? record.value : source;
}

export function showError(session: CellSession, message: string | null): void {
  session.store.error = message;
  redrawEditors(session);
}

export function showPending(session: CellSession, pending: boolean): void {
  session.pending = pending;
  redrawEditors(session);
}

/**
 * Drops what the session holds, as sent or as abandoned: a new value reopens it.
 */
export function discardDraft(session: CellSession): void {
  session.store.draft = null;
  session.store.error = null;
  session.store.settled = true;
}

/**
 * Latches the session's loss of eligibility: it is cancelled, and a gate that reopens is the next
 * session's.
 */
export function markGateLost(session: CellSession): void {
  if (session.store.gateLost) {
    return;
  }

  session.store.gateLost = true;
  session.bumpEpoch();
}

/**
 * Ends a session whose eligibility is gone. Idempotent per session, which is what makes the
 * automatic path safe to reach from the effect, from a settling write, and from an editor
 * leaving the screen because the gate took it away — an application that ignores the close
 * would otherwise be asked once for each. A command is never this: an Escape, a `stopEditing`,
 * or a `startEditing` that has to leave this cell first is always a fresh request, because an
 * owner that declined the last one still has the cell on screen. Reported back, so that a
 * command finding the session already reconciled can ask again itself.
 */
export function closeLostSession(session: CellSession): boolean {
  if (session.store.reconciled) {
    return false;
  }

  session.store.reconciled = true;
  discardDraft(session);
  redrawEditors(session);
  session.requestClose();

  return true;
}

/**
 * Reconciles the session with the table. Losing eligibility mid-session cancels it, and the loss
 * latches: reopening the gate is the next session's eligibility. Automatic reconciliation is
 * idempotent per session — an explicit Escape or `stopEditing` is always a fresh request, because
 * an application that ignored the last one has to be asked again. It also retires the write record
 * once the data moves past it, permanently, so data returning to what the write departed from
 * cannot resurrect it.
 */
export function reconcileSession(session: CellSession, committed: CommittedTable): void {
  const { store } = session;
  const { rowId, columnId } = store;

  if (rowId === null || columnId === null) {
    return;
  }

  // The table-level gate is answered first, and without a row: a session whose row has not
  // arrived still loses its gate when editing is switched off or the mode's commit handler is
  // taken away, and must not be found waiting when either comes back.
  if (committed.tableGate()) {
    if (committed.row(rowId) === null) {
      // The row is not in the table: a target that has not arrived, or one the data no longer
      // holds. Neither is an application closing a gate, so the session waits for it.
      return;
    }

    const source = committed.value(rowId, columnId);

    if (store.written && !Object.is(store.written.source, source)) {
      store.written = null;
      redrawEditors(session);
    }

    // The same watch, for the write still out: it has no record to retire yet, so the movement
    // has to be remembered until it does.
    if (store.writing && !Object.is(store.writing.source, source)) {
      store.writing.moved = true;
    }

    if (committed.canEdit(rowId, columnId)) {
      return;
    }
  }

  markGateLost(session);

  // The in-flight write passed the gate before it shut; its settlement completes the cancel.
  if (!session.pending) {
    closeLostSession(session);
  }
}
