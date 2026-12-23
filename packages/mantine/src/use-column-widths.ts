import type { RowData } from "@tanstack/react-table";

import type { ContentWidths } from "./column-autosize";
import type { Column, TableInstance } from "./types";
import type { AutosizeWidths } from "./use-autosize-widths";

/**
 * The width engine (docs/sizing.md#column-widths): every visible leaf column resolves to an exact
 * integer pixel width, so the rendered width, the specified width, and the pinned-offset basis are one
 * number system — the browser never redistributes anything.
 *
 * The model is flexbox's, over TanStack's three sizes. A column has
 * - a **basis**, the width it wants: its fitted content under `meta.autosize`, else its `size`, else
 * its minimum;
 * - a **minimum**, its `minSize` raised to what was measured of its header and its content where it
 * asks (`meta.minSizeFromHeader`, `meta.minSizeFromContent`), and a **maximum**, its `maxSize`, which
 * wins over everything else;
 * - a share in the room the table has to spare, `meta.grow`;
 * - and where the table has too little, whether it gives way down to its minimum, `meta.shrink`.
 * A width the user gave a column is the user's: it is clamped by the declared bounds alone, and
 * neither grows nor shrinks.
 *
 * The columns stand at their bases, those that shrink at their minimums, and the room beyond that is
 * given out in three steps: to the columns that shrink, equally, until each has its basis; to those
 * that grow and still cut a cell, equally, until none does; and the rest to those that grow, by their
 * shares, up to each maximum. What no column may take is the filler, an empty col between the
 * scrolling columns and the end-pinned ones that every row carries a cell of, so the table still
 * spans the viewport (docs/sizing.md#the-filler). Where there is no room to give out, the table
 * overflows into horizontal scroll.
 *
 * Author sizing comes from the raw-definition registry (`rawColumnSizing`), never from
 * `column.columnDef` — TanStack merges `size: 150, minSize: 20` defaults into every resolved
 * definition, which would make "unsized" unrepresentable.
 */
import { useCallback, useLayoutEffect, useMemo, useState } from "react";

import { isInternalColumn, rawColumnSizing } from "./build-columns";

/**
 * The minimum of a column that declares none and whose content says none, in pixels; and the basis a
 * share of 1 stands for, so that `meta.grow: 1` is the share of an unsized column that declares nothing.
 */
const DEFAULT_MIN_SIZE = 80;

export interface ColumnWidthSpec {
  id: string;
  /**
   * What the column's rendered content needs, for a column under `meta.autosize` that has been
   * measured (`use-autosize-widths.ts`).
   */
  fit: ContentWidths | undefined;
  /**
   * What was measured of the column's header, as far as it asks never to be narrower
   * (`meta.minSizeFromHeader`).
   */
  headerFloor: number | undefined;
  /**
   * What was measured of the column's widest cell, as far as it asks never to be narrower
   * (`meta.minSizeFromContent`).
   */
  contentFloor: number | undefined;
  size: number | undefined;
  minSize: number | undefined;
  maxSize: number | undefined;
  /**
   * The column's own word on its share of the room to spare, else the table's; `undefined` where
   * neither says one.
   */
  grow: boolean | number | undefined;
  shrink: boolean;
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
 * A column as the room is given out: where it stands with none to spare, and how far each step may
 * take it.
 */
interface ColumnTrack {
  id: string;
  /**
   * Its least where it shrinks, else its basis.
   */
  floor: number;
  basis: number;
  /**
   * The width that cuts none of its cells: past the basis only for a fitted column that truncates.
   */
  whole: number;
  max: number;
  /**
   * Its share of the room to spare, in pixels of basis; `undefined` where nobody said one.
   */
  share: number | undefined;
  /**
   * It has a width of its own, fitted or declared.
   */
  sized: boolean;
}

/**
 * The track of a width the user gave: the declared bounds clamp it, and nothing moves it.
 */
function resizedTrack({
  id,
  minSize,
  maxSize
}: ColumnWidthSpec, resized: number): ColumnTrack {
  const width = clampWidth(resized, minSize, maxSize);

  return {
    id,
    floor: width,
    basis: width,
    whole: width,
    max: width,
    share: 0,
    sized: true
  };
}

function columnTrack(column: ColumnWidthSpec): ColumnTrack {
  const { id, maxSize } = column;
  const declared = finiteNumber(column.minSize);
  const contentFloor = finiteNumber(column.contentFloor);
  const minimum = Math.max(declared ?? 0, contentFloor ?? 0, finiteNumber(column.headerFloor) ?? 0);
  // Where a column that wants no width of its own stands, and one that shrinks stops. A floor taken
  // from the content stands in for the default, which only guesses at one.
  const least = Math.max(minimum, declared === undefined && contentFloor === undefined ? DEFAULT_MIN_SIZE : 0);
  const wanted = finiteNumber(column.fit?.typical) ?? finiteNumber(column.size);
  const basis = clampWidth(wanted ?? least, minimum, maxSize);

  return {
    id,
    floor: column.shrink ? clampWidth(Math.min(least, basis), 0, maxSize) : basis,
    basis,
    whole: Math.max(basis, clampWidth(column.fit?.widest ?? 0, 0, maxSize)),
    max: normalizedBound(maxSize) ?? Infinity,
    share: column.grow === undefined ? undefined : Math.max(0, finiteNumber(Number(column.grow)) ?? 0) * DEFAULT_MIN_SIZE,
    sized: wanted !== undefined
  };
}

/**
 * The columns that take the room to spare: those with a share of their own; those that have no
 * width of their own and say nothing of it, by their bases; and where the table has neither, every
 * column that says nothing, by its basis, so that the table fills its viewport and keeps the ratios
 * its widths were written in.
 */
function growingTracks(tracks: ColumnTrack[]): ColumnTrack[] {
  const growing = tracks.filter(({ share, sized }) => share === undefined ? !sized : share > 0);

  return growing.length > 0 ? growing : tracks.filter(({ share }) => share === undefined);
}

interface RoomRecipient {
  id: string;
  weight: number;
  max: number;
}

/**
 * Weighted water-filling over integer pixels. Recipients that reach their max leave the active set and
 * the remaining room is given out again over those that can still grow. Answers what none of them
 * could take: every one stands at its max then.
 */
function giveRoom(byId: Record<string, number>, recipients: RoomRecipient[], room: number): number {
  let remaining = room;

  while (remaining > 0) {
    const active = recipients.filter(recipient => byId[recipient.id]! < recipient.max);

    if (active.length === 0) {
      return remaining;
    }

    const positiveWeightTotal = active.reduce((total, recipient) => total + recipient.weight, 0);
    // Bases of zero are no measure of one another.
    const equal = positiveWeightTotal === 0;
    const weightTotal = equal ? active.length : positiveWeightTotal;
    let given = 0;

    for (const recipient of active) {
      const current = byId[recipient.id]!;
      const weight = equal ? 1 : recipient.weight;
      const share = Math.min(recipient.max - current, Math.floor((remaining * weight) / weightTotal));

      if (share > 0) {
        byId[recipient.id] = current + share;
        given += share;
      }
    }

    remaining -= given;

    // Every proportional share rounded to zero. Hand the integer remainder out in display order;
    // this preserves the engine's established "remainder to the first columns" determinism. There
    // are fewer pixels left than active columns, else a share would have come to one.
    if (given === 0) {
      for (const recipient of active.slice(0, remaining)) {
        byId[recipient.id]! += 1;
      }

      return 0;
    }
  }

  return 0;
}

/**
 * The tracks as recipients of equal parts, each until it stands at its `limit`.
 */
function equallyUpTo(tracks: ColumnTrack[], limit: "basis" | "whole"): RoomRecipient[] {
  return tracks.map(track => {
    return {
      id: track.id,
      weight: 1,
      max: track[limit]
    };
  });
}

export function resolveColumnWidths(
  columns: ColumnWidthSpec[],
  columnSizing: Record<string, number>,
  availableWidth: number
): ColumnWidths {
  const tracks = columns.map(column => {
    const resized = finiteNumber(columnSizing[column.id]);

    return resized === undefined ? columnTrack(column) : resizedTrack(column, resized);
  });
  const growing = growingTracks(tracks);
  const byId = Object.fromEntries(tracks.map(({ id, floor }) => [id, floor]));
  const targetWidth = Number.isFinite(availableWidth) ? Math.max(0, Math.round(availableWidth)) : 0;
  const spare = targetWidth - totalOf(byId);

  // CSS Grid's rule for a `minmax(<minimum>, auto)` track (Level 2, §12.6): equal parts, each track
  // leaving as it reaches its limit, so that the short contents are whole first and the longest is what is
  // cut. The typical cells of all go before the outliers of any, so that one long note does not take the
  // room of every other column.
  const pastBases = giveRoom(byId, equallyUpTo(tracks, "basis"), spare);
  const pastContent = giveRoom(byId, equallyUpTo(growing, "whole"), pastBases);

  giveRoom(byId, growing.map(({
    id,
    basis,
    share,
    max
  }) => {
    return {
      id,
      weight: share ?? basis,
      max
    };
  }), pastContent);

  const total = totalOf(byId);

  return {
    byId,
    total,
    filler: Math.max(0, targetWidth - total)
  };
}

function totalOf(byId: Record<string, number>): number {
  return Object.values(byId).reduce((total, width) => total + width, 0);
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
  /**
   * What the table says of the share of every column that says nothing of its own (`columnGrow`).
   */
  columnGrow: boolean | undefined;
  /**
   * The injected columns' width before their cells are measured, from the table's `size`, for
   * every bound an override left unsaid.
   */
  injectedWidth: number;
  /**
   * What was measured of the columns' content and headers (`use-autosize-widths.ts`).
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
    columnGrow,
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
        const { meta } = column.columnDef;

        if (isInternalColumn(column.id)) {
          const held = autosizeWidths.controlWidths[column.id] ?? injectedWidth;

          return {
            id: column.id,
            fit: undefined,
            headerFloor: undefined,
            contentFloor: undefined,
            size: raw?.size ?? held,
            minSize: raw?.minSize ?? held,
            maxSize: raw?.maxSize ?? held,
            // A control is as wide as it is drawn, whatever the table has to spare.
            grow: meta?.grow ?? false,
            shrink: meta?.shrink === true
          };
        }

        return {
          id: column.id,
          fit: autosizeWidths.fits[column.id],
          headerFloor: autosizeWidths.headerFloors[column.id],
          contentFloor: autosizeWidths.contentFloors[column.id],
          size: raw ? raw.size ?? defaultColumn?.size : column.columnDef.size,
          minSize: raw ? raw.minSize ?? defaultColumn?.minSize : column.columnDef.minSize,
          maxSize: raw ? raw.maxSize ?? defaultColumn?.maxSize : column.columnDef.maxSize,
          grow: meta?.grow ?? columnGrow,
          shrink: meta?.shrink === true
        };
      });

      return resolveColumnWidths(specs, columnSizing, widths.available);
    },
    [columns, columnSizing, widths.available, columnGrow, defaultColumn, injectedWidth, autosizeWidths]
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
