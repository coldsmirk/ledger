/**
 * The row at the top of a body's viewport, which stands clear of the rows pinned over it: which one it is, and
 * bringing one there, moving nothing around the table.
 */
import { ownElements } from "./own-elements";

/**
 * How far the rows pinned at the top reach over `rows`, as laid out now: what stands above that is covered.
 */
function pinnedTopHeight(rows: readonly HTMLElement[]): number {
  return rows
    .filter(row => row.dataset.pinnedRow === "top")
    .reduce((height, row) => height + row.getBoundingClientRect().height, 0);
}

const drawnRows = (viewport: HTMLDivElement): HTMLElement[] => ownElements(viewport, ":scope tr[data-row-id]");

/**
 * The row standing at the top of `viewport`; none where the table stands at its beginning, which it keeps of
 * itself.
 */
export function topRowId(viewport: HTMLDivElement | null): string | null {
  if (viewport === null || viewport.scrollTop === 0) {
    return null;
  }

  const rows = drawnRows(viewport);
  const top = viewport.getBoundingClientRect().top + pinnedTopHeight(rows);
  const standing = rows.find(row => row.dataset.pinnedRow === undefined && row.getBoundingClientRect().bottom > top + 1);

  return standing?.dataset.rowId ?? null;
}

/**
 * Scrolls `viewport`, and nothing around it, until the row `rowId` it draws stands at its top.
 */
export function scrollDrawnRowToTop(viewport: HTMLDivElement, rowId: string): void {
  const rows = drawnRows(viewport);
  const row = rows.find(element => element.dataset.rowId === rowId);

  if (row) {
    viewport.scrollTop += row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - pinnedTopHeight(rows);
  }
}
