import type { ColumnSizingState, RowData, RowModel } from "@tanstack/react-table";
import type { RefObject } from "react";

import type { AutosizeTarget, ContentWidths, MeasuredColumn, MeasuredWidth } from "./column-autosize";
import type { LedgerFeatures } from "./ledger-features";
import type { DrawnContent } from "./measured-view";
import type { Column } from "./types";
import type { WebFontsWait } from "./web-fonts";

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
 * renderer, a translated header) or another set of visible columns, or another density: the content is
 * new, so the widths follow it in both directions.
 * - **A view gone on with only widens** (`measured-view.ts`). Rows loaded after those shown, new ones at
 * their head, a branch unfolded, one gone, the same ones again from a poll or in another order may need
 * more room, but no column narrows under the reader, and a value that alternates between short and long
 * does not shake the table.
 * - **A table left with no rows keeps its widths**, and compares the next rows with the last there were.
 * - **Content that arrives with a window only widens, and under a scroll once that settles.** Under
 * virtualization the rows and columns brought into view were never measured. What the window draws on its
 * own account, as its viewport is first measured or new widths make room, is read before it is seen;
 * fitting on every shift of a scroll would reflow the table each step of it, and narrowing would move
 * the columns under the reader.
 * - **A footer that comes to say something else only widens.** A total worked out elsewhere arrives after the
 * rows, and no table is told: a footer is drawn by its column's definition, which stays the same.
 * - **A web font that arrives has its text read again, and narrows only what is read whole.** Until it
 * has loaded, its text is drawn in a fallback face and is the wrong width, whichever way. While all that
 * the widths were read from is still drawn, they follow what it comes to now; once some of it has left a
 * window or been replaced, they only widen. A face split by script, as those for Chinese, Japanese and
 * Korean are, loads in pieces as its characters are first drawn: fonts arrive for as long as one scrolls.
 * - **A table with no layout, or none of its rows drawn, waits for them.** In a hidden tab or a collapsed
 * panel every cell measures zero, and a window knows which rows it holds only once it has been measured
 * itself; the fit that was due is taken as soon as there is something to read.
 *
 * A fit is taken in a layout effect, before the browser paints, so a refit never shows the old
 * widths for a frame; a column a user resized is left to the user's width and not measured.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { isInjectedColumn } from "./build-columns";
import { measureColumnWidths, measuredWidth } from "./column-autosize";
import { contentAtHand, viewGoneOn } from "./measured-view";
import { ownElements } from "./own-elements";
import { useEventCallback } from "./utils";
import { createWebFontsWait } from "./web-fonts";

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
  /**
   * Rows were read for them, not the headers alone: of these columns, whenever that was.
   */
  ofRows: boolean;
}

const NOTHING_TAKEN: TakenWidths = {
  widths: NO_WIDTHS,
  view: {},
  ofRows: false
};

/**
 * What a fit may do, from the least to the most: only widen the columns; let them follow what is drawn where
 * that is all their widths were read from, else only widen them; let them follow another view.
 */
const FIT_MODES = ["widen", "reread", "refit"] as const;

type FitMode = typeof FIT_MODES[number];

/**
 * The fit to take where one was `due` and another is `asked`: the one that may do more.
 */
function owed(due: FitMode | null, asked: FitMode): FitMode {
  return due !== null && FIT_MODES.indexOf(due) > FIT_MODES.indexOf(asked) ? due : asked;
}

export interface AutosizeWidths {
  /**
   * What the content of each `meta.autosize` column that has been measured needs.
   */
  fits: Readonly<Record<string, ContentWidths<MeasuredWidth>>>;
  /**
   * What each column that asks never to be narrower than its header takes from it.
   */
  headerFloors: Readonly<Record<string, MeasuredWidth>>;
  /**
   * What each column that asks never to be narrower than its content takes from its widest cell.
   */
  contentFloors: Readonly<Record<string, MeasuredWidth>>;
  /**
   * The width each injected column that has been measured takes from the controls it holds.
   */
  controlWidths: Readonly<Record<string, number>>;
  /**
   * The view they were measured in: another object once they were taken anew.
   */
  view: object;
  /**
   * Some column is as wide as its content and no row has been read yet: where the columns will stand is
   * not known.
   */
  awaitsRows: boolean;
}

export interface AutosizeSession {
  widths: AutosizeWidths;
  /**
   * To be called as something else is drawn with nothing new given to the table: in a layout effect, as a window
   * of rows or columns draws others — what no scroll brought is fitted before it is seen —, and as the footer
   * comes to say something else (`use-footer-content.ts`).
   */
  onContentDrawn: () => void;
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
   * The rows the table shows, of which its body draws all or a window — their ids decide whether a change
   * of data is a new view, and their data whether what was measured can be measured again.
   */
  rowModel: RowModel<LedgerFeatures, TData>;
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

    if (isInjectedColumn(column.id)) {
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

function floorOf(measured: number | undefined, floor: MeasuredFloor): MeasuredWidth | undefined {
  return measured === undefined || floor === false ? undefined : measuredWidth(measured, floor === true ? undefined : floor);
}

/**
 * The measured widths, told apart by what each is to the width engine.
 */
function byUse(widths: MeasuredWidths, targets: readonly WidthTarget[]): Omit<AutosizeWidths, "view" | "awaitsRows"> {
  const fits: Record<string, ContentWidths<MeasuredWidth>> = {};
  const headerFloors: Record<string, MeasuredWidth> = {};
  const contentFloors: Record<string, MeasuredWidth> = {};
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
      fits[columnId] = { typical: measuredWidth(content.typical), widest: measuredWidth(content.widest) };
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

function mergeWidth(held: number | undefined, fresh: number | undefined, follows: boolean): number | undefined {
  return held === undefined || fresh === undefined || follows ? fresh ?? held : Math.max(held, fresh);
}

function mergeContent(
  held: MeasuredColumn["content"],
  fresh: MeasuredColumn["content"],
  follows: boolean
): MeasuredColumn["content"] {
  return held === undefined || fresh === undefined || follows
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
 * The widths after a pass: a column measured takes its new widths — only if wider, unless its width
 * `follows` what it holds —, a column with nothing rendered keeps the widths it had, a column no longer
 * measured drops out.
 */
function mergeWidths(
  previous: MeasuredWidths,
  measured: ReadonlyMap<string, MeasuredColumn>,
  targets: readonly AutosizeTarget[],
  follows: boolean
): MeasuredWidths {
  const next: Record<string, MeasuredColumn> = {};

  for (const { columnId } of targets) {
    const fresh = measured.get(columnId);
    const held = previous[columnId];

    if (fresh !== undefined || held !== undefined) {
      next[columnId] = {
        header: mergeWidth(held?.header, fresh?.header, follows),
        content: mergeContent(held?.content, fresh?.content, follows),
        control: mergeWidth(held?.control, fresh?.control, follows)
      };
    }
  }

  const keys = Object.keys(next);
  const unchanged = keys.length === Object.keys(previous).length && keys.every(key => sameWidths(previous[key], next[key]));

  return unchanged ? previous : next;
}

/**
 * The content the body draws: the data of each of its rows by the row's id, or nothing of one the row
 * model holds no more, as a row pinned on another page.
 */
function drawnContent<TData extends RowData>(main: HTMLElement, { rowsById }: RowModel<LedgerFeatures, TData>): DrawnContent {
  const rows = ownElements(main, ":scope .ledger-tbody [data-row-id]");

  return new Map(rows.map(({ dataset: { rowId } }) => [rowId!, rowsById[rowId!]?.original]));
}

interface FitSession {
  taken: TakenWidths;
  /**
   * The fit that is due once the table has a layout and rows drawn, or a scroll has settled.
   */
  due: RefObject<FitMode | null>;
  /**
   * Runs while a scroll settles.
   */
  settleTimer: RefObject<ReturnType<typeof setTimeout> | undefined>;
  fit: (asked: FitMode) => void;
  awaitWebFonts: WebFontsWait;
  forget: () => void;
}

/**
 * The widths taken of `targets`, and the fit that takes them from what the table draws. While it has no
 * layout, or none of its rows, the fit stays due; and text read in a fallback face is read again once its font
 * has landed.
 */
function useFit<TData extends RowData>({
  main,
  rowModel,
  targets
}: Pick<AutosizeWidthsInput<TData>, "main" | "rowModel"> & { targets: readonly WidthTarget[] }): FitSession {
  const [taken, setTaken] = useState<TakenWidths>(NOTHING_TAKEN);
  const [awaitWebFonts] = useState(createWebFontsWait);
  const due = useRef<FitMode | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /**
   * The content the widths were read from, as long as all of it is drawn.
   */
  const read = useRef<DrawnContent | undefined>(undefined);

  const fit = useEventCallback((asked: FitMode) => {
    // Another view drawn while there was no layout is still owed its own widths, whatever is asked since.
    const mode = owed(due.current, asked);
    // The text a scroll brings into view asks for its font: both are read once the scroll settles.
    const settles = asked === "reread" && settleTimer.current !== undefined;

    if (settles || !main || main.getClientRects().length === 0) {
      due.current = mode;

      return;
    }

    const drawn = drawnContent(main, rowModel);

    due.current = drawn.size === 0 && rowModel.rows.length > 0 ? mode : null;

    const atHand = contentAtHand(read.current, drawn);
    const follows = mode === "refit" || (mode === "reread" && atHand !== undefined);

    read.current = follows ? drawn : atHand;

    const fresh = measureColumnWidths(main, targets);

    awaitWebFonts(() => fit("reread"));
    setTaken(previous => {
      const widths = mergeWidths(previous.widths, fresh, targets, follows);
      const ofRows = drawn.size > 0 || (previous.ofRows && mode !== "refit");

      if (widths === previous.widths && ofRows === previous.ofRows) {
        return previous;
      }

      return {
        widths,
        view: widths !== previous.widths && mode === "refit" ? {} : previous.view,
        ofRows
      };
    });
  });

  const forget = useCallback(() => setTaken(NOTHING_TAKEN), []);

  return {
    taken,
    due,
    settleTimer,
    fit,
    awaitWebFonts,
    forget
  };
}

/**
 * What a fit between renders is asked by, beside the view it is drawn for.
 */
interface FitsBetweenRenders extends Pick<FitSession, "due" | "settleTimer" | "fit" | "awaitWebFonts"> {
  enabled: boolean;
  main: HTMLElement | null;
  viewport: HTMLElement | null;
  virtualized: boolean;
}

/**
 * Asks a fit where the view moved under the widths without a render of the table: one laid out at last
 * takes the fit it was waiting for, a web font that the page asks for on its own account has the text read again
 * as it lands, and a virtualized table, which measures only the rows and columns its window holds, widens for
 * what the window draws anew: at once, or once the scroll or the resize that brought it settles. Answers what a
 * window is to call as it draws others, and the footer as it says something else.
 */
function useFitsBetweenRenders({
  enabled,
  main,
  viewport,
  virtualized,
  due,
  settleTimer,
  fit,
  awaitWebFonts
}: FitsBetweenRenders): () => void {
  const stopSettling = useCallback(() => {
    clearTimeout(settleTimer.current);
    settleTimer.current = undefined;
  }, [settleTimer]);

  const fitWhenSettled = useCallback(() => {
    stopSettling();
    settleTimer.current = setTimeout(() => {
      settleTimer.current = undefined;
      fit("widen");
    }, SCROLL_SETTLE_MS);
  }, [settleTimer, fit, stopSettling]);

  useEffect(() => stopSettling, [stopSettling]);

  useEffect(() => {
    // Absent outside browsers (jsdom); a typed `FontFaceSet` everywhere else.
    if (!enabled || !("fonts" in document)) {
      return;
    }

    const reread = () => fit("reread");

    // What was read has had its fonts waited for. This tells of others: of a style sheet that names the font
    // of a text read before it came. One may have landed by the time the page tells of it.
    const onLoading = () => {
      if (!awaitWebFonts(reread)) {
        reread();
      }
    };

    document.fonts.addEventListener("loading", onLoading);

    return () => document.fonts.removeEventListener("loading", onLoading);
  }, [enabled, fit, awaitWebFonts]);

  useEffect(() => {
    if (!enabled || !main) {
      return;
    }

    // A table laid out at last takes the fit it was waiting for; a resize under a window changes
    // what the window holds.
    const observer = new ResizeObserver(() => {
      if (due.current !== null) {
        fit(due.current);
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
  }, [enabled, main, viewport, virtualized, due, fit, fitWhenSettled]);

  return useEventCallback(() => {
    if (enabled && settleTimer.current === undefined) {
      fit(due.current ?? "widen");
    }
  });
}

export function useAutosizeWidths<TData extends RowData>({
  columns,
  columnSizing,
  main,
  viewport,
  rowModel,
  appearance,
  controlSize,
  virtualized,
  minSizeFromHeader
}: AutosizeWidthsInput<TData>): AutosizeSession {
  const asking = autosizeTargets(columns, minSizeFromHeader, controlSize);
  // A column at the user's width is not measured, and one that leaves it is the only one to measure:
  // neither makes another view of the others.
  const targets = asking.filter(({ columnId }) => columnSizing[columnId] === undefined);
  // A table that fits nothing and injects no column pays for no observer, no listener and no pass
  // over its cells. One whose every such column is at the user's width goes on with its view.
  const enabled = asking.length > 0;
  const signature = JSON.stringify([asking, appearance]);
  const measured = JSON.stringify(targets.map(({ columnId }) => columnId));
  const {
    taken,
    due,
    settleTimer,
    fit,
    awaitWebFonts,
    forget
  } = useFit({
    main,
    rowModel,
    targets
  });
  const view = useRef<{
    columns: ReadonlyArray<Column<TData, unknown>>;
    signature: string;
    rows: ReadonlySet<string>;
  } | null>(null);

  useLayoutEffect(() => {
    if (!enabled) {
      view.current = null;
      forget();

      return;
    }

    const shown = rowModel.rows.map(row => row.id);
    const goneOn = view.current?.columns === columns && view.current.signature === signature
      ? viewGoneOn(view.current.rows, shown)
      : undefined;

    view.current = {
      columns,
      signature,
      rows: goneOn ?? new Set(shown)
    };
    fit(goneOn === undefined ? "refit" : "widen");
  }, [enabled, main, columns, rowModel, signature, measured, fit, forget]);

  const onContentDrawn = useFitsBetweenRenders({
    enabled,
    main,
    viewport,
    virtualized,
    due,
    settleTimer,
    fit,
    awaitWebFonts
  });

  const widths = useMemo(() => {
    return {
      ...byUse(taken.widths, targets),
      view: taken.view,
      awaitsRows: !taken.ofRows && targets.some(({ extent }) => extent === "content")
    };
    // eslint-disable-next-line @eslint-react/exhaustive-deps -- `signature` and `measured` encode `targets`, whose array is new each render
  }, [taken, signature, measured]);

  return { widths, onContentDrawn };
}
