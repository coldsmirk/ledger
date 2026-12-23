import type { ColumnSizingState, RowData } from "@tanstack/react-table";
import type { RefObject } from "react";

import type { AutosizeTarget, ContentWidths, MeasuredColumn } from "./column-autosize";
import type { Column, Row } from "./types";

/**
 * The widths ledger measures and keeps measured (docs/sizing.md#measured-widths), for the width engine:
 * - **fits** — `meta.autosize`: the width each such column wants, what its typical cells need, and
 * what all of them do (docs/sizing.md#a-width-from-the-content);
 * - **floors** — `meta.minSizeFromHeader`, or the table's `columnMinSizeFromHeader`, and
 * `meta.minSizeFromContent`: what each such column's header needs, and its widest cell, or as much of
 * either as it asks for (docs/sizing.md#a-minimum-from-what-is-drawn);
 * - **control widths** — the injected columns: the widest control each holds between its cells' own
 * inline padding (docs/sizing.md#injected-columns).
 *
 * When a fit is taken, and what it may do:
 * - **Another view refits.** Other rows (a page, a filter that leaves few), new column definitions (a
 * renderer, a translated header) or another set of visible columns, another density, or a web font
 * that finished loading: the content is new, so the widths follow it in both directions.
 * - **A view gone on with only widens.** While most of the rows a fit was taken of are still drawn, in
 * whatever order and among whichever others, their reader is reading on: rows loaded after them, new
 * ones at their head, a branch unfolded, some gone, the same ones again from a poll or in another
 * order. What joins them may need more room, but no column narrows under the reader, and a value that
 * alternates between short and long does not shake the table.
 * - **A table left with no rows waits for some.** Rows on their way say nothing of what they will
 * hold: the widths stand, and the next rows are compared with the last there were.
 * - **Content that arrives with a window only widens, once the scrolling settles.** Under
 * virtualization the rows and columns scrolled into view were never measured; fitting them on
 * every window shift would reflow the table each step of a scroll, and narrowing would move the
 * columns under the reader.
 * - **A table with no layout waits for one.** In a hidden tab or a collapsed panel every cell
 * measures zero; the fit is taken when the table is first laid out instead.
 *
 * A fit is taken in a layout effect, before the browser paints, so a refit never shows the old
 * widths for a frame; a column a user resized is left to the user's width and not measured.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { isInternalColumn } from "./build-columns";
import { measureColumnWidths } from "./column-autosize";
import { useEventCallback } from "./utils";

/**
 * How long a scroll has to rest before the content it brought into view is fitted.
 */
const SCROLL_SETTLE_MS = 150;

type MeasuredWidths = Readonly<Record<string, MeasuredColumn>>;

const NO_WIDTHS: MeasuredWidths = {};

/**
 * The widths taken, and the view they were taken in.
 */
interface TakenWidths {
  widths: MeasuredWidths;
  view: object;
}

const NOTHING_TAKEN: TakenWidths = { widths: NO_WIDTHS, view: {} };

type FitMode = "refit" | "widen";

export interface AutosizeWidths {
  /**
   * What the content of each `meta.autosize` column that has been measured needs.
   */
  fits: Readonly<Record<string, ContentWidths>>;
  /**
   * What each column that asks never to be narrower than its header takes from it.
   */
  headerFloors: Readonly<Record<string, number>>;
  /**
   * What each column that asks never to be narrower than its content takes from its widest cell.
   */
  contentFloors: Readonly<Record<string, number>>;
  /**
   * The width each injected column that has been measured takes from the controls it holds.
   */
  controlWidths: Readonly<Record<string, number>>;
  /**
   * The view they were measured in: another object once they were taken anew.
   */
  view: object;
}

export interface AutosizeWidthsInput<TData extends RowData> {
  /**
   * Visible leaf columns in display order, a new array only when the definitions or the visible
   * set change.
   */
  columns: ReadonlyArray<Column<TData, unknown>>;
  columnSizing: ColumnSizingState;
  /**
   * The `.ledger-main` element the header, body and footer render in.
   */
  main: HTMLElement | null;
  /**
   * The body's scroll viewport.
   */
  viewport: HTMLElement | null;
  /**
   * The rows the body renders (the row model's) — their ids decide whether a change of data is a
   * new view.
   */
  rows: ReadonlyArray<Row<TData>>;
  /**
   * Anything else that changes what a cell looks like at the same data — the table's density and
   * its inline padding.
   */
  appearance: string;
  /**
   * What an injected column holds where none of its cells shows a control: the size of the control.
   */
  controlSize: number;
  /**
   * Rows or columns render in a window, so scrolling brings unmeasured content into view.
   */
  virtualized: boolean;
  /**
   * The table's `columnMinSizeFromHeader`: what a column that says nothing of its own takes from its
   * header.
   */
  minSizeFromHeader: MeasuredFloor;
}

/**
 * How much of what was measured is a floor under a column's width: all of it, up to so many pixels, or
 * nothing.
 */
type MeasuredFloor = boolean | number;

/**
 * A column to measure, with what its widths are to the width engine.
 */
interface WidthTarget extends AutosizeTarget {
  /**
   * Its content is the width it wants: `meta.autosize`.
   */
  fitted: boolean;
  /**
   * `meta.minSizeFromHeader`, else the table's default.
   */
  fromHeader: MeasuredFloor;
  /**
   * `meta.minSizeFromContent`.
   */
  fromContent: MeasuredFloor;
}

function controlTarget(columnId: string, controlSize: number): WidthTarget {
  return {
    columnId,
    extent: "control",
    hasFilter: false,
    truncate: false,
    emptyContent: controlSize,
    fitted: false,
    fromHeader: false,
    fromContent: false
  };
}

/**
 * The columns that are measured: the injected ones and those that ask to be.
 */
function autosizeTargets<TData extends RowData>(
  columns: ReadonlyArray<Column<TData, unknown>>,
  minSizeFromHeader: MeasuredFloor,
  controlSize: number
): WidthTarget[] {
  return columns.flatMap(column => {
    const { meta } = column.columnDef;

    if (isInternalColumn(column.id)) {
      return [controlTarget(column.id, controlSize)];
    }

    const fitted = meta?.autosize === true;
    const fromHeader = meta?.minSizeFromHeader ?? minSizeFromHeader;
    const fromContent = meta?.minSizeFromContent ?? false;
    const measuresContent = fitted || fromContent !== false;

    return measuresContent || fromHeader !== false
      ? [
          {
            columnId: column.id,
            extent: measuresContent ? "content" : "header",
            hasFilter: meta?.filter !== undefined,
            truncate: meta?.truncate === true,
            fitted,
            fromHeader,
            fromContent
          }
        ]
      : [];
  });
}

function floorOf(measured: number | undefined, floor: MeasuredFloor): number | undefined {
  return measured === undefined || floor === false ? undefined : Math.min(measured, floor === true ? Infinity : floor);
}

/**
 * The measured widths, told apart by what each is to the width engine.
 */
function byUse(widths: MeasuredWidths, targets: readonly WidthTarget[]): Omit<AutosizeWidths, "view"> {
  const fits: Record<string, ContentWidths> = {};
  const headerFloors: Record<string, number> = {};
  const contentFloors: Record<string, number> = {};
  const controlWidths: Record<string, number> = {};

  for (const {
    columnId,
    fitted,
    fromHeader,
    fromContent
  } of targets) {
    const {
      content,
      header,
      control
    } = widths[columnId] ?? {};
    const headerFloor = floorOf(header, fromHeader);
    const contentFloor = floorOf(content?.widest, fromContent);

    if (control !== undefined) {
      controlWidths[columnId] = control;
    }

    if (content !== undefined && fitted) {
      fits[columnId] = content;
    }

    if (headerFloor !== undefined) {
      headerFloors[columnId] = headerFloor;
    }

    if (contentFloor !== undefined) {
      contentFloors[columnId] = contentFloor;
    }
  }

  return {
    fits,
    headerFloors,
    contentFloors,
    controlWidths
  };
}

/**
 * Whether the rows `drawn` are the view the rows `held` were, gone on with: most of these are still
 * there, in whatever order and among whichever others.
 */
function goesOn(held: readonly string[], drawn: readonly string[]): boolean {
  const ids = new Set(drawn);

  return held.filter(id => ids.has(id)).length * 2 > held.length;
}

function mergeWidth(held: number | undefined, fresh: number | undefined, mode: FitMode): number | undefined {
  return held === undefined || fresh === undefined || mode === "refit" ? fresh ?? held : Math.max(held, fresh);
}

function mergeContent(held: ContentWidths | undefined, fresh: ContentWidths | undefined, mode: FitMode): ContentWidths | undefined {
  return held === undefined || fresh === undefined || mode === "refit"
    ? fresh ?? held
    : { typical: Math.max(held.typical, fresh.typical), widest: Math.max(held.widest, fresh.widest) };
}

function sameWidths(previous: MeasuredColumn | undefined, next: MeasuredColumn | undefined): boolean {
  return previous?.header === next?.header
    && previous?.content?.typical === next?.content?.typical
    && previous?.content?.widest === next?.content?.widest
    && previous?.control === next?.control;
}

/**
 * The widths after a pass: a column measured takes its new widths (in `widen` mode, only if wider),
 * a column with nothing rendered keeps the widths it had, a column no longer measured drops out.
 */
function mergeWidths(
  previous: MeasuredWidths,
  measured: ReadonlyMap<string, MeasuredColumn>,
  targets: readonly AutosizeTarget[],
  mode: FitMode
): MeasuredWidths {
  const next: Record<string, MeasuredColumn> = {};

  for (const { columnId } of targets) {
    const fresh = measured.get(columnId);
    const held = previous[columnId];

    if (fresh !== undefined || held !== undefined) {
      next[columnId] = {
        header: mergeWidth(held?.header, fresh?.header, mode),
        content: mergeContent(held?.content, fresh?.content, mode),
        control: mergeWidth(held?.control, fresh?.control, mode)
      };
    }
  }

  const keys = Object.keys(next);
  const unchanged = keys.length === Object.keys(previous).length && keys.every(key => sameWidths(previous[key], next[key]));

  return unchanged ? previous : next;
}

/**
 * Bumps whenever web fonts finish loading: text measured in a fallback face is the wrong width.
 */
function useFontsVersion(enabled: boolean): number {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    // Absent outside browsers (jsdom); a typed `FontFaceSet` everywhere else.
    if (!enabled || !("fonts" in document)) {
      return;
    }

    const bump = () => setVersion(previous => previous + 1);

    document.fonts.addEventListener("loadingdone", bump);

    return () => document.fonts.removeEventListener("loadingdone", bump);
  }, [enabled]);

  return version;
}

/**
 * What a fit between renders is asked by, beside the view it is drawn for.
 */
interface FitsBetweenRenders {
  enabled: boolean;
  main: HTMLElement | null;
  viewport: HTMLElement | null;
  virtualized: boolean;
  widths: MeasuredWidths;
  /**
   * A fit was due while the table had no layout.
   */
  awaitingLayout: RefObject<boolean>;
  fit: (mode: FitMode) => void;
}

/**
 * Asks a fit where the view moved under the widths without a render: a table laid out at last
 * takes the fit it was waiting for, and a virtualized one, which measures only the columns its
 * window holds, widens once a scroll, a resize or the widths' own move of its window settle.
 */
function useFitsBetweenRenders({
  enabled,
  main,
  viewport,
  virtualized,
  widths,
  awaitingLayout,
  fit
}: FitsBetweenRenders): void {
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const fitWhenSettled = useCallback(() => {
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => fit("widen"), SCROLL_SETTLE_MS);
  }, [fit]);

  useEffect(() => () => clearTimeout(settleTimer.current), []);

  // New widths move a column window, which may bring columns into view that were never measured.
  useEffect(() => {
    if (enabled && virtualized && widths !== NO_WIDTHS) {
      fitWhenSettled();
    }
  }, [enabled, virtualized, widths, fitWhenSettled]);

  useEffect(() => {
    if (!enabled || !main) {
      return;
    }

    // A table laid out at last takes the fit it was waiting for; a resize under a window changes
    // what the window holds.
    const observer = new ResizeObserver(() => {
      if (awaitingLayout.current) {
        fit("refit");
      } else if (virtualized) {
        fitWhenSettled();
      }
    });

    observer.observe(main);

    if (!virtualized || !viewport) {
      return () => observer.disconnect();
    }

    viewport.addEventListener("scroll", fitWhenSettled, { passive: true });

    return () => {
      observer.disconnect();
      viewport.removeEventListener("scroll", fitWhenSettled);
    };
  }, [enabled, main, viewport, virtualized, awaitingLayout, fit, fitWhenSettled]);
}

export function useAutosizeWidths<TData extends RowData>({
  columns,
  columnSizing,
  main,
  viewport,
  rows,
  appearance,
  controlSize,
  virtualized,
  minSizeFromHeader
}: AutosizeWidthsInput<TData>): AutosizeWidths {
  const asking = autosizeTargets(columns, minSizeFromHeader, controlSize);
  // A column at the user's width is not measured, and one that leaves it is the only one to measure:
  // neither makes another view of the others.
  const targets = asking.filter(({ columnId }) => columnSizing[columnId] === undefined);
  // A table that fits nothing and injects no column pays for no observer, no listener and no pass
  // over its cells.
  const enabled = targets.length > 0;
  const fontsVersion = useFontsVersion(enabled);
  const signature = JSON.stringify([asking, appearance, fontsVersion]);
  const measured = JSON.stringify(targets.map(({ columnId }) => columnId));
  const [taken, setTaken] = useState<TakenWidths>(NOTHING_TAKEN);
  const view = useRef<{
    columns: ReadonlyArray<Column<TData, unknown>>;
    signature: string;
    rowIds: readonly string[];
  } | null>(null);
  /**
   * A fit was due while the table had no layout.
   */
  const awaitingLayout = useRef(false);

  const fit = useEventCallback((mode: FitMode) => {
    if (!main) {
      return;
    }

    if (main.getClientRects().length === 0) {
      awaitingLayout.current = true;

      return;
    }

    awaitingLayout.current = false;

    const fresh = measureColumnWidths(main, targets);

    setTaken(previous => {
      const widths = mergeWidths(previous.widths, fresh, targets, mode);

      return widths === previous.widths
        ? previous
        : { widths, view: mode === "refit" ? {} : previous.view };
    });
  });

  useLayoutEffect(() => {
    if (!enabled) {
      view.current = null;
      setTaken(NOTHING_TAKEN);

      return;
    }

    const drawn = rows.map(row => row.id);
    const held = view.current?.columns === columns && view.current.signature === signature
      ? view.current.rowIds
      : undefined;
    const waits = held !== undefined && drawn.length === 0;

    view.current = {
      columns,
      signature,
      rowIds: waits ? held : drawn
    };
    fit(waits || (held !== undefined && goesOn(held, drawn)) ? "widen" : "refit");
  }, [enabled, main, columns, rows, signature, measured, fit]);

  useFitsBetweenRenders({
    enabled,
    main,
    viewport,
    virtualized,
    widths: taken.widths,
    awaitingLayout,
    fit
  });

  return useMemo(() => {
    return { ...byUse(taken.widths, targets), view: taken.view };
    // eslint-disable-next-line @eslint-react/exhaustive-deps -- `signature` and `measured` encode `targets`, whose array is new each render
  }, [taken, signature, measured]);
}
