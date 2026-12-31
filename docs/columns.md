# Columns

Columns are **raw TanStack `ColumnDef`s** — ledger has no bespoke column DSL. Every column-level TanStack capability (`sortFn`, `sortDescFirst`, `sortUndefined`, `invertSorting`, `filterFn`, `aggregationFn`, `size`/`minSize`/`maxSize`, per-column `enable*`) is therefore automatically present, and knowledge transfers directly from TanStack's docs. Presentation concerns ride the typed `meta` extension described below.

## Defining columns

`createColumnHelper` is re-exported from the main entry (never import `@tanstack/*` directly):

```tsx
import { createColumnHelper } from "@coldsmirk/ledger-mantine";

const helper = createColumnHelper<Person>();

const columns = [
  helper.accessor("name", { header: "Name", size: 160 }),
  helper.accessor(person => person.contact.email, {
    id: "email",                              // required with an accessor function
    header: "Email",
    meta: { truncate: true }
  }),
  helper.display({
    id: "actions",
    size: 64,
    enableSorting: false,
    cell: ({ row }) => <RowActions person={row.original} />
  })
];
```

Keep the array's identity stable (module scope or `useMemo`) — a fresh identity every render re-initializes the table, and a dev-mode warning detects the churn.

### When a cell is drawn again

A cell is drawn again as its row's data changes, as the row is selected, expanded, edited or made current, and as its column is defined anew. **A row that only moves takes its cells along as they are**, whether a sort moved it, a filter, or a row unfolded above it, so ordering a thousand rows costs no more with a badge in each than with plain text. The cells of a display column, one with neither `accessorKey` nor `accessorFn`, are the exception: they have no value of the row's to draw, and may as well say where the row stands.

```tsx
helper.display({ id: "number", header: "No.", cell: ({ row }) => row.getDisplayIndex() + 1 })
```

So whatever shows a row's place belongs in a display column. What a renderer reads from a context or a store of yours reaches it as it reaches any component, by its own subscription.

### Header groups and footers

Group columns render as grouped header rows with correct `colSpan` and placeholder handling. Wrap the children in **`helper.columns([...])`** — v9's variadic-tuple wrapper preserves each child's own `TValue`, which `group`'s `unknown`-valued signature would otherwise reject:

```tsx
helper.group({
  id: "q1",
  header: "Q1",
  meta: { align: "center" },
  columns: helper.columns([
    helper.accessor("q1Revenue", { header: "Revenue" }),
    helper.accessor("q1Cost", { header: "Cost" })
  ])
})
```

Column footers render as a totals row **only when at least one column — leaf or group — declares a `footer`** (each footer level renders only if it carries one) — in an **always-visible region below the scroller** (like the header, it mirrors horizontal scroll), so totals never scroll out of view; pinned columns keep their sticky offsets there. Note that header drag-reordering is unavailable while header groups exist (see below).

## The `meta` extension

ledger declaration-merges its presentation surface into TanStack's `ColumnMeta`, so `meta` is fully typed with no imports:

| Key | Type | Effect |
| --- | --- | --- |
| `label` | `string` | Plain-text column name for every surface that cannot render the `header` — the columns panel, CSV headers, filter and editor field names. Wins over a string `header`; without either, those surfaces fall back to the column id, so a column whose `header` is a render function should declare one |
| `align` | `"start" \| "center" \| "end"` | Logical text alignment for header, cells, and footer — RTL-correct by construction. An `end` header leads with its sort mark and opens its filter from the leading edge, so its text lines up with the values under it |
| `truncate` | `boolean` | Single-line ellipsis, plus a [tooltip](#truncation-tooltips) of the whole text **where it is actually clipped** (host vocabulary: `Text.truncate`) |
| `autosize` | `boolean` | The width the column wants is its rendered content's, kept so as the content changes — the header, the rendered cells and the footer, each whole; a `truncate` column wants its typical content and leaves the outliers to the ellipsis. See [A width from the content](sizing.md#a-width-from-the-content) |
| `grow` | `boolean \| number` | The column's share of the room the table has to spare, on top of the width it wants (CSS's `flex-grow`); `true` is 1, `false` none. Unsaid, the table's `columnGrow` says it, and unsaid there too, the columns with no width of their own take the room. See [Room to spare](sizing.md#room-to-spare) |
| `shrink` | `boolean` | Where the table has too little room, the column gives way, down to its minimum, before the table scrolls. See [Too little room](sizing.md#too-little-room) |
| `minSizeFromHeader` | `boolean \| number` | Never narrower than the column's header — its label, sort mark, filter button and padding — or than that many pixels of it. Overrides the table's `columnMinSizeFromHeader` either way. See [A minimum from what is drawn](sizing.md#a-minimum-from-what-is-drawn) |
| `minSizeFromContent` | `boolean \| number` | Never narrower than the column's widest cell, or than that many pixels of it, so that nothing under them is ever cut. See [A minimum from what is drawn](sizing.md#a-minimum-from-what-is-drawn) |
| `filter` | variant \| config \| render function | Header filter UI — see [filtering.md](filtering.md) |
| `edit` | renderer \| config \| instant config | Inline cell editing — the renderer is the application's; see [editing.md](editing.md) |
| `cellProps` | `TableTdProps \| (cell) => TableTdProps \| undefined` | DOM props for this column's `<td>`s — see [DOM props](styling.md#dom-props) |
| `headerCellProps` | `TableThProps \| (header) => TableThProps \| undefined` | DOM props for this column's `<th>` |
| `footerCellProps` | `TableTdProps \| (footer) => TableTdProps \| undefined` | DOM props for this column's footer `<td>` |
| `export` | `false \| { header?, value? }` | Exclude from or reshape the CSV export ([api.md](api.md#tocsv)) |
| `columnsPanel` | `boolean` | Set to `false` to omit the column from `DataTable.ColumnsPanel` (for fixed chrome columns such as a trailing actions column) |
| `hiddenFrom` / `visibleFrom` | `MantineBreakpoint` | Breakpoint-driven presence — see [Responsive columns](#responsive-columns) |

### Truncation tooltips

`meta.truncate` clips to one line, and a Mantine `Tooltip` says the whole of what was clipped once the pointer has rested on it for half a second. It is read from the rendered text of the element itself — so a custom `cell` renderer's output is what you read, a non-string value still gets a readable tooltip, and text that fits gets none. A `cell` that clips a part of itself, a `<Text truncate>` beside a badge, gets the tooltip of that part. Truncated **header** labels behave the same way, with no opt-in.

The table draws one tooltip, not one for each cell. It takes its look from your theme, as every `Tooltip` does (`components: { Tooltip: Tooltip.extend({ … }) }`). It reaches pointer users; for a tooltip that survives keyboard and touch, render your own inside `cell` or attach it through `meta.cellProps` ([DOM props](styling.md#dom-props)).

### Hiding the header

`withColumnHeaders={false}` removes the header region entirely — for a compact list, a card-shaped table, a summary strip. Two consequences worth stating before you reach for it:

- Everything that lives in the header goes with it: sort controls, filter popovers, resize handles, drag reordering. `DataTable.ColumnsPanel` still reaches width, order, visibility, pinning, and grouping, and sorting stays available through the `sorting` slice.
- The columns no longer announce themselves, so the table needs a name of its own (`aria-label`) and cells that read on their own — see [accessibility.md](accessibility.md). ARIA row numbering adjusts automatically: with no header rows, the first body row is row 1.

## Width model

A column is sized as a flex item is: it wants a width — its `size`, or its content's under `meta.autosize` — between a minimum and a maximum, takes a share of the room to spare (`meta.grow`, the table's `columnGrow`), and gives way where there is too little (`meta.shrink`). Say nothing, and the columns without a `size` share what the others leave. The full width contract, with a log, a report and a list of customers sized by it, lives in [sizing.md](sizing.md#column-widths).

### Resizing

```tsx
<DataTable enableColumnResizing … />
```

- Off by default. When on, every resizable column gets a handle on the edge that moves: its end, but its start where it is [held at the table's end](pinning.md#column-pinning). Per-column opt-out is TanStack's own `enableResizing: false` on the def.
- **A handle shows where it can be used**: as a short grey bar at the edges of the header under the pointer, in the primary color while it is dragged, and always on a device that has no hover. The pointer resting on it is told, in a tooltip, that it drags and that a double click fits.
- **A drag carries a line across the table, and the column takes its width once, as the pointer lets go.** The line stands where the edge will land: **exactly 1:1** from the width the engine actually rendered, and no further than the column's `minSize`/`maxSize`. Only the columns after the edge give and take the room ([sizing.md](sizing.md#resizing-interplay)). While the line moves nothing else of the table does, however many rows are drawn, and `onColumnSizingChange` hears one width per drag. That width is CSS variables, so it **re-renders no row components** — save the one render in which the columns come to stop short of the viewport or to fill it, which puts the [filler](sizing.md#the-filler)'s cell into every row or takes it out.
- **`Escape` gives a drag up**, and so does a `pointercancel`: the column stays as it was. The key is the drag's alone, as it is for every drag ([below](#drag-reordering)), so a `Modal` or a `Popover` around the table stays open.
- **Double-click fits the column to its content** once, measured as [`meta.autosize`](sizing.md#measured-widths) measures: the header cell, every rendered body cell (under virtualization that is the current window — unrendered rows have no boxes to measure) and the column's footer cell, the result clamped like a drag. A footer that spans columns is skipped — it says nothing about the width of any one of them. The definition width stays reachable through the columns panel's width reset.
- The drag direction follows the handle's computed `direction` (RTL-correct).
- State rides the `columnSizing` slice (`columnSizing` / `defaultColumnSizing` / `onColumnSizingChange`), persistable via `persistState`.

### Drag reordering

```tsx
<DataTable enableColumnOrdering … />
```

- Off by default. `enableColumnOrdering` is a ledger-owned name: TanStack has `columnOrder` state but no switch for the affordance. It turns on **both** reordering affordances — the header drag and the columns panel's drag handles. Per-column opt-out is `enableOrdering: false` on the def, which keeps that column fixed in its slot (neither draggable nor a drop target, with no drag handle in the panel).
- The header drag is ledger's own pointer session, started, held and spoken as every ledger drag is: a mouse or pen press becomes a drag after a 5px threshold (so the sortable header label keeps its click), a touch after a 250ms hold (a touch drifting 5px first is left to the page's scrolling), a drop indicator marks the target edge, a drag along the unpinned columns scrolls the body sideways near its edges, `Escape` gives the drag up and a `pointercancel` ends it, the page keeps the grabbing cursor and selects no text with no `<style>` added (`body[data-ledger-dragging]`), each lift, move, drop and cancel is said through `labels.reorder*` — the column by its header (`meta.label` → string `header` → id) at its place among its zone's columns shown, a hidden one keeping its slot in the order the drop edits — and the release of a drag swallows the click it produces, that one alone, so the next press on a header sorts as usual. It is not dnd-kit's: the body scroller it must scroll is no ancestor of the header, so dnd-kit's edge scrolling could not reach it.
- `Escape` gives a drag up and nothing more, for every drag ledger has — a row's, a column's and a column's edge's, by the keys or by a pointer, in the header or the panel: while a drag runs it takes the key on the window as it is captured, before the page hears it, so the panel's own popover, a Mantine `Popover`, `Menu`, `Modal` or `Drawer` the table or the panel stands in, and a host's own `keydown` listener on the document stay as they were. A listener the host added on the window's capture before the drag began hears the key first; Mantine's `Modal` and `Drawer` listen there, and let it go by as the element the key is aimed at — whatever holds the focus, else the body — bears Mantine's own `data-mantine-stop-propagation` for the drag's length. The next `Escape` is the page's again.
- Limited to single-row headers — with column groups, sibling order inside a group is ambiguous, so the switch is ignored with a dev-mode warning.
- The injected selection/expander columns (and any column declaring `enableOrdering: false`) cannot be dragged or displaced.
- State rides the `columnOrder` slice, persistable via `persistState`.

### Visibility

`enableHiding` is on by default; per-column opt-out is `enableHiding: false` on the def, which renders the panel's checkbox disabled rather than dropping the row. State rides the `columnVisibility` slice, persistable via `persistState`.

### Responsive columns

`meta.hiddenFrom` and `meta.visibleFrom` carry the host's own `Box` vocabulary onto columns: `hiddenFrom: "sm"` removes the column at and above the `sm` breakpoint, `visibleFrom: "md"` shows it only from `md` up. Breakpoint values resolve from the Mantine theme (its published `--mantine-breakpoint-*` variables, falling back to the stock scale).

```tsx
helper.accessor("contact", { header: "Contact", meta: { visibleFrom: "md" } }),
helper.accessor("age",     { header: "Age",     meta: { hiddenFrom: "sm" } }),
```

An off-breakpoint column is removed from the definitions before TanStack sees them, so the width engine redistributes, the colgroup follows, and the columns panel lists only what the viewport can show. Column state keyed by id — `columnVisibility`, ordering, persisted layout — is untouched and reapplies when the column returns. Where `matchMedia` does not exist (SSR first paint, some test environments) every column stays visible.

## Merged cells

Cell spanning is TanStack v9's `cellSpanningFeature`, registered on the canonical set — the switches live on the raw defs, no ledger DSL:

```tsx
helper.accessor("dept", {
  header: "Department",
  spanRows: true                        // adjacent equal values merge vertically
}),
helper.accessor("note", {
  spanColumns: ({ row }) => row.original.isSummary ? Infinity : 1   // per-row colspan
}),
```

- `spanRows: true` merges adjacent rows whose values are `Object.is`-equal (nullish never merges); a predicate `({ anchorRow, row, … }) => boolean` replaces the comparison. Spans recompute from the rows actually rendered, so sorting/filtering/paging only change adjacency; runs never cross a page, a pinned-row section, a tree depth change, or a grouped row.
- `spanColumns` returns the column count (clamped to the cell's pinned region; `Infinity` = the rest of the region).
- ledger renders real `rowSpan`/`colSpan` attributes (plus `aria-rowspan`/`aria-colspan`) and skips covered cells — the real-`<table>` architecture gets merging natively.
- Spanning is **ignored (with a dev warning) under `virtualizedRows`, `virtualizedColumns` or `renderDetailPanel`**. All three break the invariants a span is computed against: virtualization renders a window on either axis, and a detail panel inserts a synthetic `<tr>` *between* data rows that a `rowSpan` would then reach across while the covered cell below it is still dropped.
- `enableCellSpanning` (default `true`) switches the whole mechanism off.
- A row-spanning cell paints one background across its run, so `striped` reads oddly next to merges — report-style spanning tables usually run with row borders instead.

## The columns panel

`<DataTable.ColumnsPanel table={table} />` is the single surface for every column-layout decision. One row per leaf column, in the table's display order, each control appearing only when the column can actually do it. A row is named by `meta.label`, then the string `header`, then the column id — a column whose `header` is a render function should declare a `meta.label` so its id never shows:

| Control | Appears when | Writes |
| --- | --- | --- |
| Drag handle | `enableColumnOrdering`, single-row headers | `columnOrder` / `columnPinning` |
| Visibility checkbox | always (disabled where `getCanHide()` is false) | `columnVisibility` |
| Pin start / unpin / pin end | `enableColumnPinning` ([pinning.md](pinning.md)) | `columnPinning` |
| Width | `enableColumnResizing` ([sizing.md](sizing.md#the-panels-width-control)) | `columnSizing` |
| Group / ungroup | `enableGrouping` ([grouping.md](grouping.md)) | `grouping` |

**Hidden columns stay listed** — that is the point of the panel. Their checkbox is simply unchecked and their name dims, so a column can always come back.

**At rest a row is identity, not machinery.** The resting panel shows the checkbox, the name, and dimmed marks only where the layout deviates from default — an overridden width as a small `px` figure, a grouped column's glyph, a hidden column's dimmed name. The controls themselves — drag handle, width field, pin position control, group toggle — reveal as a toolbar over the hovered or keyboard-focused row, so resting names get the full row width. The pin control is a segmented radio group (one choice of position — start, unpinned, end — with the current one visibly selected), not three toggle buttons. The reveal is stylesheet-only: every control is always in the DOM and the accessibility tree, and where hover does not exist (`hover: none` media) the toolbar sits inline permanently.

**A pinned zone says what it has no room for.** Where the table is too narrow to [hold](pinning.md#room-for-what-scrolls) some of a zone's columns, a line beneath them names these and says that they scroll until it is wide enough (`labels.releasedColumns`): they stand among the pinned columns, whose pinning is as it was, and scroll all the same.

**The list ends where a host says.** `listFooter` is drawn after the zones, inside the list, and scrolls with it: a host's own rows, such as columns it names and does not offer. A row that is to stand on the panel's lines takes `.ledger-columns-panel-item` ([styling.md](styling.md)). The list scrolls by the bar the table's body does, so a host's `ScrollArea` theme reaches both.

**Reset** restores order, visibility, pinning, and width — exactly the layout set `persistState` persists by default — to what the application declared through `defaultColumnOrder` / `defaultColumnVisibility` / `defaultColumnPinning` / `defaultColumnSizing`, falling back to the column definitions' own layout. Grouping is not layout and is left alone.

Rows are grouped into three zones in display order — pinned start, unpinned, pinned end (TanStack v9's logical positions). An occupied pinned zone renders as a captioned, tinted shelf — the zone's pin glyph beside its `pinnedStart` / `pinnedEnd` label, the same vocabulary the row's pin segments speak, and the same visual promise the pinned columns' opaque background makes in the table itself; nothing pinned means one flat list with no chrome at all. **Dragging reorders within a zone only**: a pinned column's position comes from its index in `columnPinning`, an unpinned one's from `columnOrder`, so the two are different edits. Moving a column between zones is what the pin controls are for. A grip lifts its row on a 5px mouse or pen drag, a 250ms touch hold, or `Space` / `Enter`; the lifted row rides the pointer on the row ghost's plane (`--mantine-color-body`, its line and `--mantine-shadow-md`) with its toolbar put away while its siblings slide aside — at once under `prefers-reduced-motion` — and `Escape` puts it back. A grip bears no tooltip ([accessibility.md](accessibility.md#keyboard)); a zone's lone column keeps its grip, held but dragging nowhere. Each step is said through `labels.reorder*`, the column by its header at its place in its zone, and a drop is committed as the header's is.

### The trigger is yours

The panel makes **no assumption about what opens it**. `children` is the trigger, wrapped as the Popover target:

```tsx
<DataTable.ColumnsPanel table={table}>
  <Button leftSection={<IconColumns />}>Columns</Button>
</DataTable.ColumnsPanel>
```

Pass no children and the panel renders **bare** — its primary shape, ready for a drawer, a sidebar, or a settings page of its own:

```tsx
<Drawer opened={opened} onClose={close} title="Columns">
  <DataTable.ColumnsPanel table={table} />
</Drawer>
```

`popoverProps` forwards to the Popover (position, width, `withinPortal`, …) and is ignored without a trigger. The dropdown caps itself at `60vh` and the panel's list scrolls inside it; bare, the panel fills whatever box its host gives it and degrades to content height in an indefinite one.

For a trigger inside a header cell — a cog beside an actions column's title — put it on a column that **cannot sort**: a sortable header *is* a `<button>` covering the whole cell, and nesting a control inside it is invalid HTML. A `helper.display({ … })` column never sorts, so its header is a plain box. One v9 note: header renderers receive the **core** table shape, while the panel's prop is typed as the hook's `TableInstance` — assert it across (the runtime object is the same instance family, and the panel only touches the surface the two share):

```tsx
helper.display({
  id: "actions",
  header: ({ table }) => (
    <DataTable.ColumnsPanel table={table as TableInstance<Person>}>
      <ActionIcon variant="subtle"><IconSettings /></ActionIcon>
    </DataTable.ColumnsPanel>
  ),
  cell: ({ row }) => <RowActions row={row} />
})
```

## Injected columns

Enabling row selection injects a checkbox column (`ledger:select`); a detail panel or `getSubRows` injects an expander column (`ledger:expander`). Both are:

- always pinned to the start, ahead of any user-pinned columns (merged invisibly over the consumer's `columnPinning` slice);
- excluded from sorting, hiding, resizing, filtering, global filtering, grouping, and drag reordering;
- propagation-stopped — a click on a checkbox or expander never fires `onRowClick`.

A host that reads a row's cells — a [list view](list-view.md)'s line, an export of its own — leaves them out with `isInjectedColumn(cell.column.id)`.
