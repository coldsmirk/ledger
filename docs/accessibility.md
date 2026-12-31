# Accessibility

What ledger guarantees, how to hold up your end, and where the boundaries are drawn.

## The table is an ARIA table

Header, body, and footer render as three synced native `<table>`s so the browser's layout does the work ([sizing.md](sizing.md)). Those tables are marked `role="presentation"`; a single explicit ARIA table on `.ledger-main` carries the semantics, and every row and cell states its own role:

| Element | Role |
| --- | --- |
| `.ledger-main` | `table` (flat) or `treegrid` (`getSubRows` set) |
| the body's scroll viewport | `rowgroup` |
| header, body, and footer rows | `row` (tree rows also carry `aria-level`, `aria-posinset`, `aria-setsize`, and `aria-expanded` on expandable rows only) |
| header cells | `columnheader` (with `aria-sort` while sortable) |
| body cells | `cell` (flat) or `gridcell` (`treegrid`) |
| footer cells | `cell` (flat) or `gridcell` (`treegrid`) — totals are data, not headers |
| the empty and error panels (`.ledger-empty`) | `cell` / `gridcell` spanning every column (`aria-colspan`), alone in a `row` of its own |

A table owns rows and row groups and nothing else, so anything ledger puts inside it that is neither (a live region, a button) sits inside a cell.

Under `virtualizedRows`, rows carry `aria-rowindex` and the table carries `aria-rowcount`, so assistive technology reads "row 4,120 of 50,000" rather than counting the mounted window. Under `virtualizedColumns`, the table carries `aria-colcount` and every rendered header and data cell carries `aria-colindex`, so a windowed-out column still has an addressable position. Unvirtualized tables mount everything and need none of these.

## Name the table

```tsx
<DataTable aria-label="Open orders" … />
```

`aria-label`, `aria-labelledby`, and `aria-describedby` are routed to the ARIA table itself, not to the root wrapper — a name on a roleless `<div>` would never reach it. A table on a page with more than one deserves a name; a screen-reader user listing tables gets nothing else to tell them apart.

## Built-in controls are named

Every control ledger renders carries an accessible name from [`labels`](i18n.md), so a locale swap moves the names with the copy:

| Control | Name |
| --- | --- |
| Header filter trigger and the control inside it | `filterColumn(columnTitle)` — "Filter Amount" |
| Range filter | The group is named; each input keeps `filterRangeMin` / `filterRangeMax` |
| Date-range calendar arrows | `previousMonth` / `nextMonth`, `previousYear` / `nextYear`, `previousDecade` / `nextDecade` |
| Action buttons (drag handles, expanders, group toggles, filter triggers, clear buttons, pagination controls) | At least 24 × 24 px at every table `size` (WCAG 2.2 2.5.8 minimum target) while glyphs keep the size scale |
| Inline editors (`ctx.label`, applied by the shipped editors) | `editColumn(columnTitle)` — "Edit Name" |
| Selection checkbox / radio | `selectRow(row)`, `selectAllRows` |
| Expander, group toggle | `expandRow(row)` / `collapseRow(row)`, `expandAll` / `collapseAll` — the row by `getRowLabel` → scalar leading cell → `rowLabel(index)`, a group row by the value its rows share |
| Global search | its placeholder, so the visible text and the name agree |
| Rows-per-page select | `aria-labelledby` the visible "Rows per page" text |
| Page arrows | `firstPage` / `previousPage` / `nextPage` / `lastPage` (the first and last only where a theme turns on `withEdges`) |

Column titles come from `meta.label`, then the def's `header` when it is a string; a JSX header with no `meta.label` falls back to the column id, so give such columns a `meta.label`.

## Keyboard

- **Sorting, filtering, the columns panel, pagination, and the selection controls** are ordinary focusable controls in DOM order.
- **A body that scrolls is a focus stop.** Whenever its content overflows either axis, the body viewport takes `tabIndex={0}` (with its focus ring), so the browser's own arrow, Page, and Home/End keys scroll it without a mouse; a body that fits takes no stop, and no Tab press is spent on it. A focus stop is named, by `labels.rows` (or the `aria-label` you passed in `viewportProps`): a browser names an unnamed focused row group by the text of every row it holds, and reads all of it out on focus.
- **`enableActiveRow`** makes the body viewport a focus stop with a visible ring: `↑` / `↓` move the current row, `Home` / `End` jump to the edges, `Enter` fires `onRowActivate`, `Space` selects or clears it (`Shift+Space` covers a range) where rows can be selected, `F2` starts editing ([rows.md](rows.md#active-row)), and on tree tables (`getSubRows`) `→` / `←` expand/collapse branches and step between parents and children. With a predicate the keys pass over the rows it rejects, and a click cannot activate what the keyboard cannot reach — the two input paths choose the same rows. That keyboard model is carried by `labels.rowNavigation` (or `labels.treeNavigation` on trees), hung on the viewport itself (the body's `rowgroup`) through `aria-describedby` (composed after any `aria-describedby` you passed in `viewportProps`) — a description is read out for the element that has focus, and the ARIA table never does. The name (`labels.rows`) says what the focused element is; the description says only how to work the rows, so the two never repeat each other. Focus stays on the viewport as the current row moves, so the move is also spoken through a polite live region (`labels.currentRow`, or `labels.currentTreeRow` with level and sibling position on trees — naming rows via `getRowLabel`, else a scalar leading cell, else `labels.rowLabel(index)`, never `[object Object]` or `row.id`; hiding or reordering columns re-speaks it). Deliberately *not* `aria-activedescendant`: focus stays on the viewport for row navigation rather than cell-level focus (see Boundaries).
- **Inline editing** runs its own map — `Enter` / `Escape` / `Tab` commit, cancel, and move ([editing.md](editing.md#keyboard-and-lifecycle)).
- **Row and column ordering** run from the drag grips by keyboard as by pointer ([rows.md](rows.md#row-ordering), [columns.md](columns.md#the-columns-panel)): every grip that can be dragged — a row's handle, a column's in the panel — is named for what it moves (`labels.reorderItem(item)`, the row by its label and the column by its header, as the drag's words name them, so a screen reader's list of buttons tells one grip from another), carries `aria-roledescription={labels.dragRoleDescription}` and is described by the keyboard's drag model (`labels.reorderInstructions`), and bears no tooltip, which would stand under a pointer about to drag; a row handle that cannot be dragged keeps its tooltip, `labels.rowOrderingUnavailable`, as a row has no line to say why on. `Space` / `Enter` lifts (`aria-pressed`), the arrows move (`Home` / `End` jump on row handles), `Space` / `Enter` or `Tab` drops with the focus kept on the grip, alike on both, `Escape` cancels the drag and nothing more, by the keys or by a pointer, whatever the grip stands in — the columns panel's own popover, a Mantine `Popover`, `Menu`, `Modal` or `Drawer`, and a host's own `keydown` listener on the document all go on as if no key was pressed ([columns.md](columns.md#drag-reordering)) — and on a row handle the focus leaving otherwise abandons the lift. Every drag — the panel's, a row's, the header's by pointer — speaks each lift, move, drop and cancel through a polite live region outside `role="table"`: `labels.reorderLifted` / `reorderMoved` / `reorderDropped` / `reorderCanceled`, the item at its place of how many, for a column (named by `meta.label` → string `header` → id) and for a flat row; `labels.rowReorder*`, beside or inside a row, for a tree row. Rows are named by `getRowLabel` → scalar leading cell → `labels.rowLabel(index)`; nothing is ever said in dnd-kit's English or by an id. With `enableActiveRow`, only the current row's handle stands in the Tab sequence, so the table stays one stop; without it, each handle is its own.
- **Wire navigation to `onRowActivate`, never `onRowClick`.** The latter is a pointer event by definition; a row whose only affordance is `onRowClick` cannot be reached by keyboard at all.

## States are announced

- `loading` sets `aria-busy` on the ARIA table (`.ledger-main`); with rows present it also dims them behind an overlay, which says nothing and leaves the heads and the pagination bar clear. The root keeps `data-loading` for styling. Heads drawn as bars before the first rows ([rows.md](rows.md#before-the-first-rows)) keep their words in the accessibility tree.
- The **error** panel is a `role="alert"` — it interrupts, because a failed load invalidates what is on screen.
- The **empty / no-results** panel is a `role="status"` — polite, so filtering a table to nothing announces itself without interrupting the typing that caused it.
- Both panels overlay the body, but in the accessibility tree each is the one cell of a full-width row after the body's last, its live region inside the cell; under `virtualizedRows` that row counts in `aria-rowcount` and carries its `aria-rowindex`.
- The **load-more error** row puts its live regions on the message inside the cell, never on the cell: a live role would displace `role="cell"` and leave the row with no cell at all. The failure is a `role="alert"`; the page asked for again is a `role="status"` (`labels.loadingMore`), polite, standing from the row's first draw so that what it comes to say is announced.
- Its **retry is held, never disabled**, while the page is asked for again ([rows.md](rows.md#asking-for-the-next-page-again)): `aria-busy` and `aria-disabled` on the same focused button, a turning mark in its icon's place, dimmed with its label, a press asking nothing. A disabled or removed button would drop the focus to the page (WAI-ARIA APG, "Persistence of focus"). Answered with the page, the row goes and a focus the retry held goes to the rows' viewport, named `labels.rows`, so the keyboard goes on from the rows the page brought.
- Async edits set `aria-busy` on the editor and expose validation through `aria-invalid` + `aria-describedby`.

## Boundaries

Stated plainly, because a library that overclaims here is worse than one that does not:

- **ledger uses `table` on flat data and `treegrid` on hierarchical data (`getSubRows`), never spreadsheet cell focus.** There is no cell-level roving focus and no cell selection — those belong to a spreadsheet-shaped component, and row-level navigation (`enableActiveRow`) with `ArrowLeft`/`ArrowRight` branch control on trees is the deliberate alternative ([DESIGN.md](DESIGN.md)).
- **Column width has one keyboard route, and it is not the drag handle.** The resizer is `aria-hidden`: it takes no focus and answers no key, and announcing an inoperable control is worse than announcing nothing. The keyboard equivalent is the width field on each row of [`DataTable.ColumnsPanel`](columns.md#the-columns-panel), which writes the same `columnSizing` entry. That panel is a compound component the application renders — **enable `enableColumnResizing` without it and column width is pointer-only**.
- **Truncation tooltips reach pointer users only.** A screen reader needs none: a clipped cell holds its whole text. For one that survives keyboard and touch, render it yourself in `cell` or attach it through `meta.cellProps` ([DOM props](styling.md#dom-props)).
- **Single-select radios group only across mounted rows.** Under `virtualizedRows` the platform's arrow-key navigation covers the rendered window, the same boundary autosize documents.
- **Your cells are yours.** Custom `cell` renderers, `emptyState`, detail panels, and anything reached through the DOM prop hooks are outside ledger's contract — the icon buttons in your actions column need their own labels.
