/**
 * Where a row drag would drop (docs/rows.md#row-ordering): the one noun the session, its
 * narration, the tree's keyboard stops and the body's drop indicator share.
 */
import type { DataTableTreeDropPosition } from "./types";

/**
 * Beside or inside the row of `rowId`, or at the top level (`null`, `enableTreeRootDrop`).
 */
export interface RowReorderTarget {
  rowId: string | null;
  side: DataTableTreeDropPosition;
}
