# List view

A table that has not the room of a table drawn as one anyway scrolls sideways under a thumb. In **list view** it draws each row as one cell of the host's, across the whole table, with no head: what a phone, a narrow pane or a person's choice of a list asks.

```tsx
<DataTable
  listView={narrow}
  renderListRow={row => <PersonLine person={row.original} />}
  data={people}
  columns={columns}
  getRowId={person => person.id}
  getRowLabel={row => row.original.name}
/>
```

- [Who decides](#who-decides)
- [What a row draws](#what-a-row-draws)
- [What goes with the head](#what-goes-with-the-head)
- [Switching](#switching)
- [What stays as it is](#what-stays-as-it-is)
- [Heard and reached](#heard-and-reached)

## Who decides

The host, by `listView`. A table is narrow for reasons only the host knows: the room a pane was given, the window of a phone, a person's choice between a list and a table. Where the room decides, measure the element the table stands in, never the table itself: switching changes what the table scrolls, and a width measured on what it changes can turn it back and forth at the threshold.

```tsx
import { useElementSize } from "@mantine/hooks";

const { ref, width } = useElementSize();

<Box ref={ref}>
  <DataTable listView={width > 0 && width < 480} … />
</Box>
```

## What a row draws

Each row draws ledger's own control cells — the [drag handle](rows.md#row-ordering), the [selection box](selection.md) and the [expander](rows.md#tree-data) — and then one cell holding what `renderListRow(row)` returns. The control cells are the table's: the box keeps its range selection and its name, the handle its drag.

- `row.getVisibleCells()` holds the row's cells in the order and visibility a person arranged, among them ledger's own, which `isInjectedColumn(cell.column.id)` tells. Draw each of the others as its column draws it with `flexRender(cell.column.columnDef.cell, cell.getContext())`:

  ```tsx
  renderListRow={row => {
    const [first, ...rest] = row.getVisibleCells().filter(cell => !isInjectedColumn(cell.column.id));

    return (
      <>
        <Text fw={500} truncate>{flexRender(first.column.columnDef.cell, first.getContext())}</Text>
        <Group gap="xs" wrap="nowrap">{rest.map(cell => <Fact key={cell.id} cell={cell} />)}</Group>
      </>
    );
  }}
  ```

- A **group's row** ([grouping.md](grouping.md)) is not given to `renderListRow`: it stands for its rows and has no value of its own, so its one cell holds the group's head — its expander, value and count — as its grouping column draws it, whether that column is in view or not.
- A row's handlers answer the row itself, so an action button or a link in the cell works as it does in a cell of a column ([rows.md](rows.md#row-interaction)).
- Say what each value is: there is no column head to hear it under. Put the column's name before a value that does not say it by itself, and give it to a screen reader for every one.
- The cell is as wide as the control cells leave, and cuts nothing itself: truncate what is long.
- **One height for every row** is the host's to keep, with `rowHeight`.
- Keep `renderListRow`'s identity stable (`useCallback`), as `columns`: a new function redraws every row.

The cell is the `listCell` Styles API selector (`.ledger-list-cell`, `data-list-cell`), and the root carries `data-list-view`.

## What goes with the head

A list view has no head, and everything the head held goes with it: sorting by a press on a column, the filter popovers, the select-all box, the resize and reorder grips, header groups and the footer. The state behind each stands — `sorting`, `columnFilters`, `rowSelection` — so offer what a person needs by the table's own methods: a sort control calling `column.toggleSorting(desc)` or `table.setSorting`, a "select all" calling `table.toggleAllRowsSelected()`. A column's `align`, `truncate` and `meta.cellProps` say how its cell is drawn in a table, and nothing here.

[`DataTable.ColumnsPanel`](columns.md#the-columns-panel) stays as it was. Order and visibility show at once, through `row.getVisibleCells()`; widths and pinning wait for the table.

## Switching

A table turning into a list, or back, keeps the row at the top of its viewport there, clear of rows pinned at the top, so that the person reading keeps their place. A table standing at its beginning stays there. Row heights are measured anew, and the active row and the selection stand as they were. A table that scrolls the page rather than itself (`scrollbars="x"`) leaves the page's place to the page.

## What stays as it is

The rows' [virtual window](virtualization.md), [`onEndReached`](virtualization.md#infinite-loading), the [loading, empty, error and next-page states](rows.md#loading-empty-and-error-states), the [active row](rows.md#active-row) and its keys, `onRowActivate`, [full-width rows and detail panels](rows.md#tree-data), pinned rows, row dragging, a tree's indent, levels and expander — drawn on the one cell where the expander stands inline — and pagination.

Not drawn in a list view: cells, so no [editing](editing.md) — `F2` does nothing, and an edit open as the table turns ends as one scrolled out of the window does — no merged cells, and no [column virtualization](virtualization.md#column-virtualization), since there is one cell.

## Heard and reached

The table keeps its ARIA structure — `table`, or `treegrid` for a tree — with a row's control cells and its one cell, and no column headers. A row is named as everywhere by `getRowLabel`: in the current row's announcement, a drag's words and the names of its controls. The keyboard moves, activates and chooses as in the table ([accessibility.md](accessibility.md)).

## Precedent

MUI X Data Grid's [list view](https://mui.com/x/react-data-grid/list-view/) (`listView`, `listViewColumn`) draws one column of the host's across the grid on a small screen, the host deciding when. ledger takes its word for the switch and its ways, and differs in three: the content is a render function rather than a column definition, whose head, sort and size would mean nothing; ledger's control cells stay rather than being drawn again by the host; and switching keeps the reader's place.
