import type { ColumnSizingState, RowData } from "@tanstack/react-table";
import type { RefObject } from "react";

import type { AutosizeTarget, ContentWidths, MeasuredColumn } from "./column-autosize";
import type { Column, Row } from "./types";

/**
 * The widths ledger measures and keeps measured (docs/sizing.md#autosize), for the width engine:
 * - **fits** — `meta.autosize`: each such column fitted to its rendered content, a width that
 * ranks between a user's resize and the author's `size`;
 * - **content widths** — `meta.growToContentFirst`: what each such column's rendered content needs,
 * its typical cells and then all of them, which it grows to before it shares in the rest
 * (docs/sizing.md#growing-to-the-content-first);
 * - **header widths** — `meta.minSizeFromHeader`, or the table's `columnMinSizeFromHeader`: each
 * such column's header measured whole, a floor under the column's width
 * (docs/sizing.md#a-header-held-whole). A column fitted by `autosize` holds its header already.
 * - **content floors** — `meta.minSizeFromContent`: what each such column's typical content needs,
 * its cap at most, a floor under the column's width (docs/sizing.md#a-floor-from-the-content). A
 * column fitted by `autosize` holds its content already.
 * - **control widths** — the injected columns: the widest control each holds between its cells' own
 * inline padding (docs/sizing.md#injected-columns).
 *
 * When a fit is taken, and what it may do:
 * - **A new view refits.** Different rows (a new page, a filter, a sort — anything that changes the
 * row ids or their order), new column definitions (a renderer, a translated header) or another
 * set of visible columns, another density, or a web font that finished loading: the content is
 * new, so the widths follow it in both directions.
 * - **The same rows again, or rows that go on from them, only widen.** A refetch that hands back
 * the same rows (a poll, an edit) may make a cell wider, never a column narrower — otherwise a value
 * that alternates between short and long would shake the columns on every refresh. Rows loaded after
 * those held (the ids held are the first of the new ones, in order) are the same view continued: the
 * columns do not narrow under the reader, and what earlier rows needed is kept though a window no
 * longer renders them.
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

type FitMode = "refit" | "widen";

export interface AutosizeWidths {
  /**
   * The fitted width of each `meta.autosize` column that has been measured.
   */
  fits: Readonly<Record<string, number>>;
  /**
   * What the content of each `meta.growToContentFirst` column that has been measured needs.
   */
  contentWidths: Readonly<Record<string, ContentWidths>>;
  /**
   * The measured header of each column that asks never to be narrower than it.
   */
  headerWidths: Readonly<Record<string, number>>;
  /**
   * The floor each `meta.minSizeFromContent` column that has been measured takes from its typical
   * content.
   */
  contentFloors: Readonly<Record<string, number>>;
  /**
   * The width each injected column that has been measured takes from the controls it holds.
   */
  controlWidths: Readonly<Record<string, number>>;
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
   * The table's `columnMinSizeFromHeader`: whether a column that does not say otherwise is held
   * at least as wide as its header.
   */
  minSizeFromHeader: boolean;
}

/**
 * A column to measure, with what its widths are to the width engine.
 */
interface WidthTarget extends AutosizeTarget {
  /**
   * Its content's width is its own: `meta.autosize`.
   */
  fitted: boolean;
  /**
   * Its content's width is what it grows to first: `meta.growToContentFirst`.
   */
  growsToContent: boolean;
  /**
   * Its header is a floor under its width: `meta.minSizeFromHeader`, else the table's default. A
   * fitted column holds its header already.
   */
  holdsHeader: boolean;
  /**
   * Its typical content is a floor under its width, this many pixels at most:
   * `meta.minSizeFromContent`. A fitted column holds its content already.
   */
  contentFloorCap: number | undefined;
}

function controlTarget(columnId: string, controlSize: number): WidthTarget {
  return {
    columnId,
    extent: "control",
    hasFilter: false,
    truncate: false,
    emptyContent: controlSize,
    fitted: false,
    growsToContent: false,
    holdsHeader: false,
    contentFloorCap: undefined
  };
}

/**
 * The columns to measure: the injected ones and those that ask to be, never one a user resized.
 */
function autosizeTargets<TData extends RowData>(
  columns: ReadonlyArray<Column<TData, unknown>>,
  columnSizing: ColumnSizingState,
  minSizeFromHeader: boolean,
  controlSize: number
): WidthTarget[] {
  return columns.flatMap(column => {
    const { meta } = column.columnDef;

    if (columnSizing[column.id] !== undefined) {
      return [];
    }

    if (isInternalColumn(column.id)) {
      return [controlTarget(column.id, controlSize)];
    }

    const fitted = meta?.autosize === true;
    const growsToContent = !fitted && meta?.growToContentFirst === true;
    const holdsHeader = !fitted && (meta?.minSizeFromHeader ?? minSizeFromHeader);
    const contentFloorCap = fitted ? undefined : meta?.minSizeFromContent;
    const measuresContent = fitted || growsToContent || contentFloorCap !== undefined;

    return measuresContent || holdsHeader
      ? [
          {
            columnId: column.id,
            extent: measuresContent ? "content" : "header",
            hasFilter: meta?.filter !== undefined,
            truncate: meta?.truncate === true,
            fitted,
            growsToContent,
            holdsHeader,
            contentFloorCap
          }
        ]
      : [];
  });
}

/**
 * The measured widths, told apart by what each is to the width engine.
 */
function byUse(widths: MeasuredWidths, targets: readonly WidthTarget[]): AutosizeWidths {
  const fits: Record<string, number> = {};
  const contentWidths: Record<string, ContentWidths> = {};
  const headerWidths: Record<string, number> = {};
  const contentFloors: Record<string, number> = {};
  const controlWidths: Record<string, number> = {};

  for (const {
    columnId,
    fitted,
    growsToContent,
    holdsHeader,
    contentFloorCap
  } of targets) {
    const {
      content,
      header,
      control
    } = widths[columnId] ?? {};

    if (control !== undefined) {
      controlWidths[columnId] = control;
    }

    if (content !== undefined && fitted) {
      fits[columnId] = content.typical;
    }

    if (content !== undefined && growsToContent) {
      contentWidths[columnId] = content;
    }

    if (header !== undefined && holdsHeader) {
      headerWidths[columnId] = header;
    }

    if (content !== undefined && contentFloorCap !== undefined) {
      contentFloors[columnId] = Math.min(content.typical, contentFloorCap);
    }
  }

  return {
    fits,
    contentWidths,
    headerWidths,
    contentFloors,
    controlWidths
  };
}

/**
 * Whether the rows drawn are those a fit was taken of, or go on from them: the ids held are the
 * first of the drawn ones, in order. Rows drawn where none was held go on from nothing.
 */
function goesOnFrom(held: readonly string[], drawn: readonly string[]): boolean {
  return (held.length > 0 || drawn.length === 0) && held.every((id, index) => id === drawn[index]);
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
  const targets = autosizeTargets(columns, columnSizing, minSizeFromHeader, controlSize);
  // A table that fits nothing and injects no column pays for no observer, no listener and no pass
  // over its cells.
  const enabled = targets.length > 0;
  const fontsVersion = useFontsVersion(enabled);
  const signature = JSON.stringify([targets, appearance, fontsVersion]);
  const [widths, setWidths] = useState(NO_WIDTHS);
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

    const measured = measureColumnWidths(main, targets);

    setWidths(previous => mergeWidths(previous, measured, targets, mode));
  });

  useLayoutEffect(() => {
    if (!enabled) {
      view.current = null;
      setWidths(NO_WIDTHS);

      return;
    }

    const rowIds = rows.map(row => row.id);
    const sameView = view.current !== null
      && view.current.columns === columns
      && view.current.signature === signature
      && goesOnFrom(view.current.rowIds, rowIds);

    view.current = {
      columns,
      signature,
      rowIds
    };
    fit(sameView ? "widen" : "refit");
  }, [enabled, main, columns, rows, signature, fit]);

  useFitsBetweenRenders({
    enabled,
    main,
    viewport,
    virtualized,
    widths,
    awaitingLayout,
    fit
  });

  // eslint-disable-next-line @eslint-react/exhaustive-deps -- `signature` encodes `targets`, whose array is new each render
  return useMemo(() => byUse(widths, targets), [widths, signature]);
}
