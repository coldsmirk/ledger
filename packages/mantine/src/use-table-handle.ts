import type { RowData } from "@tanstack/react-table";
import type { Virtualizer } from "@tanstack/react-virtual";
import type { Ref, RefObject } from "react";

import type { DisplaySnapshot } from "./display-snapshot";
import type { LedgerEditingController } from "./ledger-meta";
import type { DataTableHandle, DataTableScrollOptions, TableInstance } from "./types";
import type { ColumnGeometry } from "./use-column-geometry";

/**
 * The imperative handle (docs/api.md#imperative-handle): scrolling a row, an index or a column
 * into view, the scroll snapshot, and starting or stopping an edit from outside the table.
 */
import { useCallback, useImperativeHandle, useRef } from "react";

import { resolveVirtualDisplayIndex } from "./display-snapshot";
import { warnOnce } from "./env";
import { ownElements } from "./own-elements";
import { captureScrollSnapshot } from "./scroll-snapshot";
import { useEventCallback } from "./utils";

type BodyVirtualizer = Virtualizer<HTMLDivElement, Element>;

export interface TableHandleInput<TData extends RowData> {
  handleRef: Ref<DataTableHandle<TData>> | undefined;
  table: TableInstance<TData>;
  viewportRef: RefObject<HTMLDivElement | null>;
  snapshot: DisplaySnapshot<TData>;
  geometry: ColumnGeometry<TData>;
}

export interface TableHandle {
  scrollRowIntoView: (rowId: string, options?: DataTableScrollOptions) => void;
  /**
   * Brings a row to the top of the body's viewport, moving nothing around the table.
   */
  scrollRowToTop: (rowId: string) => void;
  /**
   * The body's row virtualizer reporting itself, so the handle can scroll through it.
   */
  onVirtualizerChange: (virtualizer: BodyVirtualizer | null) => void;
}

/**
 * Where the viewport scrolls to bring a center column of `width` at `offset` into the `strip` the
 * pinned overlays leave visible, from `current`; `null` where an `auto` scroll finds it in view.
 */
function columnScrollTarget(
  align: NonNullable<DataTableScrollOptions["align"]>,
  {
    offset,
    width,
    strip,
    current
  }: { offset: number; width: number; strip: number; current: number }
): number | null {
  switch (align) {
    case "start": {
      return offset;
    }

    case "end": {
      return offset + width - strip;
    }

    case "center": {
      return offset + (width - strip) / 2;
    }

    default: {
      if (offset >= current && offset + width <= current + strip) {
        return null;
      }

      return offset < current ? offset : offset + width - strip;
    }
  }
}

/**
 * Pure width-engine math, no DOM measurement: the column's offset from the same widths the window
 * uses, against the strip the held columns leave visible. Works with or
 * without a column window — the target column need not be rendered to be reachable.
 */
function scrollColumn<TData extends RowData>(
  element: HTMLDivElement,
  geometry: ColumnGeometry<TData>,
  columnId: string,
  options: DataTableScrollOptions | undefined
): void {
  const {
    columns,
    held,
    heldWidths,
    widths
  } = geometry;
  const index = geometry.displayIndexById.get(columnId);

  // A held column is sticky — always in view, nothing to scroll.
  if (index === undefined || held.start.includes(columnId) || held.end.includes(columnId)) {
    return;
  }

  // Where it stands in what scrolls, from the end of what is held over the start of it.
  let offset = -heldWidths.start;

  for (const { id } of columns.slice(0, index)) {
    offset += widths.byId[id] ?? 0;
  }

  const target = columnScrollTarget(options?.align ?? "auto", {
    offset,
    width: widths.byId[columnId] ?? 0,
    strip: Math.max(0, element.clientWidth - heldWidths.start - heldWidths.end),
    current: Math.abs(element.scrollLeft)
  });

  if (target === null) {
    return;
  }

  const left = Math.max(0, target);
  // RTL viewports scroll into negative territory; the math above is direction-agnostic.
  const rtl = getComputedStyle(element).direction === "rtl";
  element.scrollTo({ behavior: options?.behavior, left: rtl ? -left : left });
}

/**
 * Scrolls `viewport`, and nothing around it, until the row `rowId` it draws stands at its top.
 */
function scrollDrawnRowToTop(viewport: HTMLDivElement, rowId: string): void {
  const row = ownElements(viewport, ":scope tr[data-row-id]").find(element => element.dataset.rowId === rowId);

  if (row) {
    viewport.scrollTop += row.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  }
}

function startEditing(editing: LedgerEditingController | undefined, rowId: string, columnId: string | undefined): void {
  if (!editing) {
    return;
  }

  if (editing.mode === "row") {
    editing.row.start(rowId, columnId === undefined ? undefined : { focusColumnId: columnId });
  } else if (columnId === undefined) {
    warnOnce("start-editing-column", "startEditing needs a columnId in cell mode.");
  } else {
    editing.start({ rowId, columnId });
  }
}

function stopEditing(editing: LedgerEditingController | undefined, options: { commit?: boolean } | undefined): void {
  if (editing?.mode === "row") {
    editing.row.stop(options);
  } else {
    editing?.stop(options);
  }
}

export function useTableHandle<TData extends RowData>({
  handleRef,
  table,
  viewportRef,
  snapshot,
  geometry
}: TableHandleInput<TData>): TableHandle {
  const virtualizerRef = useRef<BodyVirtualizer | null>(null);
  const onVirtualizerChange = useCallback((virtualizer: BodyVirtualizer | null) => {
    virtualizerRef.current = virtualizer;
  }, []);

  const scrollRowIntoView = useEventCallback((rowId: string, options?: DataTableScrollOptions) => {
    const virtualizer = virtualizerRef.current;

    if (virtualizer) {
      const index = resolveVirtualDisplayIndex(snapshot, rowId);

      if (index !== null) {
        virtualizer.scrollToIndex(index, {
          align: options?.align ?? "auto",
          behavior: options?.behavior
        });
      }

      return;
    }

    const selector = `[data-row-id="${typeof CSS === "undefined" ? rowId.replaceAll("\"", String.raw`\"`) : CSS.escape(rowId)}"]`;
    const [rowElement] = viewportRef.current === null ? [] : ownElements(viewportRef.current, selector);

    rowElement?.scrollIntoView({
      behavior: options?.behavior,
      block: options?.align === undefined || options.align === "auto" ? "nearest" : options.align
    });
  });

  // A window of rows may not draw the row yet, so it is the virtualizer that finds its place.
  const scrollRowToTop = useEventCallback((rowId: string) => {
    if (virtualizerRef.current !== null) {
      scrollRowIntoView(rowId, { align: "start" });
    } else if (viewportRef.current) {
      scrollDrawnRowToTop(viewportRef.current, rowId);
    }
  });

  /**
   * The index counts through the page's own row model — the rows the table holds, before the
   * display order interleaves pinned rows and detail panels around them.
   */
  const scrollIndexIntoView = useEventCallback((index: number, options?: DataTableScrollOptions) => {
    const rowId = snapshot.pageRows[index]?.id;

    if (rowId !== undefined) {
      scrollRowIntoView(rowId, options);
    }
  });

  const scrollColumnIntoView = useEventCallback((columnId: string, options?: DataTableScrollOptions) => {
    const element = viewportRef.current;

    if (element) {
      scrollColumn(element, geometry, columnId, options);
    }
  });

  const getScrollSnapshot = useCallback(
    () => captureScrollSnapshot(viewportRef.current, virtualizerRef.current),
    [viewportRef]
  );

  useImperativeHandle(
    handleRef,
    () => {
      return {
        table,
        get viewport() {
          return viewportRef.current;
        },
        scrollToRow: scrollRowIntoView,
        scrollToIndex: scrollIndexIntoView,
        scrollToColumn: scrollColumnIntoView,
        getScrollSnapshot,
        startEditing: (rowId, columnId) => startEditing(table.options.meta?.ledger?.editing, rowId, columnId),
        stopEditing: options => stopEditing(table.options.meta?.ledger?.editing, options)
      };
    },
    [table, viewportRef, scrollRowIntoView, scrollIndexIntoView, scrollColumnIntoView, getScrollSnapshot]
  );

  return {
    scrollRowIntoView,
    scrollRowToTop,
    onVirtualizerChange
  };
}
