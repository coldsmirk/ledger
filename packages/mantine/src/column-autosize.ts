import type { ColumnSizingState } from "@tanstack/react-table";

import type { ResizerSpec } from "./use-column-resize";

import { ownElements } from "./own-elements";

/**
 * Measuring columns by what they draw (docs/sizing.md#measured-widths) — one measurement behind
 * each of its uses: the resizer's double-click, which writes the fit as a `columnSizing` entry,
 * `meta.autosize`, whose column wants its content's width as the content changes, and
 * `meta.minSizeFromHeader` and `meta.minSizeFromContent`, which keep a column from being narrower than
 * its header or its widest cell — and the injected columns, which are as wide as the controls they
 * hold (`use-autosize-widths.ts`).
 *
 * What is measured is what the column has to hold: the header cell, every RENDERED body cell —
 * under virtualization that is the current window, the industry contract for autosize (unrendered
 * rows have no boxes to measure) — and the footer cell, which is rendered content like any other.
 * An injected column draws the same control in every row, so one row's speaks for them all.
 * A cell that spans columns (a merged body cell, a footer total, a detail panel) says nothing about
 * the width of any one of them, and a cell holding an editor is as wide as the editor makes
 * itself, not as its value; neither is measured.
 *
 * A content cell is measured out of the table's layout: for the pass it is a block as wide as its
 * content (`display: block; width: max-content`, no wrapping), so its width is the content's, in
 * whichever direction that lies. Read in place, a cell is never narrower than its column — a fixed
 * table lays every cell at the column's width, and a truncating span clips at it — so a fit could
 * only ever widen a column. Every cell of every column is switched first and read afterwards, so a
 * pass costs one reflow however many columns it fits, and each cell gets its own inline styles back
 * before anything paints.
 */

/**
 * What rounding may have taken from a measured width: boxes answer in whole pixels, and text a fraction of
 * one short of its column ends in an ellipsis.
 */
const ROUNDING_PX = 1;

/**
 * Breathing room over the tightest fit — content flush against the column edge reads clipped.
 */
const BREATHING_ROOM_PX = 7;

/**
 * Reserved for the hover-revealed header actions overlay (the filter button) so a fit does not
 * park the resize handle underneath it.
 */
const HEADER_ACTIONS_ALLOWANCE_PX = 28;

/**
 * Tukey's fence: a value past the third quartile by more than this many interquartile ranges is an
 * outlier. 1.5 is Tukey's own constant and MUI X's `outliersFactor` default.
 */
const OUTLIER_FACTOR = 1.5;

/**
 * What a measurement holds: the whole column's content — its header, its rendered body cells and
 * its footer — its header alone, or an injected column's controls (docs/sizing.md#injected-columns).
 */
export type AutosizeExtent = "content" | "header" | "control";

export interface AutosizeTarget {
  columnId: string;
  extent: AutosizeExtent;
  /**
   * The column carries a filter control, so the header reserves room for the hover overlay.
   */
  hasFilter: boolean;
  /**
   * The column clips with an ellipsis and a tooltip (`meta.truncate`), so its body fits its typical
   * content and leaves the outliers to the ellipsis. Every other column fits its widest cell: with
   * nothing to say what was cut, a clipped badge or figure is information lost.
   */
  truncate: boolean;
  /**
   * The width of a `control` column's content where none of its rendered cells holds any.
   */
  emptyContent?: number;
}

/**
 * Linear interpolation between closest ranks (Hyndman–Fan type 7, the spreadsheet and NumPy
 * default) over ascending `sorted`.
 */
function quantile(sorted: readonly number[], p: number): number {
  const rank = (sorted.length - 1) * p;
  const lower = Math.floor(rank);
  const below = sorted[lower]!;
  const above = sorted[Math.min(lower + 1, sorted.length - 1)]!;

  return below + (rank - lower) * (above - below);
}

/**
 * The widest of `values` within Tukey's upper fence (Q3 + 1.5 × IQR) — the width that holds every
 * value but the outliers. A set too uniform to have any (IQR 0) fences at its common value, so a
 * single long value among identical ones is still the outlier it reads as.
 */
export function fencedMax(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }

  const sorted = values.toSorted((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const fence = q3 + OUTLIER_FACTOR * (q3 - q1);

  return sorted.findLast(value => value <= fence) ?? sorted[0]!;
}

/**
 * Computed lengths always resolve to `Npx`; strip the unit before coercing.
 */
function asPx(value: string): number {
  return Number(value.replace("px", "")) || 0;
}

function horizontalPadding(element: HTMLElement): number {
  const style = getComputedStyle(element);

  return asPx(style.paddingInlineStart) + asPx(style.paddingInlineEnd);
}

/**
 * What an element's own borders take of its column, which its `scrollWidth` leaves out.
 */
function horizontalBorders(element: HTMLElement): number {
  const { borderInlineStartWidth, borderInlineEndWidth } = getComputedStyle(element);

  return asPx(borderInlineStartWidth) + asPx(borderInlineEndWidth);
}

function headerCellWidth(th: HTMLElement, hasFilter: boolean): number {
  // The label's truncate span clips its own overflow, so the th box never reports the full
  // text — read the span, then re-add the chrome around it.
  const labelText = th.querySelector<HTMLElement>(":scope .ledger-header-label [data-truncate]");

  if (!labelText) {
    return th.scrollWidth + horizontalBorders(th);
  }

  const indicator = th.querySelector<HTMLElement>(":scope .ledger-sort-indicator");
  const indicatorWidth = indicator ? indicator.offsetWidth + 6 : 0;

  return labelText.scrollWidth
    + indicatorWidth
    + horizontalPadding(th)
    + horizontalBorders(th)
    + (hasFilter ? HEADER_ACTIONS_ALLOWANCE_PX : 0);
}

/**
 * A width measured of what a column draws, as its column may take it.
 */
export interface MeasuredWidth {
  /**
   * The least that cuts none of it.
   */
  tight: number;
  /**
   * With the breathing room it has as long as that alone would not scroll the table (`column-widths.ts`).
   */
  roomy: number;
}

/**
 * The two forms of a width measured `tight`, neither past `most`.
 */
export function measuredWidth(tight: number, most = Infinity): MeasuredWidth {
  return { tight: Math.min(tight, most), roomy: Math.min(tight + BREATHING_ROOM_PX, most) };
}

/**
 * What a column's rendered content needs: its header, its body cells and its footer together.
 */
export interface ContentWidths<Width> {
  /**
   * With the outliers of a column that truncates left out.
   */
  typical: Width;
  /**
   * With every cell held.
   */
  widest: Width;
}

/**
 * What a pass measured of a column, in integer pixels: the least that cuts nothing, before any breathing
 * room and the column's own `minSize`/`maxSize`, which are the caller's to apply.
 */
export interface MeasuredColumn {
  /**
   * The header alone, where the table draws one.
   */
  header: number | undefined;
  /**
   * The whole of it, for a `content` target.
   */
  content: ContentWidths<number> | undefined;
  /**
   * For a `control` target: its widest control between the cells' own inline padding and borders, exactly,
   * so that a control begins where a cell's words do.
   */
  control: number | undefined;
}

interface MeasuredCells {
  target: AutosizeTarget;
  header: HTMLElement | undefined;
  body: HTMLTableCellElement[];
  footer: HTMLTableCellElement[];
}

function contentCells(main: HTMLElement, region: string, selector: string): HTMLTableCellElement[] {
  return ownElements<HTMLTableCellElement>(main, `:scope ${region} ${selector}`)
    .filter(cell => cell.colSpan <= 1 && !Object.hasOwn(cell.dataset, "editing"));
}

/**
 * The body cells `target` is measured by: every rendered one, or, of a column of controls, the first
 * that draws one — each row draws the same, and a row with nothing to open draws none.
 */
function bodyCells(main: HTMLElement, { extent }: AutosizeTarget, selector: string): HTMLTableCellElement[] {
  if (extent === "header") {
    return [];
  }

  const cells = contentCells(main, ".ledger-tbody", selector);

  if (extent === "content") {
    return cells;
  }

  // Where no row draws one, the first cell still says the padding.
  const first = Math.max(0, cells.findIndex(cell => cell.hasChildNodes()));

  return cells.slice(first, first + 1);
}

/**
 * The least whole number of pixels that holds content read as `width`.
 */
function holding(width: number): number {
  return Math.round(width) + ROUNDING_PX;
}

/**
 * The widest control of `cells` between their padding and borders. Read from each cell's layout box:
 * its `scrollWidth` also takes in what a control paints past itself, as a checkbox's hidden tick does.
 */
function controlWidth(cells: readonly HTMLElement[], emptyContent: number): number {
  const drawn = cells.map(cell => {
    const around = horizontalPadding(cell) + horizontalBorders(cell);

    return { content: cell.offsetWidth - around, around };
  });
  const content = Math.max(0, ...drawn.map(cell => cell.content));

  return Math.ceil((content || emptyContent) + Math.max(0, ...drawn.map(cell => cell.around)));
}

/**
 * What each of `cells` needs, cells of one column in one region: they draw the same borders, so the first
 * speaks for them all.
 */
function cellWidths(cells: readonly HTMLElement[]): number[] {
  const borders = cells[0] === undefined ? 0 : horizontalBorders(cells[0]);

  return cells.map(cell => holding(cell.scrollWidth + borders));
}

/**
 * What one column's cells come to, read while they stand at their content's width.
 */
function readColumn({
  target,
  header: headerCell,
  body,
  footer
}: MeasuredCells): MeasuredColumn {
  if (target.extent === "control") {
    const held = [...headerCell ? [headerCell] : [], ...body, ...footer];

    return {
      header: undefined,
      content: undefined,
      control: controlWidth(held, target.emptyContent ?? 0)
    };
  }

  const header = headerCell && holding(headerCellWidth(headerCell, target.hasFilter));

  if (target.extent === "header") {
    return {
      header,
      content: undefined,
      control: undefined
    };
  }

  const bodyWidths = cellWidths(body);
  // The header and the footer are one cell each, never a crowd to find outliers in: a fit that
  // clips either is no fit.
  const held = Math.max(header ?? 0, ...cellWidths(footer));
  const widest = Math.max(held, ...bodyWidths);

  return {
    header,
    content: { typical: target.truncate ? Math.max(held, fencedMax(bodyWidths)) : widest, widest },
    control: undefined
  };
}

/**
 * The widths each target's rendered extent needs. A column with nothing rendered (one a column
 * window left out) has no entry.
 */
export function measureColumnWidths(main: HTMLElement, targets: readonly AutosizeTarget[]): Map<string, MeasuredColumn> {
  const columns: MeasuredCells[] = targets.map(target => {
    const selector = `[data-ledger-column-id="${CSS.escape(target.columnId)}"]`;

    // Under grouped headers the column's id also stands on each empty cell above its own, which is as
    // wide as the column and holds nothing.
    const headerCells = ownElements(main, `:scope .ledger-header ${selector}`);

    return {
      target,
      header: headerCells.at(-1),
      body: bodyCells(main, target, selector),
      footer: target.extent === "header" ? [] : contentCells(main, ".ledger-footer", selector)
    };
  });
  const headers = columns.map(column => column.header).filter(header => header !== undefined);
  // A control column's header is a control like its cells', measured as they are.
  const contents = columns.flatMap(column => [
    ...column.target.extent === "control" && column.header !== undefined ? [column.header] : [],
    ...column.body,
    ...column.footer
  ]);
  const cells = [...new Set([...headers, ...contents])];

  // Write phase, then read phase — the whole pass costs one reflow.
  const previous = cells.map(cell => {
    return {
      display: cell.style.display,
      whiteSpace: cell.style.whiteSpace,
      width: cell.style.width
    };
  });

  for (const cell of cells) {
    cell.style.whiteSpace = "nowrap";
  }

  for (const cell of contents) {
    cell.style.display = "block";
    cell.style.width = "max-content";
  }

  const widths = new Map<string, MeasuredColumn>();

  for (const column of columns) {
    if (column.header || column.body.length > 0 || column.footer.length > 0) {
      widths.set(column.target.columnId, readColumn(column));
    }
  }

  for (const [index, cell] of cells.entries()) {
    const styles = previous[index];

    cell.style.display = styles?.display ?? "";
    cell.style.whiteSpace = styles?.whiteSpace ?? "";
    cell.style.width = styles?.width ?? "";
  }

  return widths;
}

export interface AutosizeSpec extends Omit<AutosizeTarget, "extent">, Pick<ResizerSpec, "minSize" | "maxSize"> {}

/**
 * The resizer's double-click: fit the column once, breathing room included, and write the fit through
 * `columnSizing`, clamped like an interactive resize. The column, its constraints and whether it carries
 * a filter all arrive from the render that put the handle on screen, for the reason `use-column-resize.ts`
 * gives.
 */
export function autosizeColumn(
  setColumnSizing: (updater: (previous: ColumnSizingState) => ColumnSizingState) => void,
  {
    minSize,
    maxSize,
    ...target
  }: AutosizeSpec,
  main: HTMLElement
): void {
  const fitted = measureColumnWidths(main, [{ ...target, extent: "content" }]).get(target.columnId)?.content?.typical;

  if (fitted === undefined) {
    return;
  }

  const next = Math.min(Math.max(measuredWidth(fitted).roomy, minSize), maxSize());

  setColumnSizing(previous => previous[target.columnId] === next ? previous : { ...previous, [target.columnId]: next });
}
