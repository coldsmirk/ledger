import type { ColumnSizingState } from "@tanstack/react-table";

import type { ColumnWidths, ColumnWidthSpec } from "./column-widths";

/**
 * The columns' layout on screen, worked out from the one before it, so that a width given to one
 * column moves no column before it (docs/sizing.md#resizing-interplay): the edge under the pointer goes
 * where the pointer does, and the columns after it give and take the room. Were the room given out anew
 * at each move, those before it would take their part, and the edge would fall behind. Pinned to the end,
 * where the viewport holds the edge, it is the other way round: the columns after it stay.
 *
 * What stays does so while its reader goes on with what is on screen, long past the drag, since nothing
 * may jump as the pointer lets go. The room is given out anew once there is another room, another set
 * of columns or another view of the rows, or several widths change at once, as a layout is restored or
 * reset.
 */
import { resolveColumnWidths } from "./column-widths";

type WidthsKept = Readonly<Record<string, number>>;

export interface ColumnLayoutInput {
  /**
   * Visible leaf columns in display order.
   */
  columns: ColumnWidthSpec[];
  /**
   * How many of them, the last ones, are pinned to the end.
   */
  pinnedEndCount: number;
  columnSizing: ColumnSizingState;
  available: number;
  /**
   * The view the columns were measured in: another object once they are measured anew.
   */
  view: object;
}

/**
 * A layout as far as another is worked out from it.
 */
interface LaidOut {
  columnSizing: ColumnSizingState;
  kept: WidthsKept;
  widths: ColumnWidths;
}

export interface ColumnLayout extends ColumnLayoutInput, LaidOut {
  /**
   * The column whose width was given last, and the layout as it stood before that.
   */
  given: { columnId: string; before: LaidOut } | undefined;
}

const NOTHING_KEPT: WidthsKept = {};

/**
 * Whether two sets of columns say the same, though they were read from the definitions twice.
 */
function saysTheSame(columns: ColumnWidthSpec[], others: ColumnWidthSpec[]): boolean {
  return columns === others || JSON.stringify(columns) === JSON.stringify(others);
}

function isSameInput(layout: ColumnLayout, input: ColumnLayoutInput): boolean {
  return saysTheSame(layout.columns, input.columns)
    && layout.pinnedEndCount === input.pinnedEndCount
    && layout.columnSizing === input.columnSizing
    && layout.available === input.available
    && layout.view === input.view;
}

/**
 * Whether the reader still has the same columns before them, in the same room, over the same view.
 */
function goesOn(layout: ColumnLayout, input: ColumnLayoutInput): boolean {
  return layout.available === input.available
    && layout.view === input.view
    && layout.columns.length === input.columns.length
    && layout.columns.every(({ id }, index) => id === input.columns[index]!.id);
}

/**
 * The columns `input` gives another width than `layout` did, or gives none any more, each with its place.
 */
function givenOtherwise(layout: LaidOut, { columns, columnSizing }: ColumnLayoutInput): Array<{ id: string; index: number }> {
  return columns.flatMap(({ id }, index) => columnSizing[id] === layout.columnSizing[id] ? [] : [{ id, index }]);
}

/**
 * Whether the room is given out anew between `layout` and `input`, so that nothing of the one stays in the
 * other: another room, other columns or another view of the rows, several widths changed at once, or one
 * taken back.
 */
export function isLaidOutAnew(layout: ColumnLayout, input: ColumnLayoutInput): boolean {
  const [resized, second] = givenOtherwise(layout, input);

  return !goesOn(layout, input)
    || second !== undefined
    || (resized !== undefined && input.columnSizing[resized.id] === undefined);
}

/**
 * What stays, and the column it stays for, after a change to `layout`'s widths given by the user.
 */
function keptThrough(layout: ColumnLayout, input: ColumnLayoutInput): Pick<ColumnLayout, "kept" | "given"> {
  const {
    columns,
    columnSizing,
    pinnedEndCount
  } = input;
  const [resized, second] = givenOtherwise(layout, input);

  if (resized === undefined) {
    return { kept: layout.kept, given: layout.given };
  }

  const { id: columnId, index } = resized;
  const before = layout.given?.columnId === columnId ? layout.given.before : layout;

  // Given back the width it had — a drag that Escape ended — the layout is the one it had, too.
  if (second === undefined && columnSizing[columnId] === before.columnSizing[columnId]) {
    return { kept: before.kept, given: undefined };
  }

  if (isLaidOutAnew(layout, input)) {
    return { kept: NOTHING_KEPT, given: undefined };
  }

  const pinnedToEnd = index >= columns.length - pinnedEndCount;
  const staying = pinnedToEnd ? columns.slice(index + 1) : columns.slice(0, index);

  return {
    kept: Object.fromEntries(staying
      .filter(({ id }) => columnSizing[id] === undefined)
      .map(({ id }) => [id, before.widths.byId[id]!])),
    given: {
      columnId,
      before: {
        columnSizing: before.columnSizing,
        kept: before.kept,
        widths: before.widths
      }
    }
  };
}

/**
 * The layout of `input`, worked out from the `layout` on screen; that layout itself where nothing
 * changed.
 */
export function layOutColumns(layout: ColumnLayout | undefined, input: ColumnLayoutInput): ColumnLayout {
  if (layout !== undefined && isSameInput(layout, input)) {
    return layout;
  }

  const { kept, given } = layout !== undefined && goesOn(layout, input)
    ? keptThrough(layout, input)
    : { kept: NOTHING_KEPT, given: undefined };

  return {
    ...input,
    kept,
    given,
    widths: resolveColumnWidths(input.columns, input.columnSizing, input.available, kept)
  };
}

/**
 * The layout `layout` would come to, were `columnId` given `width`.
 */
export function layOutGiven(layout: ColumnLayout, columnId: string, width: number): ColumnLayout {
  return layOutColumns(layout, { ...layout, columnSizing: { ...layout.columnSizing, [columnId]: width } });
}

/**
 * The width `columnId` would stand at in `layout` had nobody given it one; none where nobody did.
 */
export function widthOfItsOwn({
  columns,
  columnSizing,
  available,
  kept
}: ColumnLayout, columnId: string): number | undefined {
  const { [columnId]: given, ...others } = columnSizing;

  return given === undefined ? undefined : resolveColumnWidths(columns, others, available, kept).byId[columnId];
}

/**
 * `layout` with the widths given to some columns met in part, as `met` says; every other column stands as
 * the layout has it.
 */
export function layOutMeeting(layout: ColumnLayout, met: Readonly<Record<string, number>>): ColumnLayout {
  if (Object.keys(met).length === 0) {
    return layout;
  }

  const {
    columns,
    available,
    kept
  } = layout;
  const columnSizing = { ...layout.columnSizing, ...met };

  return {
    ...layout,
    columnSizing,
    widths: resolveColumnWidths(columns, columnSizing, available, kept)
  };
}
