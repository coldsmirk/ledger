/**
 * The name a row is spoken by (docs/accessibility.md): in the current row's announcement, in a row
 * drag's words, and in the names of its controls — its selection box, its expander, its drag handle.
 */
import type { RowData } from "@tanstack/react-table";

import type { DataTableLabels } from "./labels";
import type { Column, Row } from "./types";

import { createContext } from "react";

/**
 * The name of the row being drawn, handed down to the controls in its cells.
 */
export const RowNameContext = createContext("");
RowNameContext.displayName = "@coldsmirk/ledger-mantine/RowNameContext";

/**
 * What a table names its rows by, read in the render that names them.
 */
export interface RowNaming<TData extends RowData> {
  getRowLabel: ((row: Row<TData>) => string) | undefined;
  /**
   * The leading data column of the display order with an accessor: a leading display column (a row
   * number, an actions cluster) would leave every row nameless.
   */
  leadingColumn: Column<TData, unknown> | null;
  labels: Required<DataTableLabels>;
}

/**
 * Names the row at the 0-based `position` of the rows on screen:
 * 1. a group row by the value its rows share — `getRowLabel` and the leading column would read its
 * first row, which is another thing;
 * 2. any other row by `getRowLabel(row)` when non-empty after trimming, else by the leading
 * column's own accessor value — never `row.id`, and never `row.getValue`, which resolves through
 * the shared core's cache (`use-committed-table.ts`);
 * 3. where neither names it, `labels.rowLabel(position + 1)`.
 */
export function nameRow<TData extends RowData>(row: Row<TData>, position: number, naming: RowNaming<TData>): string {
  return ownName(row, naming) ?? naming.labels.rowLabel(position + 1);
}

function ownName<TData extends RowData>(row: Row<TData>, naming: RowNaming<TData>): string | undefined {
  if (row.getIsGrouped()) {
    return scalarName(row.groupingValue);
  }

  return scalarName(naming.getRowLabel?.(row)) ?? scalarName(naming.leadingColumn?.accessorFn?.(row.original, row.index));
}

/**
 * A value that names a row: a non-blank string or a finite number — never `String(object)`
 * (`[object Object]`).
 */
function scalarName(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value.trim() || undefined;
  }

  return typeof value === "number" && Number.isFinite(value) ? String(value) : undefined;
}
