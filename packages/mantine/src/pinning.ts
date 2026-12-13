/**
 * Pinned geometry: where a pinned column's cells and a pinned row stick. Column offsets are
 * referenced as CSS variables (written table-level next to the width variables), so a resize drag
 * updates one style object and never re-renders rows; TanStack v9's logical `start`/`end`
 * positions pair with logical insets, so RTL mirrors for free.
 */
import type { RowData } from "@tanstack/react-table";
import type { CSSProperties } from "react";

import type { Column } from "./types";

import { columnAfterVar, columnStartVar } from "./utils";

export function pinnedCellStyle<TData extends RowData>(column: Column<TData, unknown>): CSSProperties | undefined {
  const pinned = column.getIsPinned();

  if (pinned === "start") {
    return { insetInlineStart: `var(${columnStartVar(column.id)})` };
  }

  if (pinned === "end") {
    return { insetInlineEnd: `var(${columnAfterVar(column.id)})` };
  }

  return undefined;
}

/**
 * A pinned row's sticky inset: the measured height of the pinned rows before it. The body
 * scroller holds no header, so top offsets start at the scroller's own edge.
 */
export function pinnedRowStyle(position: "top" | "bottom" | undefined, offset: number | undefined): CSSProperties | undefined {
  if (position === "top") {
    return { top: `${offset ?? 0}px` };
  }

  if (position === "bottom") {
    return { bottom: `${offset ?? 0}px` };
  }

  return undefined;
}

/**
 * The boundary cell of a pinned block — where the scroll shadow renders.
 */
export function pinnedEdge<TData extends RowData>(column: Column<TData, unknown>): "start" | "end" | undefined {
  if (column.getIsPinned() === "start" && column.getIsLastColumn("start")) {
    return "start";
  }

  if (column.getIsPinned() === "end" && column.getIsFirstColumn("end")) {
    return "end";
  }

  return undefined;
}
