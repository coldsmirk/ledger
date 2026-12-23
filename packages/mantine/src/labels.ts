/**
 * Every user-visible string in the library flows through this object — components never hardcode
 * a locale. App-wide configuration is the Mantine-native mechanism (theme defaultProps, see
 * docs/i18n.md); a complete zh-CN preset ships from "./locales".
 */
export interface DataTableLabels {
  /* Pagination */
  paginationSummary: (from: number, to: number, total: number) => string;
  rowsPerPage: string;
  firstPage: string;
  previousPage: string;
  nextPage: string;
  lastPage: string;

  /* Selection */
  selectAllRows: string;
  /**
   * Names a row's selection box by the row, as `reorderItem` names its grip.
   */
  selectRow: (row: string) => string;
  selectedCount: (count: number) => string;
  clearSelection: string;

  /* Expansion */
  /**
   * Names a row's expander by the row; a group row by the value its rows share.
   */
  expandRow: (row: string) => string;
  collapseRow: (row: string) => string;
  expandAll: string;
  collapseAll: string;

  /* Body */
  /**
   * Names the body viewport, the table's row group, while it is a keyboard focus stop (its
   * content scrolls, or `enableActiveRow` is on). A focused element needs a name of its own: left
   * without one, a browser may name the row group by the text of every row it holds.
   */
  rows: string;
  /**
   * Fallback name for a row — in screen-reader announcements and in the names of its controls —
   * when `getRowLabel` is not set and the leading data column holds no non-empty string or finite
   * number. `index` is 1-based in display order.
   */
  rowLabel: (index: number) => string;

  /* Active row (enableActiveRow) */
  /**
   * Describes the body viewport — the keyboard focus stop, named by `rows` — while
   * `enableActiveRow` is on. It is the only place the arrow-key row model is announced, so say
   * what the keys do, and only that: the name already says what the rows are.
   */
  rowNavigation: string;
  /**
   * Describes the body viewport while `enableActiveRow` is on for tree data (`getSubRows`): adds
   * Left/Right branch navigation to the up/down row model.
   */
  treeNavigation: string;
  /**
   * Announced politely whenever the current row changes: focus stays on the viewport, so without
   * this the move is visual only.
   */
  currentRow: (row: string, index: number, count: number) => string;
  /**
   * Announced politely whenever the current row changes in a tree table (`getSubRows`), carrying
   * the node's level and position among its siblings.
   */
  currentTreeRow: (row: string, level: number, posInSet: number, setSize: number) => string;

  /* Columns panel */
  columnsPanel: string;
  resetColumns: string;
  /**
   * Logical positions (TanStack v9 vocabulary): start/end map to left/right in LTR layouts and
   * mirror under RTL.
   */
  pinStart: string;
  pinEnd: string;
  unpin: string;
  /**
   * Zone captions the columns panel shows above its pinned columns; nouns for the state, where
   * `pinStart` / `pinEnd` name the action.
   */
  pinnedStart: string;
  pinnedEnd: string;
  /**
   * Said beneath a pinned zone's columns of those the table has no room to hold now, each as its row
   * names it (docs/pinning.md#room-for-what-scrolls): that they scroll with the rest, and are held again by
   * themselves.
   */
  releasedColumns: (columns: string[]) => string;
  groupByColumn: string;
  ungroupColumn: string;
  columnWidth: string;
  /**
   * Width placeholder for a column whose definition declares no `size` — the table's room says how
   * wide it is. A column that declares one shows that number instead.
   */
  columnWidthAuto: string;
  /**
   * Width placeholder for a column under `meta.autosize` — it fits its content.
   */
  columnWidthFit: string;

  /* Column interactions */
  resizeColumn: string;

  /* Drag reordering: the columns panel, the header, and rows moved along one list */
  /**
   * Names every grip that can be dragged by what it moves, as a person reads it: `item` is a row's
   * label (`getRowLabel` → scalar leading cell → `rowLabel`) or a column's header.
   */
  reorderItem: (item: string) => string;

  // Optional, so a label set written before they existed still holds; one left out speaks
  // `defaultLabels`' words.
  /**
   * The `aria-roledescription` of every grip that can be dragged.
   */
  dragRoleDescription?: string;
  /**
   * The keyboard's drag model, described onto every grip that can be dragged by the keys
   * (`aria-describedby`).
   */
  reorderInstructions?: string;
  /**
   * Announced as a drag lifts a column or a row: `item` names it as a person reads it (a column's
   * header, a row's label), at its 1-based `position` of the `count` it can move among.
   */
  reorderLifted?: (item: string, position: number, count: number) => string;
  /**
   * Announced as the place a lifted item would drop at changes.
   */
  reorderMoved?: (item: string, position: number, count: number) => string;
  /**
   * Announced as a lifted item is dropped, at the place it settled.
   */
  reorderDropped?: (item: string, position: number, count: number) => string;
  /**
   * Announced as a drag is given up, with the place the item went back to.
   */
  reorderCanceled?: (item: string, position: number) => string;

  /* Filters */
  /**
   * Names the funnel trigger and the control inside it — an unnamed control in a table of them
   * is unusable, so the column title is interpolated rather than left generic.
   */
  filterColumn: (column: string) => string;
  clearFilter: string;
  filterPlaceholder: string;
  filterRangeMin: string;
  filterRangeMax: string;
  /**
   * The date-range calendar's arrows, one pair per calendar level (Mantine's `ariaLabels`):
   * glyph-only buttons, so each needs a name.
   */
  previousMonth: string;
  nextMonth: string;
  previousYear: string;
  nextYear: string;
  previousDecade: string;
  nextDecade: string;

  /* Global search */
  searchPlaceholder: string;

  /* States */
  loading: string;
  empty: string;
  /**
   * Zero rows while a column filter or the global search is active — a different situation
   * than an empty data set, so it gets its own message.
   */
  noResults: string;
  loadingMore: string;
  error: string;
  retry: string;
  loadMoreError: string;

  /* Editing */
  /**
   * Names an inline editor by the column it edits.
   */
  editColumn: (column: string) => string;
  editPending: string;

  /* Row ordering (enableRowOrdering) */
  /**
   * Why the handles are disabled — shown as their tooltip while sorting, a filter, a search or
   * grouping controls the visible order.
   */
  rowOrderingUnavailable: string;
  /**
   * Announced when a drag lifts a row of a tree (`getSubRows`), naming the row alone: the keys
   * that move it are `reorderInstructions`' to say, described onto the handle. A tree's move is
   * said relative to the row it lands beside or inside, never as a place of how many, so a tree
   * speaks these four keys where a flat table speaks `reorderLifted` / `reorderMoved` /
   * `reorderDropped` / `reorderCanceled`.
   */
  rowReorderLifted: (row: string) => string;
  /**
   * Announced as a tree drag's drop target changes; `row` names the target the same way
   * `currentRow` names rows (leading visible cell).
   */
  rowReorderTarget: (row: string, side: "before" | "inside" | "after") => string;
  /**
   * Names and announces the top-level drop target shown while dragging a nested tree row with
   * `enableTreeRootDrop`.
   */
  rowReorderToRoot: string;
  /**
   * Announced as a tree drag drops, and as one is given up.
   */
  rowReorderDropped: (row: string) => string;
  rowReorderCanceled: string;
}

export const defaultLabels: Required<DataTableLabels> = {
  paginationSummary: (from, to, total) => `${from}–${to} of ${total}`,
  rowsPerPage: "Rows per page",
  firstPage: "First page",
  previousPage: "Previous page",
  nextPage: "Next page",
  lastPage: "Last page",

  selectAllRows: "Select all rows",
  selectRow: row => `Select ${row}`,
  selectedCount: count => `${count} selected`,
  clearSelection: "Clear selection",

  rows: "Rows",
  rowLabel: index => `Row ${index}`,

  rowNavigation: "Use the arrow keys to move between rows",
  treeNavigation: "Use the arrow keys to move between rows and expand or collapse branches",
  currentRow: (row, index, count) => `${row}, row ${index} of ${count}`,
  currentTreeRow: (row, level, posInSet, setSize) => `${row}, level ${level}, ${posInSet} of ${setSize}`,

  expandRow: row => `Expand ${row}`,
  collapseRow: row => `Collapse ${row}`,
  expandAll: "Expand all rows",
  collapseAll: "Collapse all rows",

  columnsPanel: "Columns",
  resetColumns: "Reset",
  pinStart: "Pin to start",
  pinEnd: "Pin to end",
  unpin: "Unpin",
  pinnedStart: "Pinned start",
  pinnedEnd: "Pinned end",
  releasedColumns: columns => `${columns.join(", ")} ${columns.length === 1 ? "scrolls" : "scroll"} until the table is wide enough`,
  groupByColumn: "Group by this column",
  ungroupColumn: "Ungroup",
  columnWidth: "Width",
  columnWidthAuto: "Auto",
  columnWidthFit: "Fit",

  resizeColumn: "Drag to resize; double-click to fit content",

  reorderItem: item => `Drag to reorder ${item}`,

  dragRoleDescription: "draggable",
  reorderInstructions: "Press Space or Enter to lift, use the arrow keys to move, press Space or Enter again to drop, or press Escape to cancel",
  reorderLifted: (item, position, count) => `${item} lifted, position ${position} of ${count}`,
  reorderMoved: (item, position, count) => `Moved ${item} to position ${position} of ${count}`,
  reorderDropped: (item, position, count) => `${item} dropped at position ${position} of ${count}`,
  reorderCanceled: (item, position) => `Reorder canceled, ${item} returned to position ${position}`,

  filterColumn: column => `Filter ${column}`,
  clearFilter: "Clear filter",
  filterPlaceholder: "Filter…",
  filterRangeMin: "Min",
  filterRangeMax: "Max",
  previousMonth: "Previous month",
  nextMonth: "Next month",
  previousYear: "Previous year",
  nextYear: "Next year",
  previousDecade: "Previous decade",
  nextDecade: "Next decade",

  searchPlaceholder: "Search…",

  loading: "Loading",
  empty: "No data",
  noResults: "No matching records",
  loadingMore: "Loading more",
  error: "Couldn't load data",
  retry: "Retry",
  loadMoreError: "Couldn't load more rows",

  editColumn: column => `Edit ${column}`,
  editPending: "Saving",

  rowOrderingUnavailable: "Clear sorting, filters, and grouping to reorder rows",
  rowReorderLifted: row => `${row} lifted`,
  rowReorderTarget: (row, side) => side === "before"
    ? `Before ${row}`
    : side === "inside"
      ? `Inside ${row}`
      : `After ${row}`,
  rowReorderToRoot: "Move to top level",
  rowReorderDropped: row => `${row} dropped`,
  rowReorderCanceled: "Reorder canceled"
};

/**
 * The labels a component reads: every key present, the optional ones filled from `defaultLabels`.
 */
export function resolveLabels(labels: Partial<DataTableLabels> | undefined): Required<DataTableLabels> {
  return labels ? { ...defaultLabels, ...labels } : defaultLabels;
}
