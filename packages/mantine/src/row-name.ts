/**
 * The name a row is spoken by (docs/accessibility.md): in the current row's announcement, in a row
 * drag's words, and on its drag handle.
 */
import type { RowData } from "@tanstack/react-table";

import type { DataTableLabels } from "./labels";
import type { Column, Row } from "./types";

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
 * 1. `getRowLabel(row)` when non-empty after trimming;
 * 2. the leading column's own accessor value when it is a non-empty string or a finite number —
 * never `String(object)` (`[object Object]`), never `row.id`, and never `row.getValue`, which
 * resolves through the shared core's cache (`use-committed-table.ts`);
 * 3. `labels.rowLabel(position + 1)`.
 */
export function nameRow<TData extends RowData>(row: Row<TData>, position: number, naming: RowNaming<TData>): string {
  const explicit = naming.getRowLabel?.(row).trim() ?? "";

  if (explicit !== "") {
    return explicit;
  }

  const value = naming.leadingColumn?.accessorFn?.(row.original, row.index);

  if (typeof value === "string" && value.trim() !== "") {
    return value.trim();
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  return naming.labels.rowLabel(position + 1);
}
