import type { LedgerRowEditor } from "./ledger-meta";
import type { CommittedTable } from "./use-committed-table";

/**
 * The row-mode editing session's state (docs/editing.md#row-mode): the drafts of the row being
 * edited and the baseline they depart from, what it has written, what its editors show beside the
 * values, and the reconciliation that ends it once its eligibility is gone. A hidden column or a
 * virtual scroll unmounts an editor at any moment, and a session is not (docs/architecture.md).
 */
import { useLayoutEffect, useState } from "react";

import { useEventCallback } from "./utils";

/**
 * The draft store of the row being edited. Drafts live here, not in editors: a virtualized
 * editing row that scrolls out unmounts its editors, and the pending values must survive until
 * the atomic commit.
 */
interface RowDrafts {
  rowId: string | null;
  values: Map<string, unknown>;
  /**
   * Every editable column's value as the row's edit began, or null while the row itself is
   * not in the table yet — see `openRowDrafts`.
   */
  baseline: Map<string, unknown> | null;
  /**
   * What this session has already written, per column, against the value the data held when
   * it went out — see `previousRowValue`.
   */
  committed: Map<string, { value: unknown; source: unknown }>;
  /**
   * Eligibility was lost during this session. It latches: a gate that reopens before an
   * in-flight write settles is the *next* session's eligibility, not a reprieve for this one.
   */
  gateLost: boolean;
  /**
   * The automatic reconciliation has already answered this session's gate closing.
   */
  reconciled: boolean;
  /**
   * The write currently out, per column, and whether the data has moved since it left. A record
   * is only true while the data has not moved past it, and the moving can happen *during* the
   * request — including out and back again, which comparing at settle time could never see.
   */
  writing: Map<string, { source: unknown; moved: boolean }> | null;
}

/**
 * One table's row session, for as long as the table lives: one object, whose fields the
 * session's commands and effects write and nothing renders from directly.
 */
export interface RowSession {
  drafts: RowDrafts;
  /**
   * What the row's editors show that is not a value: a write still out, and the reason the last
   * one failed. Session state, not editor state — an editor is unmounted by a hidden column or a
   * virtual scroll at any moment, and one that came back knowing neither would take input during
   * a write and let the user send a second one, while a rejection arriving with no editor mounted
   * would have had nowhere to go at all.
   */
  presentation: {
    pending: boolean;
    /**
     * `columnId: null` is the row's own failure — a rejected commit belongs to no cell, and which
     * column shows it is decided when an editor renders (`rowErrorColumnId`).
     */
    error: { columnId: string | null; message: string } | null;
  };
  editors: Map<string, LedgerRowEditor>;
  focusColumn: string | null;
  /**
   * The row that actually reached the screen — see `useRowSession`.
   */
  editingRow: string | null;
  /**
   * One editing session, one token. An async commit captures it and may only act on what it
   * finds afterwards if the token still matches: cancelling the row, finishing it, or opening
   * another one all end the session, and a settled request from the previous one must not close
   * the editor that replaced it (nor report its error onto that editor's first field).
   */
  token: number;
  /**
   * The in-flight row commit, so repeated `stopEditing({ commit: true })` calls wait on one
   * result instead of firing `onRowEditCommit` again — the single-flight guarantee cell mode
   * already makes (docs/editing.md). It carries its owner: a request belonging to a session
   * that has ended is not a request the next row may join, or its own write would never be sent.
   */
  inFlight: { session: number; rowId: string; promise: Promise<boolean> } | null;
  /**
   * Only the latest start request may win after an async commit settles.
   */
  startRequest: number;
  /**
   * Asks for the row edit to end. A request, not the ending itself: `editingRowId` is a
   * controlled slice, and an application may answer `onEditingRowIdChange` by leaving the prop
   * exactly where it was. The row then stays on screen, and a row on screen is one the user can
   * still type into — so the session, its ownership of an in-flight commit, and the draft store
   * all stay with it until a render says otherwise. Asked through `finishRowEditing`.
   */
  requestFinish: () => void;
  /**
   * Bumped whenever a row session starts or ends without the slice moving — a gate shutting under
   * a controlled application that declines to close it, or an explicit start on the row already
   * named. Whether an editor may be on screen is part of the render output, so a change in it has
   * to be a change in state; a field would leave the last render standing.
   */
  bumpEpoch: () => void;
}

function closedDrafts(): RowDrafts {
  return {
    baseline: new Map(),
    committed: new Map(),
    gateLost: false,
    reconciled: false,
    rowId: null,
    values: new Map(),
    writing: null
  };
}

/**
 * The session, and the epoch its `active` answers are keyed to.
 *
 * Reconciled with the row that actually reached the screen in a layout effect. Every change of
 * `editingRowId` lands there, ledger's own requests included, because it is a controlled slice:
 * `start` and `requestFinish` can only ask, and an application may move the edit itself, answer
 * with a different row, or decline to move it at all. Committing the boundary anywhere else would
 * leave the session speaking for a row nobody is editing.
 *
 * A layout effect and not a render-phase check because ending a session is a real side effect —
 * it invalidates an in-flight commit's ownership — and React may render a tree it never commits
 * (a transition that suspends): a render for a row the user never saw would otherwise strand the
 * row still on screen, its commit disowned, its editors pending forever. Layout, not passive: the
 * drafts store has to be keyed before anything can be typed into it. No dependency array on
 * purpose: the comparison is against what was committed last time, which no list describes.
 */
export function useRowSession(
  editingRowId: string | null,
  setEditingRowId: (rowId: string | null) => void,
  committed: CommittedTable
): { session: RowSession; epoch: number } {
  const [epoch, setEpoch] = useState(0);
  const requestFinish = useEventCallback(() => setEditingRowId(null));
  const [session] = useState<RowSession>(() => {
    return {
      bumpEpoch: () => setEpoch(token => token + 1),
      drafts: closedDrafts(),
      editingRow: editingRowId,
      editors: new Map(),
      focusColumn: null,
      inFlight: null,
      presentation: { error: null, pending: false },
      requestFinish,
      startRequest: 0,
      token: 0
    };
  });

  useLayoutEffect(() => {
    const moved = session.editingRow !== editingRowId;

    if (moved) {
      endRowSession(session);

      if (editingRowId !== null) {
        // A `start` still waiting on a commit was going to open a row, and the edit has landed on
        // a different one — that request is overruled. Landing on *no* row is the ordinary end of
        // the very commit it is waiting for, and must not cancel it.
        session.startRequest += 1;
      }

      session.editingRow = editingRowId;
    }

    if (moved || session.drafts.rowId !== editingRowId) {
      // The second test also catches the first pass, where the session already agrees with the
      // prop but the store has never been keyed: a controlled row open from the very first render
      // still needs its baseline, and the table instance only exists once the hook body has run.
      openRowDrafts(session, committed, editingRowId);
    } else if (editingRowId !== null && session.drafts.baseline === null) {
      // The row was not in the table when the edit opened. Data arriving later is the first
      // chance to record what the user is editing away from; anything typed meanwhile stays.
      session.drafts.baseline = snapshotEditableValues(committed, editingRowId);
    }
  });

  return { epoch, session };
}

/**
 * Asks for the row edit to end, with no column left to focus (`requestFinish`).
 */
export function finishRowEditing(session: RowSession): void {
  session.focusColumn = null;
  session.requestFinish();
}

/**
 * Ends the session: whatever is in flight stops owning the row, and stops speaking for it.
 */
export function endRowSession(session: RowSession): void {
  session.token += 1;
  session.inFlight = null;
}

/**
 * Every editable value of `rowId` as it stands now, or null while that row is not in the
 * table: an application can name the row it wants edited before the fetch carrying it lands,
 * and "this row has no previous values" is a different answer from "there is no row to ask".
 */
function snapshotEditableValues(committed: CommittedTable, rowId: string): Map<string, unknown> | null {
  if (committed.row(rowId) === null) {
    return null;
  }

  const baseline = new Map<string, unknown>();

  for (const columnId of committed.columnIds()) {
    if (committed.canEdit(rowId, columnId)) {
      baseline.set(columnId, committed.value(rowId, columnId));
    }
  }

  return baseline;
}

/**
 * Opens the draft store on a row. The baseline is snapshotted now, while every editable
 * column still exists: a responsive breakpoint removes a column from the definitions before
 * TanStack ever sees it, so by commit time its cell is gone and there is nothing left to read
 * a previous value from. A row the table does not hold yet leaves the baseline unrecorded for
 * the session's layout effect to take once it arrives.
 */
export function openRowDrafts(session: RowSession, committed: CommittedTable, rowId: string | null): void {
  session.drafts = {
    ...closedDrafts(),
    baseline: rowId === null ? new Map() : snapshotEditableValues(committed, rowId),
    rowId
  };
  session.presentation = { error: null, pending: false };
}

/**
 * The drafts held for `rowId`. A read, never a write: editors read their draft while
 * rendering, and a render can be thrown away (a transition that suspends), so re-keying the
 * store from here would let an abandoned render erase the values on screen. The session's layout
 * effect is the store's only keyer. A caller asking about another row gets nothing, which is the
 * truth.
 */
export function draftsFor(session: RowSession, rowId: string | null): Map<string, unknown> {
  return session.drafts.rowId === rowId ? session.drafts.values : new Map();
}

/**
 * What the application last knew this column to hold — the value the row is editing away from.
 * A session can outlive its own writes: a controlled application may decline to close the row,
 * and the data it feeds back arrives whenever it arrives. Until then `source` — what the cell
 * read when the write went out — still matches, and the value written is the newer truth. Once
 * the data moves, it wins: it may be our write applied, normalised, or somebody else's.
 */
export function previousRowValue(session: RowSession, columnId: string, source: unknown): unknown {
  const written = session.drafts.committed.get(columnId);

  return written && Object.is(written.source, source) ? written.value : source;
}

/**
 * Records a write that went through, so the next commit departs from it rather than from data
 * that has not caught up — the entry is retired by `reconcileRowEligibility` the moment the data
 * moves — and takes back the pending values the write carried, leaving anything typed since: a
 * draft left standing over it would go on beating the data the application feeds back, including
 * a value it normalized on the way in.
 */
export function recordRowWrite(session: RowSession, rowId: string, values: Record<string, unknown>, sources: Map<string, unknown>): void {
  const { drafts } = session;

  if (drafts.rowId !== rowId) {
    return;
  }

  for (const [columnId, value] of Object.entries(values)) {
    // A column whose data moved while the request was out has nothing for this write to still
    // be true about: what the application holds there is its own.
    if (drafts.writing?.get(columnId)?.moved === true) {
      drafts.committed.delete(columnId);
    } else {
      drafts.committed.set(columnId, { value, source: sources.get(columnId) });
    }
  }

  drafts.writing = null;

  for (const [columnId, value] of drafts.values) {
    if (Object.hasOwn(values, columnId) && Object.is(value, values[columnId])) {
      drafts.values.delete(columnId);
    }
  }
}

/**
 * Whether the row holds a value the write that just settled never carried. A custom editor is
 * not disabled while a request is out, so the user can type straight past it; leaving on that
 * write's word would drop what they typed.
 */
export function hasUncommittedRowEdits(session: RowSession, rowId: string, sent: Record<string, unknown>): boolean {
  if (session.drafts.rowId !== rowId) {
    return false;
  }

  for (const [columnId, value] of session.drafts.values) {
    if (!Object.hasOwn(sent, columnId) || !Object.is(value, sent[columnId])) {
      return true;
    }
  }

  return false;
}

export function redrawRowEditors(session: RowSession): void {
  for (const editor of session.editors.values()) {
    editor.redraw();
  }
}

/**
 * Throws the whole pending edit away — what cancelling means. The mounted editors are put back
 * alongside the store because the row can stay on screen: a controlled application may decline
 * to close it, and an editor still showing a value the store no longer holds is one nothing
 * would commit. What they show once the store is empty is the store's answer again — the value
 * the session has written, or the data — so they are only asked to draw themselves anew.
 */
export function discardRowEdits(session: RowSession, rowId: string | null): void {
  if (rowId === null || session.drafts.rowId !== rowId) {
    return;
  }

  session.drafts.values.clear();
  session.presentation.error = null;
  redrawRowEditors(session);
}

/**
 * Latches the session's loss of eligibility: it is cancelled, and a gate that reopens is the next
 * session's.
 */
function markRowGateLost(session: RowSession): void {
  if (session.drafts.gateLost) {
    return;
  }

  session.drafts.gateLost = true;
  session.bumpEpoch();
}

/**
 * Cancels the session: what it holds is discarded — it never passed a gate — and the close is
 * asked for.
 */
export function cancelLostRowSession(session: RowSession, rowId: string): void {
  session.drafts.reconciled = true;
  discardRowEdits(session, rowId);
  finishRowEditing(session);
}

/**
 * Ends a session whose eligibility is gone, once nothing is still out on its behalf. Returns
 * whether it ended the row: a session that stops because the gate shut was cancelled, not
 * finished, so nothing waiting on a commit may move on the strength of it.
 */
function endLostRowSession(session: RowSession, rowId: string): boolean {
  // The write already out passed the gate before it shut; its settlement calls this again and
  // completes the cancel. The loss is recorded either way, so a gate reopening cannot undo it.
  // Once per session: this runs after every render, and an application that ignores the close
  // would otherwise be asked again on each one — reconciliation, not nagging. An explicit stop
  // or start goes its own way and is always a fresh request.
  if (!session.drafts.gateLost || session.inFlight || session.drafts.reconciled) {
    return false;
  }

  cancelLostRowSession(session, rowId);

  return true;
}

/**
 * Reconciles the row being edited with the table it lives in, and answers whether that ended it.
 * Three things can move under an open row, and only one of them ends it:
 *
 * - the data moves past a value this session wrote — the overlay entry retires for good, so
 * data that later returns to what the write departed from cannot bring our value back with
 * it (`previousRowValue` tests the same thing, for the reads that happen before this runs);
 * - a column's gate shuts (`meta.edit` removed, `edit.enabled(row)` turning false) — its
 * pending value goes now rather than at commit time, so a gate that reopens cannot bring back
 * a draft nothing was showing;
 * - a column simply leaves the definitions, a responsive breakpoint crossing — nothing shut,
 * the layout changed, and its draft still commits against the baseline (docs/editing.md).
 *
 * So the row ends when the table switch is off, or when the gate shut on a column this session
 * was editing and none is left editable. A row the table does not hold yet has not arrived,
 * which is not the same as a row that may not be edited.
 */
export function reconcileRowEligibility(session: RowSession, committed: CommittedTable): boolean {
  const rowId = session.editingRow;

  if (rowId === null) {
    return false;
  }

  // The table-level gate — the switch and the mode's commit handler — is answered before the row
  // is even looked for. A session opened on a row whose data has not arrived would otherwise
  // survive it closing, and one that reopened before the data landed would find the old session
  // waiting.
  if (!committed.tableGate()) {
    markRowGateLost(session);
  }

  // Not in the table: a row that has not arrived, or one the data no longer holds. Neither is a
  // gate closing, so the session stands — but a switch that shut above still ends it.
  if (committed.row(rowId) !== null && !watchRowColumns(session, committed, rowId)) {
    markRowGateLost(session);
  }

  return endLostRowSession(session, rowId);
}

/**
 * Walks the row's columns against the session — retiring what the data moved past, dropping the
 * drafts of columns whose gate shut — and answers whether the row is still one to edit: a cell it
 * can edit now, or values it still owes a commit for a column whose *definition* left, a
 * breakpoint crossing, which shut no gate. A gate really shutting on a column this session was
 * editing ends it, and so does a session that never had anything to edit at all (no `meta.edit`,
 * or no handler for the mode).
 */
function watchRowColumns(session: RowSession, committed: CommittedTable, rowId: string): boolean {
  const { drafts } = session;
  const { baseline } = drafts;
  let editable = false;
  let gateShut = false;

  for (const columnId of committed.columnIds()) {
    const source = committed.value(rowId, columnId);
    const written = drafts.committed.get(columnId);

    if (written && !Object.is(written.source, source)) {
      drafts.committed.delete(columnId);
    }

    // The same watch, for a write still out: it has no record to retire yet, so the movement
    // has to be remembered until it does.
    const writing = drafts.writing?.get(columnId);

    if (writing && !Object.is(writing.source, source)) {
      writing.moved = true;
    }

    if (committed.canEdit(rowId, columnId)) {
      editable = true;

      // The last effective previous this session saw for the column, refreshed while it is
      // here to be seen: `previousValues` means what the application last knew, and a column
      // whose definition later disappears has nothing else left to answer with. Recording it
      // on every sighting also gives the session its membership — which is how a gate shutting
      // on a column it was editing is told apart from a breakpoint taking one away.
      baseline?.set(columnId, previousRowValue(session, columnId, source));
    } else {
      gateShut ||= baseline?.has(columnId) ?? false;
      drafts.values.delete(columnId);
    }
  }

  return editable || (!gateShut && (baseline?.size ?? 0) > 0);
}

/**
 * Whether the request issued under `token` still speaks for `rowId`. Sessions end the moment
 * the rendered row changes, so the two tests agree by construction; the row id is spelled out
 * because acting on another row's editors is precisely what a stale settlement must not do.
 */
export function isCurrentRowSession(session: RowSession, token: number, rowId: string): boolean {
  return session.token === token && session.editingRow === rowId;
}

/**
 * The column currently showing the row's failure: the one it names, or for a row-level failure
 * the first editable column with an editor on screen, in the row's own cell order. Resolved on
 * every read rather than fixed when the failure is reported, so a message follows the screen
 * when the column under it is hidden or scrolls away.
 */
export function rowErrorColumnId(session: RowSession, committed: CommittedTable, rowId: string): string | null {
  const { error } = session.presentation;

  if (!error) {
    return null;
  }

  if (error.columnId !== null) {
    return error.columnId;
  }

  return committed.columnIds().find(columnId => committed.canEdit(rowId, columnId) && session.editors.has(columnId)) ?? null;
}

export function setRowPending(session: RowSession, pending: boolean): void {
  session.presentation.pending = pending;
  redrawRowEditors(session);
}

/**
 * Records a failure on the session, so it outlives the editors: one that is unmounted when the
 * message arrives shows it when it comes back. `columnId: null` is the row's own — a rejected
 * commit belongs to no cell.
 */
export function reportRowError(session: RowSession, committed: CommittedTable, rowId: string, columnId: string | null, message: string): void {
  session.presentation.error = { columnId, message };
  redrawRowEditors(session);

  const shown = rowErrorColumnId(session, committed, rowId);

  if (shown !== null) {
    session.editors.get(shown)?.focus();
  }
}
