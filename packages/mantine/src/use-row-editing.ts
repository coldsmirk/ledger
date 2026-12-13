import type { RowData } from "@tanstack/react-table";

import type { LedgerRowEditingController, LedgerRowEditor } from "./ledger-meta";
import type { RowSession } from "./row-session";
import type { DataTableRowEditCommit, Row } from "./types";
import type { CommittedTable } from "./use-committed-table";

/**
 * The row-mode editing controller (docs/editing.md#row-mode): the atomic commit, the commands and
 * what the row's editors read, over one row session (`row-session.ts`). The third of the three
 * sessions, and the same shape as the other two. What is particular to row mode: one commit
 * covers every editable column at once, so the drafts are a store rather than a single value,
 * and the baseline the commit departs from is snapshotted when the row opens — a responsive
 * breakpoint can take a column out of the definitions before commit time, leaving no cell to
 * read a previous value from.
 */
import { useCallback, useEffect, useMemo } from "react";

import { editErrorMessage, validationError } from "./edit-meta";
import {
  cancelLostRowSession,
  discardRowEdits,
  draftsFor,
  endRowSession,
  finishRowEditing,
  hasUncommittedRowEdits,
  isCurrentRowSession,
  openRowDrafts,
  previousRowValue,
  reconcileRowEligibility,
  recordRowWrite,
  redrawRowEditors,
  reportRowError,
  rowErrorColumnId,
  setRowPending,
  useRowSession
} from "./row-session";
import { useEventCallback } from "./utils";

export interface UseRowEditingInput<TData extends RowData> {
  editingRowId: string | null;
  setEditingRowId: (rowId: string | null) => void;
  /**
   * Rows, definitions and the gate as the render that reached the screen left them. Everything a
   * commit decides with comes from here rather than from the cell's own table, which is the shared
   * core and carries whatever pass ran last (see `use-committed-table.ts`).
   */
  committed: CommittedTable;
  onRowEditCommit: ((change: DataTableRowEditCommit<TData>) => void | Promise<void>) | undefined;
}

/**
 * The controller's surface minus `id`, which is the slice itself and belongs to whoever owns it.
 * Declared as the public contract minus that one key so the two cannot drift apart.
 */
export type RowEditingSession = Omit<LedgerRowEditingController, "id">;

/**
 * What one row commit sends: every value, what each departs from, and what the data itself read,
 * so a write that goes through can later be told apart from the data catching up with it.
 */
interface RowWrite {
  values: Record<string, unknown>;
  previousValues: Record<string, unknown>;
  sources: Map<string, unknown>;
  changed: boolean;
}

/**
 * The row's write: every editable column, not just the visible ones (docs/api.md: "every
 * editable column, drafts merged in"). Hiding a column mid-edit — the columns panel, or a
 * responsive breakpoint crossing on a window resize — must not silently drop the value typed into
 * it, still less make `changed` false and discard the whole commit.
 */
function gatherRowWrite(session: RowSession, committed: CommittedTable, rowId: string, editableColumnIds: readonly string[]): RowWrite {
  const drafts = draftsFor(session, rowId);
  const write: RowWrite = {
    changed: false,
    previousValues: {},
    sources: new Map(),
    values: {}
  };

  const take = (columnId: string, value: unknown, source: unknown, previous: unknown) => {
    write.sources.set(columnId, source);
    write.values[columnId] = value;
    write.previousValues[columnId] = previous;
    write.changed ||= !Object.is(value, previous);
  };

  for (const columnId of editableColumnIds) {
    const source = committed.value(rowId, columnId);
    const previous = previousRowValue(session, columnId, source);

    take(columnId, drafts.has(columnId) ? drafts.get(columnId) : previous, source, previous);
  }

  // Drafts whose column produced no entry above fall into two very different cases.
  for (const [columnId, value] of drafts) {
    if (Object.hasOwn(write.values, columnId)) {
      continue;
    }

    if (committed.has(columnId)) {
      // The column is still here, it simply stopped being editable mid-edit — `meta.edit`
      // removed, or `edit.enabled(row)` now false for this row. Committing that draft would push
      // a value through a gate the application just closed, and unvalidated besides (validation
      // only walks editable cells). The pending value is dropped, not promoted. (The
      // reconciliation at the entry to the commit has usually done this already; a column whose
      // gate shut between the two is why it is still tested here.)
      drafts.delete(columnId);

      continue;
    }

    // The other case: the column left the definitions entirely — a responsive breakpoint
    // crossing removes it before TanStack ever sees it, so there is no cell to read. The value
    // the user typed is still theirs and commits against the baseline captured at edit start.
    // Its `validate` cannot run, because the definition that carried it is gone.
    const source = session.drafts.baseline?.get(columnId);

    take(columnId, value, source, previousRowValue(session, columnId, source));
  }

  return write;
}

/**
 * Holds a write the application answered with a promise as the session's in-flight commit, and
 * settles it on the session that sent it — only that one.
 */
function holdRowWrite(session: RowSession, committed: CommittedTable, rowId: string, write: RowWrite, result: PromiseLike<void>): Promise<boolean> {
  const { token } = session;

  session.drafts.writing = new Map([...write.sources].map(([columnId, source]) => [columnId, { moved: false, source }]));
  setRowPending(session, true);

  const promise = Promise.resolve(result).then(
    () => {
      // Everything below touches the editors on screen, so a request whose session has ended
      // stops here: its row was cancelled or replaced, and the editors it would close or un-pend
      // belong to whoever came next. It reports failure, because the caller waiting on it wanted
      // to leave *that* row and that row is already gone — navigating on its word would move an
      // edit the controller has since redirected.
      if (!isCurrentRowSession(session, token, rowId)) {
        return false;
      }

      session.inFlight = null;
      recordRowWrite(session, rowId, write.values, write.sources);
      setRowPending(session, false);

      // The gate may have shut while this write was out; the test was held off until the write it
      // let through had landed. If it did shut, the row has just been cancelled — it did not
      // finish here, and a switch waiting on this commit must not open a row nobody may edit.
      // Typed straight past the request while it was out: the write did go through, but this row
      // is not finished — and whoever was waiting to leave it must not.
      if (reconcileRowEligibility(session, committed) || hasUncommittedRowEdits(session, rowId, write.values)) {
        return false;
      }

      finishRowEditing(session);

      return true;
    },
    (error: unknown) => {
      if (isCurrentRowSession(session, token, rowId)) {
        session.inFlight = null;
        session.drafts.writing = null;
        setRowPending(session, false);
        reportRowError(session, committed, rowId, null, editErrorMessage(error));
        reconcileRowEligibility(session, committed);
      }

      return false;
    }
  );

  session.inFlight = {
    promise,
    rowId,
    session: token
  };

  return promise;
}

/**
 * Holds the row's write to every editable column's `validate`. The first failure is reported on
 * its editor, which focuses it, and blocks the whole row; reports whether the write passed.
 */
function validateRowWrite(
  session: RowSession,
  committed: CommittedTable,
  row: Row<any>,
  editableColumnIds: readonly string[],
  write: RowWrite
): boolean {
  for (const columnId of editableColumnIds) {
    const message = validationError(committed.edit(columnId), write.values[columnId], row);

    if (message !== null) {
      reportRowError(session, committed, row.id, columnId, message);

      return false;
    }
  }

  return true;
}

/**
 * The row's atomic commit: every editable column checked against its gate and `validate`, then
 * handed to `onRowEditCommit` as one write.
 */
function useRowCommit<TData extends RowData>(
  session: RowSession,
  committed: CommittedTable,
  onRowEditCommit: UseRowEditingInput<TData>["onRowEditCommit"]
): () => boolean | Promise<boolean> {
  return useEventCallback((): boolean | Promise<boolean> => {
    const rowId = session.editingRow;

    if (rowId === null) {
      return true;
    }

    // Idempotent while pending: a second Enter, a blur behind it, or the application calling
    // `stopEditing` again all join the request already in flight rather than issuing another
    // write. Only the owner may join — a request left over from a row the controller has moved
    // on from would otherwise stand in for this row's write, which would then never be sent.
    const { inFlight } = session;

    if (inFlight && inFlight.session === session.token && inFlight.rowId === rowId) {
      return inFlight.promise;
    }

    // Eligibility is re-read here, not trusted from when the session opened: `enableEditing` can
    // switch off, `meta.edit` can be removed, and `edit.enabled(row)` — application code, which
    // nothing makes answer the same way twice — can turn false with no render in between, which
    // makes this commit the first thing to learn of it. The same reconciliation the effect runs,
    // so the table-level switch, a gate closing on a column this session was editing, and a
    // breakpoint merely taking a column away are told apart exactly once, in one place.
    //
    // A session cancelled that way did not finish: what it held never passed a gate and is
    // discarded rather than promoted, and nothing waiting to move may proceed on the strength of
    // it. Reconciliation is once per session; a command is not — an owner that declined the
    // close still has this row on screen, so it is asked again.
    const cancelledNow = reconcileRowEligibility(session, committed);

    if (session.drafts.gateLost) {
      if (!cancelledNow) {
        cancelLostRowSession(session, rowId);
      }

      return false;
    }

    const row = committed.row(rowId);

    if (!row) {
      // The row left the data set mid-edit — there is nothing to commit onto.
      finishRowEditing(session);

      return true;
    }

    session.presentation.error = null;
    redrawRowEditors(session);

    const editableColumnIds = committed.columnIds().filter(columnId => committed.canEdit(rowId, columnId));
    const write = gatherRowWrite(session, committed, rowId, editableColumnIds);

    if (!validateRowWrite(session, committed, row, editableColumnIds, write)) {
      return false;
    }

    if (!write.changed) {
      finishRowEditing(session);

      return true;
    }

    let result: void | Promise<void>;

    try {
      // Single erasure, the same boundary the render layer crosses: the committed resolver speaks
      // the erased shape, and v9's `in out` generics make Row invariant in TData.
      result = onRowEditCommit?.({
        row: row as Row<TData>,
        values: write.values,
        previousValues: write.previousValues
      });
    } catch (error) {
      reportRowError(session, committed, rowId, null, editErrorMessage(error));

      return false;
    }

    if (result && typeof result.then === "function") {
      return holdRowWrite(session, committed, rowId, write, result);
    }

    recordRowWrite(session, rowId, write.values, write.sources);
    finishRowEditing(session);

    return true;
  });
}

/**
 * The session's commands: opening a row — after committing the one being left — and stopping.
 */
function useRowEditingCommands(
  session: RowSession,
  committed: CommittedTable,
  commit: () => boolean | Promise<boolean>,
  setEditingRowId: (rowId: string | null) => void
): Pick<RowEditingSession, "start" | "stop"> {
  const start = useEventCallback((rowId: string, startOptions?: { focusColumnId?: string }) => {
    if (session.editingRow === rowId) {
      session.focusColumn = startOptions?.focusColumnId ?? session.focusColumn;

      if (session.drafts.gateLost) {
        // The session on this row is over — its gate shut, and a controlled application declined
        // to close it. An explicit start is not that session coming back: it is the next one, so
        // it gets a new token and a fresh baseline, and nothing the old one held survives. The
        // slice already names this row, so no render would arrive to do it for us.
        endRowSession(session);
        openRowDrafts(session, committed, rowId);
        session.bumpEpoch();
      }

      // A live session focuses the column asked for: the editors are already mounted, and the
      // slice is not moving, so nothing else would. A column not yet on screen — hidden, or
      // scrolled out of the virtual window — is left to `shouldFocus` when its editor mounts.
      redrawRowEditors(session);

      if (startOptions?.focusColumnId !== undefined) {
        session.editors.get(startOptions.focusColumnId)?.focus();
      }

      return;
    }

    // Like `requestFinish`, a request: the session boundary is taken by the session's layout
    // effect, once a render has actually put this row on screen.
    const begin = () => {
      session.focusColumn = startOptions?.focusColumnId ?? null;
      setEditingRowId(rowId);
    };

    if (session.editingRow === null) {
      begin();

      return;
    }

    // Another row is mid-edit: commit it first (commit, never discard); only success moves on,
    // and only the latest start request may win after an async commit settles.
    const request = ++session.startRequest;
    const outcome = commit();

    if (typeof outcome === "boolean") {
      if (outcome) {
        begin();
      }

      return;
    }

    void outcome.then(success => {
      if (success && session.startRequest === request) {
        begin();
      }
    });
  });

  const stop = useEventCallback((stopOptions?: { commit?: boolean }) => {
    if (stopOptions?.commit ?? true) {
      void commit();
    } else {
      discardRowEdits(session, session.editingRow);
      finishRowEditing(session);
    }
  });

  return { start, stop };
}

/**
 * What the row's editors read of the session — whether it is live, where focus goes, the drafts —
 * and how they register.
 */
function useRowEditorViews(
  session: RowSession,
  committed: CommittedTable,
  epoch: number
): Pick<RowEditingSession, "active" | "drafts" | "register" | "shouldFocus"> {
  const shouldFocus = useCallback((columnId: string) => session.focusColumn === columnId, [session]);

  /**
   * Whether this row has a live editing session. The slice naming a row is not enough: its gate
   * may have shut while a controlled application declined to close it, and a session whose
   * eligibility is gone must not put an interactive editor back on screen when the gate reopens.
   */
  const active = useCallback(
    // Asked during render, so it cannot consult the committed mirror — that still names the row
    // this one is replacing. A row the store has not been keyed to yet is a session about to
    // open, which is live by definition; only the one being tracked can have lost its gate.
    //
    // Keyed to the epoch: the answer lives in the session, so this identity changing is what
    // carries a session starting or ending into the render layer's memo.
    (rowId: string) => session.drafts.rowId === rowId ? !session.drafts.gateLost : true,
    // eslint-disable-next-line @eslint-react/exhaustive-deps -- the epoch is the point: see above
    [session, epoch]
  );

  /**
   * Only a row-level failure is projected onto whoever is on screen, so only that has to be
   * redrawn when the registry changes; everything else an editor shows it already reads for
   * itself as it renders.
   */
  const register = useCallback((columnId: string, editor: LedgerRowEditor) => {
    const redrawRowLevelError = () => {
      if (session.presentation.error?.columnId === null) {
        redrawRowEditors(session);
      }
    };

    session.editors.set(columnId, editor);
    redrawRowLevelError();

    return () => {
      if (session.editors.get(columnId) !== editor) {
        return;
      }

      session.editors.delete(columnId);
      redrawRowLevelError();
    };
  }, [session]);

  /**
   * The store is what a row editor shows, rather than a value it copies at mount: what the row
   * holds moves under it — the application feeds a write back, normalizes it, or another writer
   * changes it — and an editor with its own copy would go on showing a value the row left behind.
   * Editors name the row they belong to instead of reading it from a shared mutable ref, because
   * two rows' editors can be on screen at once while React reconciles a switch.
   */
  const drafts = useMemo<RowEditingSession["drafts"]>(() => {
    return {
      error: (rowId, columnId) => session.drafts.rowId === rowId && rowErrorColumnId(session, committed, rowId) === columnId
        ? session.presentation.error?.message ?? null
        : null,
      pending: rowId => session.drafts.rowId === rowId && session.presentation.pending,
      read: (rowId, columnId, source) => {
        if (session.drafts.rowId !== rowId) {
          return source;
        }

        return session.drafts.values.has(columnId) ? session.drafts.values.get(columnId) : previousRowValue(session, columnId, source);
      },
      write: (rowId, columnId, value) => {
        if (session.drafts.rowId !== rowId) {
          return;
        }

        session.drafts.values.set(columnId, value);

        // Typing answers the complaint the field is showing, and only that one: another column's
        // message is still true, and its editor is not the one being redrawn.
        if (rowErrorColumnId(session, committed, rowId) === columnId) {
          session.presentation.error = null;
        }
      }
    };
  }, [session, committed]);

  return {
    active,
    drafts,
    register,
    shouldFocus
  };
}

export function useRowEditing<TData extends RowData>({
  committed,
  editingRowId,
  onRowEditCommit,
  setEditingRowId
}: UseRowEditingInput<TData>): RowEditingSession {
  const { session, epoch } = useRowSession(editingRowId, setEditingRowId, committed);
  const commit = useRowCommit(session, committed, onRowEditCommit);
  const { start, stop } = useRowEditingCommands(session, committed, commit, setEditingRowId);
  const {
    active,
    drafts,
    register,
    shouldFocus
  } = useRowEditorViews(session, committed, epoch);

  /**
   * Passive, not layout: nothing has to be keyed before the user can type, and this must not race
   * the session boundary. No dependency array, because what it watches is `enableEditing`, the
   * column definitions and the row's own data at once — nothing a list describes.
   */
  useEffect(() => {
    reconcileRowEligibility(session, committed);
  });

  // Stable identities all the way out: this surface goes into `meta.ledger`, which the render
  // layer memoizes against — a fresh object or a fresh arrow here would re-render every cell in
  // the table on every render.
  return useMemo(
    () => {
      return {
        active,
        commit,
        drafts,
        register,
        shouldFocus,
        start,
        stop
      };
    },
    [active, commit, drafts, register, shouldFocus, start, stop]
  );
}
