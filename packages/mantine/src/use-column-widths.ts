import type { RowData } from "@tanstack/react-table";

import type { ColumnLayout } from "./column-layout";
import type { ColumnWidths, ColumnWidthSpec } from "./column-widths";
import type { Column, TableInstance } from "./types";
import type { AutosizeWidths } from "./use-autosize-widths";

/**
 * The widths of a table's columns (docs/sizing.md#column-widths): what the definitions and the
 * measured cells say of each, given to the width engine (`column-widths.ts`) with the room there is,
 * and worked out from the layout on screen (`column-layout.ts`).
 *
 * Author sizing comes from the raw-definition registry (`rawColumnSizing`), never from
 * `column.columnDef` — TanStack merges `size: 150, minSize: 20` defaults into every resolved
 * definition, which would make "unsized" unrepresentable.
 */
import { useCallback, useLayoutEffect, useMemo, useState } from "react";

import { isInternalColumn, rawColumnSizing } from "./build-columns";
import { layOutColumns } from "./column-layout";
import { leadingNumber } from "./utils";

/**
 * Resolve `tableMinWidth` to pixels. Numbers are pixels; strings are resolved through the
 * body table's computed style (the browser turns rem/em into px there).
 */
function minWidthPx(tableMinWidth: number | string | undefined, viewport: HTMLElement | null): number {
  if (tableMinWidth === undefined) {
    return 0;
  }

  if (typeof tableMinWidth === "number") {
    return Number.isFinite(tableMinWidth) ? tableMinWidth : 0;
  }

  const tableElement = viewport?.querySelector("table");

  if (!tableElement) {
    return leadingNumber(tableMinWidth);
  }

  return leadingNumber(getComputedStyle(tableElement).minWidth);
}

/**
 * The width the columns are laid out in, `tableMinWidth` at least, and the viewport's own, both `0`
 * before there is a layout. A table that loses its layout for a while, in a hidden tab or a collapsed
 * panel, keeps the room it had: its reader comes back to the widths they left.
 */
function useRoom(viewport: HTMLElement | null, tableMinWidth: number | string | undefined): { available: number; viewport: number } {
  const [room, setRoom] = useState({ available: 0, viewport: 0 });

  const measure = useCallback(() => {
    if (!viewport) {
      return;
    }

    const inner = Math.max(0, Math.round(viewport.clientWidth));
    const available = Math.max(inner, minWidthPx(tableMinWidth, viewport));

    setRoom(previous => {
      const isHidden = inner === 0 && previous.viewport > 0;

      return isHidden || (previous.available === available && previous.viewport === inner)
        ? previous
        : { available, viewport: inner };
    });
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

  return room;
}

export interface ColumnWidthsInput<TData extends RowData> {
  /**
   * Visible leaf columns in DISPLAY order (pinned-aware) — the same order the colgroup renders.
   */
  columns: Array<Column<TData, unknown>>;
  /**
   * How many of them, the last ones, are pinned to the end.
   */
  pinnedEndCount: number;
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

/**
 * An injected column: as wide as the control it holds, each bound an override's where it sets one. It is
 * as wide as it is drawn whatever the table has to spare, unless the override grows.
 */
function injectedSpec<TData extends RowData>({ id, columnDef }: Column<TData, unknown>, held: number): ColumnWidthSpec {
  const raw = rawColumnSizing(columnDef);

  return {
    id,
    fit: undefined,
    headerFloor: undefined,
    contentFloor: undefined,
    size: raw?.size ?? held,
    minSize: raw?.minSize ?? held,
    maxSize: raw?.maxSize ?? held,
    grow: columnDef.meta?.grow ?? false,
    shrink: columnDef.meta?.shrink === true
  };
}

/**
 * The columns' widths, of one identity while the numbers are the same, and the layout they were worked out
 * in, to work others out from.
 */
export function useColumnWidths<TData extends RowData>(
  table: TableInstance<TData>,
  {
    columns,
    pinnedEndCount,
    viewport,
    tableMinWidth,
    columnGrow,
    injectedWidth,
    autosizeWidths
  }: ColumnWidthsInput<TData>
): { widths: MeasuredColumnWidths; layout: ColumnLayout } {
  const room = useRoom(viewport, tableMinWidth);
  const { columnSizing } = table.state;
  const { defaultColumn } = table.options;

  const specs = useMemo(
    () => columns.map<ColumnWidthSpec>(column => {
      const { id, columnDef } = column;

      if (isInternalColumn(id)) {
        return injectedSpec(column, autosizeWidths.controlWidths[id] ?? injectedWidth);
      }

      const raw = rawColumnSizing(columnDef);

      return {
        id,
        fit: autosizeWidths.fits[id],
        headerFloor: autosizeWidths.headerFloors[id],
        contentFloor: autosizeWidths.contentFloors[id],
        size: raw ? raw.size ?? defaultColumn?.size : columnDef.size,
        minSize: raw ? raw.minSize ?? defaultColumn?.minSize : columnDef.minSize,
        maxSize: raw ? raw.maxSize ?? defaultColumn?.maxSize : columnDef.maxSize,
        grow: columnDef.meta?.grow ?? columnGrow,
        shrink: columnDef.meta?.shrink === true
      };
    }),
    [columns, columnGrow, defaultColumn, injectedWidth, autosizeWidths]
  );
  const [layout, setLayout] = useState<ColumnLayout>();
  const next = layOutColumns(layout, {
    columns: specs,
    pinnedEndCount,
    columnSizing,
    available: room.available,
    view: autosizeWidths.view
  });

  // Set as it renders, so that the next render works from this one, and no frame shows another.
  if (next !== layout) {
    setLayout(next);
  }

  const resolved = next.widths;

  /* Stable identity while the numbers are unchanged — downstream memos depend on it. */
  const signature = JSON.stringify([resolved.total, resolved.filler, room.viewport, Object.entries(resolved.byId)]);
  const widths = useMemo(
    () => {
      return { ...resolved, viewportWidth: room.viewport };
    },
    // eslint-disable-next-line @eslint-react/exhaustive-deps -- `signature` fully encodes `resolved` and `room.viewport`
    [signature]
  );

  return { widths, layout: next };
}
