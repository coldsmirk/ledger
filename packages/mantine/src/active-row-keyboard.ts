import type { RowData } from "@tanstack/react-table";
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";

import type { DisplaySnapshot } from "./display-snapshot";
import type { LedgerMeta } from "./ledger-meta";
import type { RowNaming } from "./row-name";
import type { Row } from "./types";
import type { LedgerExpansionController, LedgerSelectionController } from "./use-row-commands";

/**
 * The active row's keyboard (docs/rows.md#active-row): the body viewport is the focus stop, its
 * keys move, select, open, activate and edit the current row, and where the row comes to rest is
 * spoken.
 */
import { useEffect, useRef } from "react";

import { isOwnEvent } from "./interactive";
import { nameRow } from "./row-name";
import { computeTreePositions } from "./tree-positions";
import { useEventCallback } from "./utils";

export interface ActiveRowKeyboardInput<TData extends RowData> {
  ledger: LedgerMeta<TData> | undefined;
  expansion: LedgerExpansionController | undefined;
  selection: LedgerSelectionController | undefined;
  snapshot: DisplaySnapshot<TData>;
  isTree: boolean;
  rowNaming: RowNaming<TData>;
  onRowActivate: ((row: Row<TData>, event: ReactKeyboardEvent) => void) | undefined;
  scrollRowIntoView: (rowId: string) => void;
  /**
   * Cells are drawn, which `F2` can open: not so in list view.
   */
  editsCells: boolean;
}

export interface ActiveRowKeyboard {
  /**
   * The live region the current row is spoken through.
   */
  announcerRef: RefObject<HTMLSpanElement | null>;
  onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
}

/**
 * The rows the cursor moves over, and where it stands among them.
 */
interface RowCursor<TData extends RowData> {
  rows: Array<Row<TData>>;
  currentIndex: number;
  activeRowId: string | null;
  canActivate: (row: Row<TData>) => boolean;
  setActiveRow: (rowId: string) => void;
  scrollRowIntoView: (rowId: string) => void;
}

/**
 * The cursor rests only on the rows `enableActiveRow`'s predicate accepts: a move walks from
 * `from` in `step`'s direction to the first of them. With none there it stays put, brought back
 * into view as an edge-clamped move always was.
 */
function moveCursor<TData extends RowData>(cursor: RowCursor<TData>, from: number, step: 1 | -1): void {
  const { rows } = cursor;

  for (let index = from; index >= 0 && index < rows.length; index += step) {
    const row = rows[index] as Row<TData>;

    if (cursor.canActivate(row)) {
      cursor.setActiveRow(row.id);
      cursor.scrollRowIntoView(row.id);

      return;
    }
  }

  if (cursor.currentIndex !== -1 && cursor.activeRowId !== null) {
    cursor.scrollRowIntoView(cursor.activeRowId);
  }
}

/**
 * F2 is the one key here that needs no row list. The row it acts on is the active-row slice, and
 * where it opens is the editing controller's answer for the render that reached the screen — so a
 * render nobody saw cannot empty the table out from under it. The other keys move *through* the
 * rows the table holds, which is a different question and still asks the core
 * (docs/architecture.md).
 *
 * There is no cell cursor, so the row's first editable cell is the entry point — the cell to edit
 * in cell mode, the cell to focus in row mode; the pattern defines F2 as placing focus in an input,
 * so both modes land the caret somewhere. What a checkbox column is depends on the mode, and so
 * does whether it can be that entry point: in cell mode it commits on toggle and never hosts an
 * editor; in row mode it is a draft-bound editor like any other, and a row whose only editable
 * column is one would otherwise never open at all.
 */
function enterEditing<TData extends RowData>(event: ReactKeyboardEvent, ledger: LedgerMeta<TData> | undefined): void {
  const editing = ledger?.editing;
  const activeRowId = ledger?.activeRow.id ?? null;

  if (!editing || activeRowId === null) {
    return;
  }

  const rowMode = editing.mode === "row";
  const target = editing.firstEditable(activeRowId, !rowMode);

  if (target === null) {
    return;
  }

  event.preventDefault();

  if (rowMode) {
    editing.row.start(activeRowId, { focusColumnId: target });
  } else {
    editing.start({ rowId: activeRowId, columnId: target });
  }
}

/**
 * ArrowRight on a tree row: opens a closed branch, or steps into an open one's first child.
 */
function openOrDescend<TData extends RowData>(
  event: ReactKeyboardEvent,
  cursor: RowCursor<TData>,
  input: ActiveRowKeyboardInput<TData>
): void {
  const { rows, currentIndex } = cursor;
  const row = rows[currentIndex] as Row<TData>;

  if (row.getCanExpand() && !row.getIsExpanded()) {
    event.preventDefault();

    if (!input.ledger?.expansionConfig.getRowLoading?.(row)) {
      input.expansion?.toggle(row.id, false, true);
    }
  } else if (row.getIsExpanded()) {
    const nextRow = rows[currentIndex + 1];

    if (nextRow && nextRow.depth > row.depth) {
      event.preventDefault();
      moveCursor(cursor, currentIndex + 1, 1);
    }
  }
}

/**
 * ArrowLeft on a tree row: closes an open branch, or steps out to the row's parent.
 */
function closeOrAscend<TData extends RowData>(
  event: ReactKeyboardEvent,
  cursor: RowCursor<TData>,
  input: ActiveRowKeyboardInput<TData>
): void {
  const { rows, currentIndex } = cursor;
  const row = rows[currentIndex] as Row<TData>;

  if (row.getCanExpand() && row.getIsExpanded()) {
    event.preventDefault();

    if (!input.ledger?.expansionConfig.getRowLoading?.(row)) {
      input.expansion?.toggle(row.id, true, true);
    }

    return;
  }

  const parentRow = row.getParentRow();

  if (parentRow && cursor.canActivate(parentRow)) {
    const parentIndex = rows.findIndex(candidate => candidate.id === parentRow.id);

    if (parentIndex !== -1) {
      event.preventDefault();
      cursor.setActiveRow(parentRow.id);
      cursor.scrollRowIntoView(parentRow.id);
    }
  }
}

/**
 * Only `onRowActivate` is input-agnostic. `onRowClick` stays literal — synthesizing a MouseEvent
 * for it would make its own type signature a lie. A controlled current row the predicate rejects
 * is not activated, as a click on it would not be.
 */
function activateCurrent<TData extends RowData>(
  event: ReactKeyboardEvent,
  cursor: RowCursor<TData>,
  onRowActivate: ActiveRowKeyboardInput<TData>["onRowActivate"]
): void {
  const row = cursor.currentIndex >= 0 ? cursor.rows[cursor.currentIndex] as Row<TData> : null;

  if (row && onRowActivate && cursor.canActivate(row)) {
    event.preventDefault();
    onRowActivate(row, event);
  }
}

/**
 * Space selects or clears the current row, as a click on its box does, and Shift+Space covers the
 * range from the last toggle (WAI-ARIA APG, multi-select keyboard models). Where one row is chosen
 * at a time its box is a radio, which a second press never clears. On a row that cannot be selected
 * the key is left to the browser, which scrolls.
 */
function toggleCurrent<TData extends RowData>(
  event: ReactKeyboardEvent,
  cursor: RowCursor<TData>,
  selection: LedgerSelectionController | undefined
): void {
  const row = cursor.currentIndex >= 0 ? cursor.rows[cursor.currentIndex] as Row<TData> : undefined;

  if (row?.getCanSelect() && selection) {
    const checked = row.getCanMultiSelect() === false || !row.getIsSelected();

    event.preventDefault();
    selection.toggle(row as Row<any>, checked, event.shiftKey);
  }
}

function moveByKey<TData extends RowData>(
  event: ReactKeyboardEvent,
  cursor: RowCursor<TData>,
  input: ActiveRowKeyboardInput<TData>
): void {
  const { currentIndex } = cursor;
  const onTreeRow = input.isTree && currentIndex >= 0;

  switch (event.key) {
    case "ArrowDown": {
      event.preventDefault();
      moveCursor(cursor, currentIndex + 1, 1);

      break;
    }

    case "ArrowUp": {
      event.preventDefault();
      // With no current row yet, both arrows enter at the top.
      moveCursor(cursor, currentIndex === -1 ? 0 : currentIndex - 1, currentIndex === -1 ? 1 : -1);

      break;
    }

    case "Home": {
      event.preventDefault();
      moveCursor(cursor, 0, 1);

      break;
    }

    case "End": {
      event.preventDefault();
      moveCursor(cursor, cursor.rows.length - 1, -1);

      break;
    }

    case "ArrowRight": {
      if (onTreeRow) {
        openOrDescend(event, cursor, input);
      }

      break;
    }

    case "ArrowLeft": {
      if (onTreeRow) {
        closeOrAscend(event, cursor, input);
      }

      break;
    }

    case "Enter": {
      activateCurrent(event, cursor, input.onRowActivate);

      break;
    }

    case " ": {
      toggleCurrent(event, cursor, input.selection);

      break;
    }

    // The WAI-APG grid pattern's dedicated edit key is F2, handled before any of these: Enter is
    // spoken for here (it activates the row), which is exactly the overload F2 exists to resolve.
    // No default
  }
}

/**
 * The words the live region says for the current row: its name and where it stands, or nothing
 * while no row on screen is current.
 */
function currentRowWords<TData extends RowData>(input: ActiveRowKeyboardInput<TData>): string {
  const activeRowId = input.ledger?.activeRow.id ?? null;

  if (activeRowId === null) {
    return "";
  }

  const { ordered } = input.snapshot;
  const index = ordered.findIndex(row => row.id === activeRowId);

  if (index === -1) {
    return "";
  }

  const row = ordered[index] as Row<TData>;
  const rowName = nameRow(row, index, input.rowNaming);
  const { labels } = input.rowNaming;

  if (!input.isTree) {
    return labels.currentRow(rowName, index + 1, ordered.length);
  }

  const positions = computeTreePositions(ordered, input.ledger?.expansionConfig.getRowTreeMeta);
  const meta = positions.get(row.id);

  return labels.currentTreeRow(
    rowName,
    meta?.level ?? row.depth + 1,
    meta?.posInSet ?? 1,
    meta?.setSize ?? 1
  );
}

export function useActiveRowKeyboard<TData extends RowData>(input: ActiveRowKeyboardInput<TData>): ActiveRowKeyboard {
  const {
    ledger,
    snapshot,
    rowNaming
  } = input;
  const activeRowEnabled = ledger?.activeRow.enabled === true;
  const activeRowId = ledger?.activeRow.id ?? null;
  const announcerRef = useRef<HTMLSpanElement>(null);

  // Runs once per change of the current row rather than once per render: the row lookup is a
  // scan, and this component re-renders on every scroll step of a virtualized table.
  const announceActiveRow = useEventCallback(() => {
    const target = announcerRef.current;

    if (target) {
      target.textContent = currentRowWords(input);
    }
  });

  useEffect(() => {
    if (activeRowEnabled) {
      announceActiveRow();
    }
    // The snapshot is the dependency in its own right, not the row id: sorting, filtering or
    // paging changes the current row's position, the total, and even whether it is still on the
    // page, and hiding or reordering a column can rename the row without moving it. An id-only
    // dependency would leave the last announcement standing after any of that.
  }, [activeRowId, activeRowEnabled, snapshot, rowNaming.leadingColumn, rowNaming.labels, announceActiveRow]);

  const onKeyDown = useEventCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    const setActiveRow = ledger?.activeRow.set;

    if (!activeRowEnabled || !setActiveRow) {
      return;
    }

    // Keys inside an interactive child (an editor, a checkbox, the retry button) belong to it, and
    // so do a portal's, which React bubbles through the cell that opened it (a menu's arrows).
    if (!isOwnEvent(event, event.currentTarget)) {
      return;
    }

    if (event.key === "F2" && input.editsCells) {
      enterEditing(event, ledger);

      return;
    }

    const rows = snapshot.ordered;
    const canActivate = ledger?.activeRow.canActivate;

    if (rows.length === 0 || !canActivate) {
      return;
    }

    moveByKey(event, {
      rows,
      currentIndex: activeRowId === null ? -1 : rows.findIndex(row => row.id === activeRowId),
      activeRowId,
      canActivate,
      setActiveRow,
      scrollRowIntoView: input.scrollRowIntoView
    }, input);
  });

  return { announcerRef, onKeyDown };
}
