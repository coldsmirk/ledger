import type { RowData } from "@tanstack/react-table";

import type { ArmedUnmountCommit, CellSession } from "./cell-session";
import type { LedgerCellEditor } from "./ledger-meta";
import type { DataTableEditCommit, DataTableEditingCell } from "./types";
import type { CommittedTable } from "./use-committed-table";

/**
 * The cell-mode editing controller: the commands, the commit and the editor registry over one
 * cell session (`cell-session.ts`). A mounted editor is a view of the session plus a keyboard
 * surface.
 */
import { useCallback, useEffect, useMemo } from "react";

import {
  beginSession,
  closeLostSession,
  disarmUnmountCommit,
  discardDraft,
  isSessionCell,
  markGateLost,
  mountedFor,
  reconcileSession,
  redrawEditors,
  settledValue,
  showError,
  showPending,
  useCellSession
} from "./cell-session";
import { editErrorMessage, validationError } from "./edit-meta";
import { isPromiseLike, useEventCallback } from "./utils";

export interface UseCellEditingInput<TData extends RowData> {
  editingCell: DataTableEditingCell | null;
  setEditingCell: (cell: DataTableEditingCell | null) => void;
  /**
   * Rows, definitions and the gate as the render that reached the screen left them. Everything a
   * commit decides with comes from here rather than from the cell's own table, which is the shared
   * core and carries whatever pass ran last (see `use-committed-table.ts`).
   */
  committed: CommittedTable;
  onEditCommit: ((change: DataTableEditCommit<TData>) => void | Promise<void>) | undefined;
}

export interface CellEditingSession {
  active: (rowId: string, columnId: string) => boolean;
  start: (cell: DataTableEditingCell) => void;
  stop: (options?: { commit?: boolean }) => void;
  clear: () => void;
  commit: () => boolean | Promise<boolean>;
  cancel: () => void;
  read: (rowId: string, columnId: string, source: unknown) => unknown;
  /**
   * Commits and moves to the row's next (or previous) editable cell — the row as the screen has
   * it. Answered here rather than by the editor, which would have to walk the shared core.
   */
  moveTo: (backwards: boolean) => void;
  firstEditable: (rowId: string, skipInstant: boolean) => string | null;
  write: (rowId: string, columnId: string, value: unknown) => void;
  pending: (rowId: string, columnId: string) => boolean;
  error: (rowId: string, columnId: string) => string | null;
  register: (rowId: string, columnId: string, editor: LedgerCellEditor) => () => void;
}

/**
 * A write the application answered with a promise, as the session that sent it holds it.
 */
interface CellWrite {
  rowId: string;
  columnId: string;
  source: unknown;
  value: unknown;
  token: number;
}

/**
 * Settles a write that landed. Answers whether the cell may close, or — where the cell left the
 * screen with a newer value — the commit of that value.
 */
function writeLanded(
  session: CellSession,
  write: CellWrite,
  stillEditable: () => boolean,
  commitAgain: () => boolean | Promise<boolean>
): boolean | Promise<boolean> {
  const { store } = session;
  const {
    rowId,
    columnId,
    source,
    value
  } = write;

  session.inFlight = null;
  // A custom editor is not disabled while the request is out, so the user can type straight
  // past it. What this write carried is what the next edit departs from; a value typed since
  // is one it never carried.
  const carried = !store.draft || Object.is(store.draft.value, value);
  // Unless the data moved while the request was out — then what the application holds is
  // its own, and this write has nothing left to be true about.
  store.written = store.writing?.moved === true ? null : { source, value };
  store.writing = null;
  store.settled = carried;

  if (carried) {
    store.draft = null;
  }

  showPending(session, false);

  // The gate may have shut while this write was out — and a gate that reopened before it
  // landed does not undo that. The write stands, but the session it belonged to is over, so
  // nothing waiting to move may do so on the strength of it.
  if (store.gateLost || !stillEditable()) {
    markGateLost(session);
    closeLostSession(session);

    return false;
  }

  if (!carried) {
    // Still on screen: the cell does not close, and whoever was waiting to leave it is told
    // it is not safe to. Gone from the screen: nobody can commit it by hand any more, and an
    // unmount commits rather than discards (docs/editing.md), so this write — which did
    // succeed — is followed by the one it outran. That successor carries the latest value,
    // so it settles `carried` and recurses no further.
    return mountedFor(session, { columnId, rowId }) > 0 ? false : commitAgain();
  }

  session.requestClose();

  return true;
}

function writeFailed(session: CellSession, message: string, stillEditable: () => boolean): false {
  session.inFlight = null;
  session.store.writing = null;
  showPending(session, false);
  showError(session, message);

  // A gate that shut while the request was out is answered now that it has landed.
  if (session.store.gateLost || !stillEditable()) {
    markGateLost(session);
    closeLostSession(session);
  }

  return false;
}

/**
 * The session's commit: the draft checked against the gate and `validate`, then handed to
 * `onEditCommit`, and — answered with a promise — held as the session's write until it settles.
 */
function useCellCommit<TData extends RowData>(
  session: CellSession,
  committed: CommittedTable,
  onEditCommit: UseCellEditingInput<TData>["onEditCommit"]
): () => boolean | Promise<boolean> {
  const commit = useEventCallback((): boolean | Promise<boolean> => {
    const { store } = session;
    const { rowId, columnId } = store;

    if (rowId === null || columnId === null) {
      return true;
    }

    if (session.inFlight && session.inFlight.session === session.token) {
      return session.inFlight.promise;
    }

    if (store.settled) {
      // Nothing new to send. Still a request to leave, though: an application that ignored the
      // first one keeps this session open, and asking again is how it is closed. A session the
      // gate cancelled was not finished, so nothing waiting to move may proceed on it.
      session.requestClose();

      return !store.gateLost;
    }

    const row = committed.row(rowId);

    if (!row) {
      // The row is not in the table — a target that has not arrived, or one the data no longer
      // holds. Nothing about that is a gate closing, so the session is not cancelled and nothing
      // it holds is discarded; but there is nothing to write either, and an explicit stop still
      // has to be able to close a session waiting on a row that never came.
      return settleUnwritten(session);
    }

    // Eligibility is re-read here, not trusted from when the session opened: `enableEditing` can
    // switch off, `meta.edit` can be removed, and `edit.enabled(row)` can turn false meanwhile.
    // Committing then would push a value through a gate the application has just shut — and
    // unvalidated, since a closed gate is exactly what `validate` no longer guards. The session
    // is cancelled, which is not the same as finished: nothing waiting to move may do so on it.
    if (!committed.canEdit(rowId, columnId)) {
      return cancelLostSession(session);
    }

    const source = committed.value(rowId, columnId);
    const previousValue = settledValue(session, source);
    const value = store.draft ? store.draft.value : previousValue;

    if (Object.is(value, previousValue)) {
      return settleUnwritten(session);
    }

    const invalid = validationError(committed.edit(columnId), value, row);

    if (invalid !== null) {
      showError(session, invalid);

      return false;
    }

    let result: void | Promise<void>;

    try {
      result = onEditCommit?.({
        column: committed.column(columnId),
        previousValue,
        row,
        value
      } as DataTableEditCommit<TData>);
    } catch (error) {
      showError(session, editErrorMessage(error));

      return false;
    }

    const write: CellWrite = {
      columnId,
      rowId,
      source,
      token: session.token,
      value
    };

    return takeAnswer(session, committed, write, result, commit);
  });

  return commit;
}

/**
 * Settles the session with nothing to write, and asks to leave the cell.
 */
function settleUnwritten(session: CellSession): true {
  session.store.settled = true;
  session.requestClose();

  return true;
}

/**
 * Cancels the session whose gate was lost under it, and asks to leave the cell where the
 * controlled application has not closed it already.
 */
function cancelLostSession(session: CellSession): false {
  markGateLost(session);

  if (!closeLostSession(session)) {
    session.requestClose();
  }

  return false;
}

/**
 * What a commit comes to once `onEditCommit` answered `write`: a write done at once closes the
 * cell, and a promise is held as the session's write, the commit answering as it settles.
 * `commitAgain` is the session's commit, which a write outrun by a later draft calls once more.
 */
function takeAnswer(
  session: CellSession,
  committed: CommittedTable,
  write: CellWrite,
  answer: void | Promise<void>,
  commitAgain: () => boolean | Promise<boolean>
): boolean | Promise<boolean> {
  const { store } = session;
  const { source, value } = write;

  if (!isPromiseLike(answer)) {
    store.written = { source, value };
    store.draft = null;
    store.settled = true;
    session.requestClose();

    return true;
  }

  const stillEditable = () => committed.canEdit(write.rowId, write.columnId);
  store.writing = { moved: false, source };
  showPending(session, true);

  // The in-flight slot is released inside the handlers rather than in a `finally`: the
  // not-carried branch commits again, and a settled request must not still be standing there
  // for its own successor to join.
  const promise: Promise<boolean> = Promise.resolve(answer).then(
    () => write.token === session.token && writeLanded(session, write, stillEditable, commitAgain),
    (error: unknown) => write.token === session.token && writeFailed(session, editErrorMessage(error), stillEditable)
  );

  session.inFlight = { promise, session: write.token };

  return promise;
}

/**
 * The row's next editable cell in display order, skipping instant columns — a change there is
 * the commit and hosts no editor for a caret to land in (docs/editing.md). Resolved from the
 * render that reached the screen: the order, the gate and each column's editing kind all come
 * from there, so a render nobody saw cannot decide where the caret goes, or that there is
 * nowhere to go.
 */
function adjacentEditable(committed: CommittedTable, rowId: string, columnId: string, backwards: boolean): string | null {
  const order = committed.visibleColumnIds();
  const step = backwards ? -1 : 1;

  for (let index = order.indexOf(columnId) + step; index >= 0 && index < order.length; index += step) {
    const candidate = order[index];

    if (candidate !== undefined && committed.canEdit(rowId, candidate) && !committed.isInstant(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Calls `then` with what a commit came to, whenever it comes; a commit that rejects despite the
 * boolean-result contract — a custom editor's — leaves everything where it is.
 */
function afterCommit(outcome: boolean | Promise<boolean>, then: (succeeded: boolean) => void): void {
  if (isPromiseLike(outcome)) {
    void Promise.resolve(outcome).then(then, () => undefined);
  } else {
    then(outcome);
  }
}

type CellLeaving = Pick<CellEditingSession, "cancel" | "clear" | "stop">;

/**
 * The session's commands that leave the cell it is on: given up, closed, or stopped with a
 * commit or without one.
 */
function useCellLeaving(session: CellSession, commit: () => boolean | Promise<boolean>): CellLeaving {
  const cancel = useEventCallback(() => {
    if (session.pending) {
      return;
    }

    discardDraft(session);
    redrawEditors(session);
    session.requestClose();
  });

  const clear = useEventCallback(() => {
    if (session.rendered !== null) {
      session.requestClose();
    }
  });

  const stop = useEventCallback((options?: { commit?: boolean }) => {
    // An explicit stop overrules a move still waiting on a commit.
    session.navigation += 1;

    if (options?.commit ?? true) {
      void Promise.resolve(commit()).catch(() => false);
    } else {
      cancel();
    }
  });

  return {
    cancel,
    clear,
    stop
  };
}

type CellMoves = Pick<CellEditingSession, "start" | "moveTo" | "firstEditable">;

/**
 * The session's commands that move it: to a cell, to the row's next or previous editable one, and
 * the cell F2 enters a row at.
 */
function useCellMoves(
  session: CellSession,
  committed: CommittedTable,
  commit: () => boolean | Promise<boolean>,
  setEditingCell: (cell: DataTableEditingCell | null) => void
): CellMoves {
  const start = useEventCallback((target: DataTableEditingCell) => {
    const request = ++session.navigation;
    const { rendered } = session;

    if (!rendered || (rendered.rowId === target.rowId && rendered.columnId === target.columnId)) {
      if (isSessionCell(session, target.rowId, target.columnId) && session.store.gateLost) {
        // The session on this cell is over — its gate shut, and a controlled application declined
        // to close it. An explicit start is not that session coming back: it is the next one, so
        // it gets a new token and nothing the old one held. The slice already names this cell, so
        // no render would arrive to do it for us.
        beginSession(session, target);
        session.bumpEpoch();
      }

      setEditingCell(target);

      return;
    }

    afterCommit(commit(), succeeded => {
      if (succeeded && session.navigation === request) {
        setEditingCell(target);
      }
    });
  });

  /**
   * Tab / Shift+Tab: commit, and only then move (docs/editing.md keyboard map). The neighbour is
   * resolved *after* the commit succeeds, never before it is sent — an async write leaves the
   * keyboard free, and a real render landing while it is out can hide the column the caret was
   * headed for, shut its gate, or move it somewhere else entirely.
   */
  const moveTo = useEventCallback((backwards: boolean) => {
    const { rowId, columnId } = session.store;

    if (rowId === null || columnId === null) {
      return;
    }

    afterCommit(commit(), succeeded => {
      const target = succeeded ? adjacentEditable(committed, rowId, columnId, backwards) : null;

      if (target !== null) {
        start({ columnId: target, rowId });
      }
    });
  });

  /**
   * The row's first editable cell — where F2 enters (docs/editing.md#keyboard-and-lifecycle).
   * `skipInstant` is the mode: cell mode has no editor to open on an instant column, row mode
   * does.
   */
  const firstEditable = useEventCallback((rowId: string, skipInstant: boolean): string | null => {
    // On screen first: `canEdit` will answer for a row that is filtered out or on another page —
    // a session may legitimately name one — but F2 acts on the row the user is looking at, and
    // opening an editor nobody can see is not that.
    if (!committed.onScreen(rowId)) {
      return null;
    }

    return committed.visibleColumnIds().find(columnId => committed.canEdit(rowId, columnId) && (!skipInstant || !committed.isInstant(columnId))) ?? null;
  });

  return {
    firstEditable,
    moveTo,
    start
  };
}

/**
 * Commits an editor's departure once its tick has passed, if it truly left: the session it
 * belonged to is still the one on its cell, and the gate did not take it.
 */
function commitDeparture(
  session: CellSession,
  record: ArmedUnmountCommit,
  commit: () => boolean | Promise<boolean>,
  clear: () => void
): void {
  const { target } = record;

  if (session.unmountCommit === record) {
    session.unmountCommit = null;
  }

  // The tick waited, and the session may have moved on: a switch commits the cell being left
  // and opens the next one in the same render, so this departure can find a different cell in
  // its place. Read the owner *before* reaching for a commit, which always speaks for whatever
  // session is current — otherwise this closes the cell that replaced it. A session the gate
  // cancelled has nothing left to commit on the way out, and its close has been asked for: this
  // editor did not depart, it was taken off the screen. The cleanup that armed this tick tests
  // the same thing, but it runs at layout time — before the reconciliation that latches the loss.
  if (record.session !== session.token || !isSessionCell(session, target.rowId, target.columnId) || session.store.gateLost) {
    return;
  }

  const settle = () => {
    // Only if this is still the session that departed, and nothing has taken the cell back on
    // screen meanwhile — a remounted editor may be holding a value this write never saw, and a
    // failure it can show.
    if (record.session !== session.token || mountedFor(session, target) > 0) {
      return;
    }

    // Nothing is mounted, so a failure — a `validate` rejection, a throw, a rejected promise —
    // has nowhere left to report itself and degrades to discard (docs/editing.md). Discarded
    // rather than merely closed: an application that declines the close would otherwise see the
    // draft and the message come back with the column.
    discardDraft(session);
    clear();
  };

  const result = commit();

  if (isPromiseLike(result)) {
    void Promise.resolve(result).then(settle, settle);
  } else {
    settle();
  }
}

/**
 * An editor registers while it is on screen. Its departure arms the unmount commit, deferred one
 * tick so a remount of the same cell — StrictMode's simulated unmount, or the virtualizer
 * re-mounting a row still in view — cancels it; only a real departure commits, and once nothing
 * is mounted any failure degrades to discard because there is nowhere left to report it.
 *
 * Everything here is decided per target: an editor for one cell must not cancel another cell's
 * departure, and the write that departure sends must not clear a cell that has since come back
 * on screen with something new in it.
 */
function useEditorRegistry(
  session: CellSession,
  commit: () => boolean | Promise<boolean>,
  clear: () => void
): CellEditingSession["register"] {
  return useCallback((rowId: string, columnId: string, editor: LedgerCellEditor) => {
    const target = { columnId, rowId };
    const armed = session.unmountCommit;

    if (armed && armed.session === session.token && armed.target.rowId === rowId && armed.target.columnId === columnId) {
      disarmUnmountCommit(session);
    }

    session.editors.set(editor, target);

    return () => {
      session.editors.delete(editor);

      const { rendered } = session;

      // An editor the gate took off the screen did not depart — the session it belonged to
      // ended, and it has nothing left to commit on the way out.
      if (mountedFor(session, target) > 0 || session.store.gateLost || rendered?.rowId !== rowId || rendered.columnId !== columnId) {
        return;
      }

      // The record identifies itself, so a tick that fires late can only retire its own: two
      // departures in one tick would otherwise have the first one clear the second's record and
      // leave a live timer nothing can cancel.
      const record: ArmedUnmountCommit = {
        session: session.token,
        target,
        timer: null
      };

      record.timer = setTimeout(() => commitDeparture(session, record, commit, clear), 0);
      session.unmountCommit = record;
    };
  }, [session, commit, clear]);
}

type CellViews = Pick<CellEditingSession, "read" | "write" | "pending" | "active" | "error">;

/**
 * What an editor reads of the session, and the one thing it writes: its draft.
 */
function useCellViews(session: CellSession, epoch: number): CellViews {
  // `source` comes from the caller — the cell of the render doing the drawing, which is the right
  // one for a render and cannot be a discarded pass's: an editor redraws only after it has
  // rendered, and that render is what resolved the value it is holding.
  const read = useCallback((rowId: string, columnId: string, source: unknown) => {
    if (!isSessionCell(session, rowId, columnId)) {
      return source;
    }

    return session.store.draft ? session.store.draft.value : settledValue(session, source);
  }, [session]);

  const write = useCallback((rowId: string, columnId: string, value: unknown) => {
    if (!isSessionCell(session, rowId, columnId)) {
      return;
    }

    session.store.draft = { value };
    session.store.error = null;
    // A new value is a new edit: the session is only still open past a settled commit because the
    // application declined to close it, and what it holds now no write has carried.
    session.store.settled = false;
    redrawEditors(session);
  }, [session]);

  const pending = useCallback((rowId: string, columnId: string) => isSessionCell(session, rowId, columnId) && session.pending, [session]);

  const active = useCallback(
    // Asked during render, so a cell the store has not been keyed to yet is a session about to
    // open, which is live by definition; only the one being tracked can have lost its gate. Keyed
    // to the epoch: the answer lives in the session, so this identity changing is what carries a
    // session starting or ending into the render layer's memo.
    (rowId: string, columnId: string) => isSessionCell(session, rowId, columnId) ? !session.store.gateLost : true,
    // eslint-disable-next-line @eslint-react/exhaustive-deps -- the epoch is the point: see above
    [session, epoch]
  );
  const error = useCallback((rowId: string, columnId: string) => isSessionCell(session, rowId, columnId) ? session.store.error : null, [session]);

  return {
    active,
    error,
    pending,
    read,
    write
  };
}

export function useCellEditing<TData extends RowData>({
  editingCell,
  setEditingCell,
  committed,
  onEditCommit
}: UseCellEditingInput<TData>): CellEditingSession {
  const { session, epoch } = useCellSession(editingCell, setEditingCell);
  const commit = useCellCommit(session, committed, onEditCommit);
  const {
    cancel,
    clear,
    stop
  } = useCellLeaving(session, commit);
  const {
    firstEditable,
    moveTo,
    start
  } = useCellMoves(session, committed, commit, setEditingCell);
  const register = useEditorRegistry(session, commit, clear);
  const {
    active,
    error,
    pending,
    read,
    write
  } = useCellViews(session, epoch);

  // No dependency array: what it watches is the gate, the definitions and the session's own data
  // at once — nothing a list describes.
  useEffect(() => {
    reconcileSession(session, committed);
  });

  // Stable identities all the way out: this surface goes into `meta.ledger`, which the render
  // layer memoizes against — a fresh object or a fresh arrow here would re-render every cell in
  // the table on every render.
  return useMemo(
    () => {
      return {
        active,
        cancel,
        clear,
        commit,
        error,
        firstEditable,
        moveTo,
        pending,
        read,
        register,
        start,
        stop,
        write
      };
    },
    [active, cancel, clear, commit, error, firstEditable, moveTo, pending, read, register, start, stop, write]
  );
}
