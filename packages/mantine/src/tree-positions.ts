import type { RowData } from "@tanstack/react-table";

import type { DataTableTreeRowMeta, Row } from "./types";

export interface ResolvedTreeRowMeta {
  level: number;
  posInSet: number;
  setSize: number;
}

/**
 * Computes WAI-ARIA treegrid position metadata (`aria-level`, `aria-posinset`, `aria-setsize`) for
 * every row in display order, grouping siblings by `parentId` and applying optional `getRowTreeMeta`
 * overrides when a branch's server-side sibling set extends past the loaded rows.
 */
export function computeTreePositions<TData extends RowData>(
  rows: ReadonlyArray<Row<TData>>,
  getRowTreeMeta?: (row: Row<TData>) => DataTableTreeRowMeta | undefined
): Map<string, ResolvedTreeRowMeta> {
  const countsByParent = new Map<string, number>();

  for (const row of rows) {
    const parentKey = row.parentId ?? "";
    countsByParent.set(parentKey, (countsByParent.get(parentKey) ?? 0) + 1);
  }

  const indexByParent = new Map<string, number>();
  const result = new Map<string, ResolvedTreeRowMeta>();

  for (const row of rows) {
    const parentKey = row.parentId ?? "";
    const position = (indexByParent.get(parentKey) ?? 0) + 1;
    indexByParent.set(parentKey, position);
    const derivedSetSize = countsByParent.get(parentKey) ?? 1;
    const override = getRowTreeMeta?.(row);

    result.set(row.id, {
      level: row.depth + 1,
      posInSet: override?.posInSet ?? position,
      setSize: override?.setSize ?? derivedSetSize
    });
  }

  return result;
}
