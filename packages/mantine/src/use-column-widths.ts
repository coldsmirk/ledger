import type { RowData } from "@tanstack/react-table";

import type { ContentWidths } from "./column-autosize";
import type { Column, ColumnStretch, TableInstance } from "./types";
import type { AutosizeWidths } from "./use-autosize-widths";

/**
 * The width engine (docs/sizing.md): every visible leaf column resolves to an exact integer
 * pixel width, so the rendered width, the specified width, and the pinned-offset basis are one
 * number system — the browser never redistributes anything.
 *
 * Rules, in order:
 * - a column's minimum is its declared `minSize`, raised to its measured header where it asks
 * never to be narrower than it (`meta.minSizeFromHeader`), and to its measured typical content
 * where it asks never to be narrower than that, up to a cap (`meta.minSizeFromContent`) — except
 * under a user's resize, which the declared bounds alone clamp;
 * - a column with an explicit width (user-resized `columnSizing` entry, else its fitted content
 * width under `meta.autosize`, else the author's `size`, else `defaultColumn.size`) is fixed at
 * that width, clamped to its minimum and its declared max;
 * - a column without one is a grow column with basis `minSize ?? 80`, or, where its content's floor
 * is measured, that floor; container surplus goes first to the grow columns that ask for their
 * content (`meta.growToContentFirst`), in equal shares until each holds its typical cells, then
 * until each holds all of them; when the container is too small every grow column falls back to its
 * basis and the table overflows into horizontal scroll;
 * - what is left goes, under `columnStretch: "grow"`, to every grow column proportionally to the
 * bases (integer floor, remainder in display order), and, with no grow columns at all, over every
 * column; under `"equal"`, to every column in equal parts but those a user resized and the injected
 * ones; always up to each maxSize. Hard maximums win over filling the viewport: what no column may take is the filler,
 * an empty col between the scrolling columns and the end-pinned ones that every row carries a
 * cell of, so the table still spans the viewport (docs/sizing.md#the-filler).
 *
 * Author sizing comes from the raw-definition registry (`rawColumnSizing`), never from
 * `column.columnDef` — TanStack merges `size: 150, minSize: 20` defaults into every resolved
 * definition, which would make "unsized" unrepresentable.
 */
import { useCallback, useLayoutEffect, useMemo, useState } from "react";

import { isInternalColumn, rawColumnSizing } from "./build-columns";

/**
 * Grow basis for columns that declare neither `size` nor `minSize`.
 */
const DEFAULT_FLEX_BASIS = 80;

export interface ColumnWidthSpec {
  id: string;
  /**
   * The width the column's rendered content needs, for a column under `meta.autosize` that has
   * been measured (`use-autosize-widths.ts`).
   */
  fit: number | undefined;
  /**
   * What the column's rendered content needs, for a grow column that grows to it before it shares
   * in the rest (`meta.growToContentFirst`).
   */
  contentWidths: ContentWidths | undefined;
  /**
   * The column's measured header, for a column that asks never to be narrower than it
   * (`meta.minSizeFromHeader`): a floor under every width but a user's resize.
   */
  headerWidth: number | undefined;
  /**
   * The column's measured typical content, its cap at most, for a column that asks never to be
   * narrower than it (`meta.minSizeFromContent`): a floor under every width but a user's resize,
   * and a grow column's basis where it declares none.
   */
  contentFloor: number | undefined;
  size: number | undefined;
  minSize: number | undefined;
  maxSize: number | undefined;
}

export interface ColumnWidths {
  /**
   * Resolved width per visible leaf column id, integer pixels.
   */
  byId: Record<string, number>;
  /**
   * Sum of all resolved widths.
   */
  total: number;
  /**
   * What the columns leave of the width they are laid out in — nonzero only where every column
   * that could take a share of the surplus reached its `maxSize`. The table's exact width is
   * `total + filler`.
   */
  filler: number;
}

function finiteNumber(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) ? value : undefined;
}

function normalizedBound(value: number | undefined): number | undefined {
  const finite = finiteNumber(value);

  return finite === undefined ? undefined : Math.max(0, Math.round(finite));
}

function clampWidth(value: number, min: number | undefined, max: number | undefined): number {
  const rounded = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;

  return Math.min(
    Math.max(rounded, normalizedBound(min) ?? 0),
    normalizedBound(max) ?? Number.MAX_SAFE_INTEGER
  );
}

/**
 * The column's declared `minSize`, raised to what was measured of its header and content where it
 * holds them.
 */
function measuredMinSize(column: ColumnWidthSpec): number | undefined {
  const floors = [column.headerWidth, column.contentFloor]
    .map(width => finiteNumber(width))
    .filter(width => width !== undefined);

  return floors.length === 0 ? column.minSize : Math.max(...floors, finiteNumber(column.minSize) ?? 0);
}

interface SurplusRecipient {
  id: string;
  weight: number;
  max: number | undefined;
}

/**
 * Weighted water-filling over integer pixels. Recipients that hit their max leave the active set and
 * the remaining space is redistributed over those that can still grow. Answers what none of them
 * could take: every one stands at its max then.
 */
function distributeSurplus(
  byId: Record<string, number>,
  recipients: SurplusRecipient[],
  surplus: number
): number {
  let remaining = surplus;

  while (remaining > 0) {
    const active = recipients.filter(
      recipient => recipient.max === undefined || byId[recipient.id]! < recipient.max
    );

    if (active.length === 0) {
      return remaining;
    }

    const positiveWeightTotal = active.reduce(
      (total, recipient) => total + Math.max(0, recipient.weight),
      0
    );
    const equalWeight = positiveWeightTotal === 0;
    const weightTotal = equalWeight ? active.length : positiveWeightTotal;
    let distributed = 0;

    for (const recipient of active) {
      const current = byId[recipient.id]!;
      const capacity = recipient.max === undefined
        ? Infinity
        : recipient.max - current;
      const weight = equalWeight ? 1 : Math.max(0, recipient.weight);
      const share = Math.min(capacity, Math.floor((remaining * weight) / weightTotal));

      if (share > 0) {
        byId[recipient.id] = current + share;
        distributed += share;
      }
    }

    remaining -= distributed;

    // Every proportional share rounded to zero. Hand the integer remainder out in display order;
    // this preserves the engine's established "remainder to the first columns" determinism. There
    // are fewer pixels left than active columns, else a share would have come to one.
    if (distributed === 0) {
      for (const recipient of active.slice(0, remaining)) {
        byId[recipient.id]! += 1;
      }

      return 0;
    }
  }

  return 0;
}

/**
 * Who takes what the content leaves: the grow columns by their bases — every column where none
 * grows — or, under `"equal"`, every column in equal parts but those a user resized and the injected
 * ones.
 */
function restRecipients(
  columns: ColumnWidthSpec[],
  columnSizing: Record<string, number>,
  byId: Record<string, number>,
  growColumns: SurplusRecipient[],
  columnStretch: ColumnStretch
): SurplusRecipient[] {
  if (columnStretch === "grow" && growColumns.length > 0) {
    return growColumns;
  }

  const takers = columnStretch === "grow"
    ? columns
    : columns.filter(column => !isInternalColumn(column.id) && finiteNumber(columnSizing[column.id]) === undefined);

  return takers.map(column => {
    return {
      id: column.id,
      weight: columnStretch === "grow" ? byId[column.id] ?? 0 : 1,
      max: normalizedBound(column.maxSize)
    };
  });
}

export function resolveColumnWidths(
  columns: ColumnWidthSpec[],
  columnSizing: Record<string, number>,
  availableWidth: number,
  columnStretch: ColumnStretch = "grow"
): ColumnWidths {
  const byId: Record<string, number> = {};
  const growColumns: SurplusRecipient[] = [];
  const typicalContents: SurplusRecipient[] = [];
  const widestContents: SurplusRecipient[] = [];

  for (const column of columns) {
    const resized = finiteNumber(columnSizing[column.id]);
    const sized = resized ?? finiteNumber(column.fit) ?? finiteNumber(column.size);
    const minSize = resized === undefined ? measuredMinSize(column) : column.minSize;

    if (sized === undefined) {
      // A floor measured from the content stands for the default basis: the column stands as narrow
      // as what it holds.
      const defaultBasis = finiteNumber(column.contentFloor) === undefined ? DEFAULT_FLEX_BASIS : 0;
      const basis = clampWidth(column.minSize ?? defaultBasis, minSize, column.maxSize);
      const max = normalizedBound(column.maxSize);
      byId[column.id] = basis;
      growColumns.push({
        id: column.id,
        weight: basis,
        max
      });

      if (column.contentWidths !== undefined) {
        const { typical, widest } = column.contentWidths;

        typicalContents.push({
          id: column.id,
          weight: 1,
          max: Math.min(typical, max ?? Infinity)
        });
        widestContents.push({
          id: column.id,
          weight: 1,
          max: Math.min(widest, max ?? Infinity)
        });
      }
    } else {
      byId[column.id] = clampWidth(sized, minSize, column.maxSize);
    }
  }

  const baseTotal = columns.reduce((total, column) => total + (byId[column.id] ?? 0), 0);
  const targetWidth = Number.isFinite(availableWidth) ? Math.max(0, Math.round(availableWidth)) : 0;
  const surplus = targetWidth - baseTotal;

  if (surplus > 0) {
    const recipients = restRecipients(columns, columnSizing, byId, growColumns, columnStretch);

    // CSS Grid's rule for a `minmax(<minSize>, auto)` track (Level 2, §12.6), content before anything
    // else: the room is shared equally until each reaches its growth limit. The typical cells of all go
    // before the outliers of any, so that one long note does not take the room of every other column.
    const pastTypical = distributeSurplus(byId, typicalContents, surplus);
    const pastContent = distributeSurplus(byId, widestContents, pastTypical);

    distributeSurplus(byId, recipients, pastContent);
  }

  const total = columns.reduce((sum, column) => sum + (byId[column.id] ?? 0), 0);

  return {
    byId,
    total,
    filler: Math.max(0, targetWidth - total)
  };
}

/**
 * Resolve `tableMinWidth` to pixels. Numbers are pixels; strings are resolved through the
 * body table's computed style (the browser turns rem/em into px there).
 */
function minWidthPx(tableMinWidth: number | string | undefined, viewport: HTMLElement | null): number {
  if (tableMinWidth === undefined) {
    return 0;
  }

  if (typeof tableMinWidth === "number") {
    return tableMinWidth;
  }

  const tableElement = viewport?.querySelector("table");

  if (!tableElement) {
    // eslint-disable-next-line unicorn/prefer-number-coercion -- parses CSS lengths ("60rem"); Number() would yield NaN
    return Number.parseFloat(tableMinWidth) || 0;
  }

  // eslint-disable-next-line unicorn/prefer-number-coercion -- parses the computed "123px" string; Number() would yield NaN
  return Number.parseFloat(getComputedStyle(tableElement).minWidth) || 0;
}

export interface ColumnWidthsInput<TData extends RowData> {
  /**
   * Visible leaf columns in DISPLAY order (pinned-aware) — the same order the colgroup renders.
   */
  columns: Array<Column<TData, unknown>>;
  viewport: HTMLDivElement | null;
  tableMinWidth: number | string | undefined;
  columnStretch: ColumnStretch | undefined;
  /**
   * The injected columns' width before their cells are measured, from the table's `size`, for
   * every bound an override left unsaid.
   */
  injectedWidth: number;
  /**
   * The measured widths (`use-autosize-widths.ts`): the `meta.autosize` columns' fits, the content
   * the `meta.growToContentFirst` columns grow to, and the headers and typical content of the columns
   * that ask never to be narrower than them.
   */
  autosizeWidths: AutosizeWidths;
}

export interface MeasuredColumnWidths extends ColumnWidths {
  /**
   * The scroller viewport's inner width (`viewport.clientWidth`), integer pixels (`0` before
   * layout or in non-browser environments). Distinct from `total + filler`, which expands to
   * `tableMinWidth` or the overflowing columns' sum.
   */
  viewportWidth: number;
}

export function useColumnWidths<TData extends RowData>(
  table: TableInstance<TData>,
  {
    columns,
    viewport,
    tableMinWidth,
    columnStretch,
    injectedWidth,
    autosizeWidths
  }: ColumnWidthsInput<TData>
): MeasuredColumnWidths {
  const [widths, setWidths] = useState({ available: 0, viewport: 0 });

  const measure = useCallback(() => {
    if (!viewport) {
      return;
    }

    const inner = Math.max(0, Math.round(viewport.clientWidth));
    const available = Math.max(inner, minWidthPx(tableMinWidth, viewport));
    setWidths(previous => previous.available === available && previous.viewport === inner
      ? previous
      : { available, viewport: inner });
  }, [viewport, tableMinWidth]);

  /* Pre-paint measurement: the corrected widths land before the first frame is shown. */
  useLayoutEffect(() => {
    measure();

    if (!viewport) {
      return;
    }

    const observer = new ResizeObserver(measure);
    observer.observe(viewport);

    return () => observer.disconnect();
  }, [viewport, measure]);

  const { columnSizing } = table.state;
  const { defaultColumn } = table.options;

  const resolved = useMemo(
    () => {
      const specs = columns.map<ColumnWidthSpec>(column => {
        const raw = rawColumnSizing(column.columnDef);

        if (isInternalColumn(column.id)) {
          const held = autosizeWidths.controlWidths[column.id] ?? injectedWidth;

          return {
            id: column.id,
            fit: undefined,
            contentWidths: undefined,
            headerWidth: undefined,
            contentFloor: undefined,
            size: raw?.size ?? held,
            minSize: raw?.minSize ?? held,
            maxSize: raw?.maxSize ?? held
          };
        }

        return {
          id: column.id,
          fit: autosizeWidths.fits[column.id],
          contentWidths: autosizeWidths.contentWidths[column.id],
          headerWidth: autosizeWidths.headerWidths[column.id],
          contentFloor: autosizeWidths.contentFloors[column.id],
          size: raw ? raw.size ?? defaultColumn?.size : column.columnDef.size,
          minSize: raw ? raw.minSize ?? defaultColumn?.minSize : column.columnDef.minSize,
          maxSize: raw ? raw.maxSize ?? defaultColumn?.maxSize : column.columnDef.maxSize
        };
      });

      return resolveColumnWidths(specs, columnSizing, widths.available, columnStretch);
    },
    [columns, columnSizing, widths.available, columnStretch, defaultColumn, injectedWidth, autosizeWidths]
  );

  /* Stable identity while the numbers are unchanged — downstream memos depend on it. */
  const signature = JSON.stringify([resolved.total, resolved.filler, widths.viewport, Object.entries(resolved.byId)]);

  return useMemo(
    () => {
      return { ...resolved, viewportWidth: widths.viewport };
    },
    // eslint-disable-next-line @eslint-react/exhaustive-deps -- `signature` fully encodes `resolved` and `widths.viewport`
    [signature]
  );
}
