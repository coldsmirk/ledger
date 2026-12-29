# Sizing

**Contract: the table fills whatever space its parent gives it; when the parent cannot give a definite size it degrades to content height; overflow only ever appears on the table's own scroller.**

There is no "fixed-height mode" versus "flow mode" — the internal structure is constant, and whether the scroller actually scrolls is purely a CSS outcome. This page is the authoritative description of that contract; the design rationale is recorded in [DESIGN.md](DESIGN.md).

## The root box

`.ledger-root` is a one-column grid — the elastic row, then the pagination bar — that pre-defuses the flex/grid `min-size: auto` shrink trap and keeps all overflow internal. A grid rather than a flex column because of the max-height case: a grid resolves its `1fr` row against a `max-height` (CSS Grid §12.7.1), so the region stretched into it has a definite height to scroll in, where a flex column's would stay indefinite and grow with its content. The header and the body render as **separate regions**: the header sits outside the vertical scroller, so the scrollbar belongs to the rows alone — it is never occluded by the header and never spans it.

```css
.ledger-root {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;   /* the elastic row, then the pagination bar */
  grid-template-columns: minmax(0, 1fr);
  width: 100%;
  height: 100%;      /* definite parent → fills exactly; indefinite parent → resolves to auto, grows with content */
  min-width: 0;
  min-height: 0;
  overflow: hidden;  /* overflow belongs to the internal scroller only */
}
.ledger-main           { min-width: 0; min-height: 0; }                  /* header + body frame (flex column) */
.ledger-header         { flex: none; overflow: hidden; }                 /* header viewport; mirrors body scrollLeft */
.ledger-scroller       { flex: 1 1 auto; min-height: 0; }                /* the ONLY elastic region; scrolls x and y */
.ledger-pagination-bar { flex: none; }                                   /* chrome rows are rigid */
```

The scroller is a Mantine `ScrollArea` (hover type) holding the body table; everything elastic happens inside it. Horizontal scrolling moves header and body together — the header viewport's `scrollLeft` mirrors the body's within the same frame, and a horizontal wheel over the header forwards to the body. Empty and error states are overlaid on the scroller region and centered in its visible area (an empty or errored body puts a `min-height: 16rem` floor on the scroller itself, keyed by `data-empty` / `data-error` on the root; the overlaid state block adds no height of its own). Loading is different: with no rows it renders skeleton rows in the body, and over existing rows it is a `LoadingOverlay` spanning the root.

## The four scenarios

| Scenario | Consumer CSS | Result |
| --- | --- | --- |
| Definite-height parent (app shell, `Modal`/`Drawer` body) | none | Fills it; internal scroll; fixed header |
| Flex item taking the remaining space (the common case) | `flex={1} mih={0}` | Stretches with siblings; internal scroll |
| Indefinite (content-driven) parent | none | Grows with rows; no internal vertical scroll; the page scrolls |
| Explicit constraint | Mantine style props: `h={480}`, `mah="60vh"` | A constraint, not a mode: under `mah` the table grows with its rows up to the cap, then scrolls inside it |

There are **no** `height` / `maxHeight` props. The root extends Mantine `BoxProps`, so `h` / `mah` / `mih` / `w` / `miw` / `flex` are already the sizing vocabulary — a deliberate consequence of the naming rules (Mantine owns presentation vocabulary).

### Horizontal-only scrolling

When a table sits inside a page or form that owns vertical scrolling (for example, an embedded line-items grid or a master–detail panel), a second vertical scroller within it steals its gestures. Pass `scrollbars="x"` (default `"xy"`) so the table grows to its rows' full height and scrolls sideways alone:

```tsx
<DataTable scrollbars="x" … />
```

The scroller stays the Mantine `ScrollArea` of every table, with its horizontal bar alone: vertically nothing scrolls in it, and a wheel over the rows scrolls the page. The root drops its `height: 100%` / `1fr` stretch and carries `data-scrollbars="x"` (default `"xy"`). Header and footer horizontal scroll mirroring, pinned columns, and horizontal overscroll behavior keep working unchanged.

Features that depend on an internal vertical viewport do not apply with `scrollbars="x"`:

- **Fixed header**: the whole table (header included) travels with the enclosing page.
- **`virtualizedRows`**: ignored (all rows mount; warns in development).
- **`onEndReached`**: ignored (warns in development).
- **`enableRowPinning`**: does not stick vertically without an internal vertical scrollport (warns in development).
- **Vertical `initialScroll`**: only horizontal `scrollLeft` is restored; `scrollTop` is ignored.

### The header is always fixed

With the default `scrollbars="xy"`, the header renders **outside** the body scroller — there is no prop, and no sticky positioning is involved: vertical scrolling simply cannot move it, it never bounces with macOS overscroll, and the scrollbar starts below it. In the degraded page-flow case (or under `scrollbars="x"`) the internal viewport does not scroll vertically, so the whole table (header included) travels with the page, and a wheel over it scrolls the page — the body holds overscroll only on an axis it scrolls; that is consistent with "scrollbars belong to the table": give the table (or an ancestor) a definite height with `scrollbars="xy"` and the header stays put.

### Room for the sideways bar

The bars float over the body while the pointer is in it, so the sideways one would lie over the last row. A body that scrolls sideways therefore ends in room for it: a strip as high as the bar is thick (Mantine's `scrollbarSize`, 12 px unless your theme says otherwise) beneath the last row, in both `scrollbars` modes. There is nothing to set, and a table whose columns fit has none.

- The strip stands after the last row, so it is met only at the end of the way down. A row [pinned to the bottom](pinning.md#row-pinning) stays at the viewport's edge until then, and comes clear of the bar there.
- A row brought into view by the keyboard, by [`scrollToRow`](api.md#imperative-handle) or by the browser's own scroll to what is focused stops above it.
- The strip is the last row's foot: no separator stands between the two, since the frame that closes the table closes both, and the edge of a [pinned column](pinning.md#column-pinning) goes down through it ([styling.md](styling.md#borders)).
- A table that grows with its rows is that much higher while it scrolls sideways.

Precedent: AG Grid and MUI X give their sideways bar a lane of its own at the grid's foot, and Mantine's `Table.ScrollContainer` one beneath its table (`offsetScrollbars`).

## Column widths

Widths are resolved by ledger's **width engine**: every visible leaf column becomes an exact integer pixel width, the table's own `width` is their exact sum (with the [filler](#the-filler) added where they stop short of the viewport), and the same numbers drive the `<colgroup>`s of every region and the pinned sticky offsets — one number system, with nothing left for the browser to redistribute. (Header, body, and footer are separate `<table>`s under `table-layout: fixed`; engine-resolved widths are what keep them pixel-equal.)

### The model

A column is sized as a flex item is: there is a width it wants, two bounds it stands between, and a word on what it does where the table has room to spare and where it has too little.

| | Said by | Unsaid |
| --- | --- | --- |
| **The width it wants** | `size`, or [`meta.autosize`](#a-width-from-the-content): its content's | its minimum |
| **Its minimum** | `minSize`, raised by [`meta.minSizeFromHeader` and `meta.minSizeFromContent`](#a-minimum-from-what-is-drawn) | 80px, for a column with no width of its own and for one that shrinks |
| **Its maximum** | `maxSize`, over everything else | none |
| **Room to spare** | [`meta.grow`](#room-to-spare), a share of it; for every column of the table at once, `columnGrow` | taken by the columns with no width of their own — by every column, where all have one |
| **Too little room** | [`meta.shrink`](#too-little-room): it gives way, down to its minimum | the table scrolls sideways |

A width the **user** gave a column — a drag, a double-click, the columns panel's field — is the user's: it stands over all of this, held to the declared `minSize`/`maxSize` alone, and neither grows nor shrinks until it is reset. A pinned column stands at as much of it as [leaves what scrolls its room](pinning.md#room-for-what-scrolls).

Every column stands at the width it wants, one that shrinks at its minimum, and what the viewport has beyond that is given out in this order:

1. to the columns that **shrink**, in equal parts, until each has the width it wants — so the short ones are whole first, and the longest is what is cut;
2. to the columns that **grow** and still cut a cell (a `truncate` column fitted to its typical content), in equal parts, until none does — room goes to content before it goes to air;
3. to the columns that **grow**, by their shares, up to each `maxSize`. What no column may take is the [filler](#the-filler).

Where the widths they stand at are more than the viewport holds, the table scrolls sideways. The engine works this out again whenever the container is resized (ResizeObserver on the body viewport, measured before first paint) and on any change of sizing, visibility, order or pinning; every width is an integer, and the pixels a division leaves over go to the first columns in display order.

### Three tables

**A log.** The time, the level and the service are as wide as what they hold; the message has no width of its own, so it takes the rest.

```tsx
helper.accessor("time", { header: "Time", meta: { autosize: true } }),
helper.accessor("level", { header: "Level", cell: info => <Badge>{info.getValue()}</Badge>, meta: { autosize: true } }),
helper.accessor("service", { header: "Service", meta: { autosize: true } }),
helper.accessor("message", { header: "Message", minSize: 320, meta: { truncate: true } })
```

**A report.** Thirty columns of figures, none of which may be cut: each is as wide as its figures, and the table scrolls. With three of them shown on a wide screen, `columnGrow={false}` keeps them side by side at the start rather than spread across it.

```tsx
helper.accessor("january", { header: "January", meta: { align: "end", autosize: true } }), …

<DataTable columnGrow={false} … />
```

**A list of customers.** The name and the address are words, which an ellipsis may end, so they give way before the table scrolls; the code may not be cut. Whatever is left over is shared by all of them, so that no column stands apart from the next.

```tsx
helper.accessor("code", { header: "Code", meta: { autosize: true } }),
helper.accessor("name", { header: "Name", meta: { truncate: true, autosize: true, shrink: true, minSizeFromContent: 160 } }),
helper.accessor("address", { header: "Address", size: 320, minSize: 120, meta: { truncate: true, shrink: true } })

<DataTable columnGrow … />
```

### A width from the content

`meta.autosize: true` makes the width a column wants its rendered content's, and keeps it so as the content changes — the declarative form of the resizer's double-click, with the same [measurement](#measured-widths) behind both:

```tsx
helper.accessor("status", {
  header: "Status",
  cell: info => <Badge>{info.getValue()}</Badge>,
  meta: { autosize: true }
});
```

A column that does not truncate wants its widest cell: with nothing to say what was cut, a clipped badge or figure is information lost. A [`truncate`](columns.md#the-meta-extension) column wants its **typical** content instead — its body cells within Tukey's upper fence (Q3 + 1.5 × IQR, MUI X's `outliersFactor` default) — and leaves the outliers to the ellipsis and its tooltip, so that one long note does not set the width for all; its header and footer are held whole, being one cell each, never a crowd to find outliers in. Where the column grows, room to spare goes to those outliers before anything else.

It stands in the place of a `size`: `minSize`/`maxSize` bound it, a `maxSize` being how a column of long text says how far it may go, and a `size` beside it holds the place until the first fit (and stays the width where nothing can be measured, as in jsdom).

`meta.autosize` is per column. TanStack's `defaultColumn` merges definitions shallowly, so a `defaultColumn.meta` is replaced by any column's own `meta` and cannot serve as a table-wide default; the keys that have one take it from a prop of the table's.

### Room to spare

`meta.grow` is a column's share of the room left over once every column has the width it wants, on top of that width — CSS's `flex-grow`: `true` is 1, `2` twice as much, `false` none.

```tsx
helper.accessor("title", { header: "Title", size: 240, meta: { grow: 2 } }),
helper.accessor("author", { header: "Author", size: 160, meta: { grow: 1 } }),
helper.accessor("actions", { header: "", size: 64, meta: { grow: false } })
```

**The table's word.** `columnGrow` says it for every column that does not say for itself: `columnGrow` shares the room alike among them, `columnGrow={false}` leaves every column at its width and the rest to the [filler](#the-filler). Being a component prop, it can be set for a whole application through the theme (`DataTable.extend({ defaultProps: { columnGrow: true } })`).

**Unsaid by both**, a table fills its viewport by what its columns are:

- The columns with **no width of their own** — no `size`, no `defaultColumn.size`, no `meta.autosize` — take the room in proportion to their minimums: a `minSize: 200` text column grows over twice as fast as a `minSize: 80` tag column, and one that declares nothing counts for a `grow` of 1. Give a table's main text column no `size`, and a `minSize` that suits its content, and width adaptivity falls out.
- Where **every column has a width**, all of them take it in proportion to their widths, so an all-`size` table keeps the ratios it was written in.

A `maxSize` is a hard cap: a column that reaches it leaves the others to share what remains.

### Too little room

A table with less room than its columns want scrolls sideways, each column at the width it wants. `meta.shrink: true` has a column give way first, down to its minimum — `minSize`, or 80px where it declares none, and never past the width it wants:

```tsx
helper.accessor("subject", { header: "Subject", size: 360, minSize: 160, meta: { truncate: true, shrink: true } })
```

Only once every column that shrinks stands at its minimum does the table scroll. Until then they are cut from the longest down, not each by a part: the room there is goes to them in equal parts from their minimums up, and one that has the width it wants takes no more. It is for content an ellipsis may end; what may not be cut — a code, a figure, a badge — does not shrink.

This is a CSS Grid track of `minmax(<minimum>, auto)`: its tracks are raised equally, each freezing as it reaches its content (Grid Level 2, §12.6). Flexbox's `flex-shrink` takes a part of every item instead, which would cut the short ones too.

**A table scrolls for what its columns hold, never for the room around it.** A [measured width](#measured-widths) stands with 7px of breathing room, whether or not its column shrinks, and that is the first to go: where the columns would fit without it they do, each giving up as much as the next and none of them cut. Where they would not, the table scrolls, and every column has its breathing room back. So a table either fits or scrolls by a distance worth scrolling, never by the two pixels that would bring a bar and a pinned column's shade with them. A width that was declared, or given by the user, has no such room to give.

### A minimum from what is drawn

A `minSize` is a guess at what a column will hold. Two keys take the minimum from what it does hold, measured as [`meta.autosize`](#measured-widths) measures and kept measured. Each is `true`, for the whole of it, or a number, for that many pixels of it at most:

```tsx
// Never cut its header, "Buying rate (transfer)"; its figures may be.
helper.accessor("buying", { header: "Buying rate (transfer)", size: 120, meta: { minSizeFromHeader: true } });

// Cut no name under 160px, and stand as narrow as they are where all are short.
helper.accessor("customer", { header: "Customer", meta: { truncate: true, autosize: true, shrink: true, minSizeFromContent: 160 } });
```

- **`meta.minSizeFromHeader`** — the header: its label, the sort mark, the room the filter button's overlay takes, and the cell's padding. Two headers that differ only at their ends read alike once cut. The table says it for all of its columns by `columnMinSizeFromHeader`, `true` or a number likewise, and a column's own key wins either way. A table drawn without its header (`withColumnHeaders={false}`) has none to hold.
- **`meta.minSizeFromContent`** — the widest cell, the header, the footer and a `truncate` column's outliers among them. So nothing under the number is ever cut, and what is past it is the ellipsis's: CSS's `fit-content(<length>)`, the content's own width bounded by the argument. It stands in for the default minimum of 80, which only guesses at one.

Either raises the declared `minSize` and nothing else: `maxSize` still caps it, a hard maximum outranking what is drawn as it outranks filling the viewport, and a user's resize goes below it. Until it is measured, or where nothing can be, the column has the minimum it would have without it.

### Measured widths

**What is measured.** The header (its label, the sort mark, and room for the filter button's hover overlay), every rendered body cell and the footer cell, each at its content's own width out of the table's layout and with its own borders, plus 8px: one that rounding may have taken from it, and seven of breathing room, [the first to go](#too-little-room) where the table runs short. Cells that span columns and cells holding an editor are not: they say nothing about the column's own content. Under virtualization only rendered content is measured, as for the double-click. All of a table's columns are measured in one reflow, before the browser paints, so new widths are never seen to arrive; a column the user resized is not measured, and a table that asks for nothing measured pays for nothing.

**When, and which way the widths may move.** What counts is what the reader is still reading: the rows shown since the widths were last taken anew.

| Change | The measured widths |
| --- | --- |
| **Another view**: half or more of those rows are gone, at once or a few at a time — a page, a search that leaves few, a log whose lines have scrolled out | Taken anew, wider or narrower |
| **The same view, gone on with**: most of those rows are still there, in whatever order and among whichever others — a refetch or a poll, more loaded at the end, new ones at the head, a branch unfolded, one finished and gone, a ranking in a new order | Only wider, so that no column narrows under its reader and a value alternating between short and long does not shake the table |
| **No rows**: the next page is on its way, a search found nothing | Kept; the rows that come next are compared with the last there were. Before the first there is nothing to keep, and [the heads are bars](rows.md#before-the-first-rows) while they are on their way |
| New column definitions (a renderer, a translated header) or another set of visible columns, another `size` | Taken anew |
| The footer says something else on its own account: a total worked out elsewhere arrives after the rows, drawn by your component from its own state | Only wider, as it arrives |
| A web font finished loading, its text drawn in a fallback face until then | Taken anew while all they were measured from is still drawn; only wider once some of it has left the window or been replaced, since that can no longer be measured again |
| A row or column window scrolled into view (virtualization) | Only wider, once the scroll has rested for 150ms; what the window draws on its own account, as its viewport is first measured or new widths make room, is read before it is painted |
| The table has no layout (a hidden tab, a collapsed panel), or its window has yet to draw its first rows | Kept, and the room they stand in with them; what was due is done as soon as there is something to measure, before it is painted |

A viewport that changes its width gives its new room out with nothing measured again.

Fonts are no matter of the first second alone. A face split by script, as every web font for Chinese, Japanese or Korean is, loads in a hundred pieces, each as its first character is drawn, so one arrives now and then for as long as a long list is scrolled. Those on their way at once are read together, when the last of them has loaded or failed.

> **Give the table [`getRowId`](api.md#data).** Rows are told apart by their ids, and without it a row's id is its place in the data: every page of a table that holds one page at a time then looks like the same rows again, and its columns only ever widen.

### The filler

Where the columns stop short of the viewport — none of them grows, or every one that does stands at its `maxSize` or before an edge just moved ([Resizing interplay](#resizing-interplay)) — what they leave is the **filler**: an empty `<col>` of exactly that many pixels in every region's colgroup, and one empty cell of it in every row, so the table still spans its viewport. Every column keeps its exact width; the tables are `total + filler` wide.

- **Where it stands**: after the scrolling columns (and a column window's trailing spacer), before the end-pinned columns, so those stand at the viewport's end as they do when the table scrolls. With nothing pinned to the end it is the last col.
- **What it carries**: whatever any cell of its row carries — the row background through the one pipeline (stripes, hover, selection, the active and the editing row), the row rule, the editing frame and the drop edge — and in the header the band and its bottom border, in the footer the footer's surface. With column borders, its leading border is the line that closes the last scrolling column. A full-width row (a detail panel, the loader, the load-more error) spans it; the skeleton leaves it empty.
- **What it is not**: a column. It is outside the column model, the columns panel, CSV export and `aria-colcount`; its cells are `aria-hidden`, carry no role and take no focus; a click on one is a click on its row (`onRowClick`), as on any part of the row. It holds nothing and has no Styles API selector — style a row, and the filler follows.
- **When it changes**: the engine states it with every resolution, so a resize, a viewport resize or a fit moves it like any width. Its cells come and go only as the table comes to stop short or to fill its viewport — the one render in which a drag reaches the rows.

This is MUI X's filler (its `cellEmpty` cell of every row and the header's filler), measured against the other grids in [DESIGN.md](DESIGN.md#7-decision-log).

### Injected columns

The selection, expander and drag-handle columns are as wide as the control they hold between their cells' own inline padding — measured in the same pass, exactly, with nothing added — so that a control begins where the words of a cell padded alike do, and they never grow. The header's control is measured, and that of the first row that draws one, since every row draws the same: a cell of your own whose width differs from row to row gives the column its `size` and `maxSize` ([selection.md](selection.md#overriding-the-injected-column)). What moves the padding moves them: the table's `size`, its `horizontalSpacing`, or the host's own rule on those cells. A column that renders no control (an expander with no row to open) holds the action target's width. Where nothing can be measured (jsdom, a table with no layout), the width the `size` gives stands ([styling.md](styling.md#size)).

### Resizing interplay

Dragging a column's edge by its handle carries a line across the table to where the edge will land, and the column takes that width once, as the pointer lets go: until then no cell is laid out, painted or rendered anew, so a drag is as light over a thousand rows as over ten. The width is written as a `columnSizing` entry, and from then on the column stands at it; a pinned one, in a table with no room for that, at as much of it as [leaves what scrolls its room](pinning.md#room-for-what-scrolls). Drags are exactly 1:1: they start from the engine-resolved rendered width, so the first drag of a column that had grown never jumps, and the width they give is not grown again. An edge that is pressed and not moved, or brought back to where it was pressed, gives no width, nor does a drag that `Escape` gives up or the browser takes for a gesture of its own: the column keeps the entry it had, or none.

**The edge lands where the line stands**: at the pointer, as far as the column's `minSize` and `maxSize` and, for a pinned one, [the room of what scrolls](pinning.md#room-for-what-scrolls) let it. The table scrolls with an edge in hand as it does without, by the wheel among others, and the line stays at the pointer. The edge can land there because a width given to one column moves no column before it: the columns after it give and take the room, by [the model](#the-model), and where none of them can, the table scrolls or ends in the [filler](#the-filler). Two things alone move with it: a pinned column that the new widths leave room to hold, or none any more, and a table scrolled to its end, which goes back by as much as there is less of it to scroll. The columns before, and every pinned column that stands at a part of the width it was given, stay for as long as their reader goes on with what is on screen; another viewport width, another set of columns, another view of the rows or several widths changed at once (a layout restored, all of them reset) give the room out anew. So it is for every way a width is given, the double-click, the columns panel's field and a `columnSizing` of the host's own among them.

**Among the columns pinned to the end it is the other way round.** The viewport's edge holds theirs, so the columns after the one given a width stay, and those before it give it room. What moves is the start of a column held there, so that is where its handle stands, and dragged toward the start it widens.

**Widths kept by the host.** A `columnSizing` that names a few columns leaves the others to fill whatever viewport it is restored in; one that names every column, as a host that saves them all makes it, is as wide as it says, and a wider viewport ends in the filler.

Everything the drag decides with — the edge that moves, the width on screen, the column's `minSize`/`maxSize` — is the render that drew the handle's, not a later one's ([architecture.md](architecture.md#load-bearing-internals)). Double-clicking the handle fits the column to its **rendered content** once, measured exactly as [above](#measured-widths) — under virtualization, the current window, since unrendered rows have no boxes to measure — so the fit narrows a column as readily as it widens one. It is written as the column's `columnSizing` entry too; the columns panel's width reset drops the entry and returns the column to its definition. See [columns.md](columns.md#resizing).

The interaction is ledger's own pointer session end to end, so TanStack's `columnResizingFeature` is **not registered** on the feature set ([state.md](state.md#the-feature-set-and-fn-registries)). Consequences, by design: the `columnResizing` state slice, `column.getIsResizing()`, `header.getResizeHandler()`, and the `columnResizeMode` / `columnResizeDirection` options simply do not exist on the instance — feature-gated APIs cannot misreport a pipeline that never runs. `enableColumnResizing` (default `false`) is therefore a ledger-owned switch carried on `meta.ledger`, and the per-column `enableResizing` knob keeps TanStack's name on ledger's `ColumnDef` type. Commit timing is fixed to the release (v8's `columnResizeMode: "onEnd"` behavior) and drag direction follows the handle's computed CSS `direction`, so RTL resolves without an option.

### The panel's width control

With `enableColumnResizing` on, each row of the [columns panel](columns.md#the-columns-panel) also carries a width field — the same `columnSizing` entry, reached numerically instead of by drag, clamped to the column's `minSize`/`maxSize` exactly as the handle is. It says the width the column was given, which a pinned one may stand short of where the table is narrow.

The field holds the **override**, and empty means there is none: clearing it *drops* the entry rather than zeroing it, returning the column to whatever its definition prescribes. The placeholder says which that is — `labels.columnWidthFit` (`Fit`) for a column under `meta.autosize`, else the author's `size`, else `labels.columnWidthAuto` (`Auto`) for a column that declares none and is as wide as the table's room makes it. So a `size: 130` column reads `130` when unset, never a made-up "auto". The field keeps `NumberInput`'s stepper buttons at a step of 10 (typing stays free-form), and stepping an empty field starts from that same declared width (`startValue`), so the first click materializes the current default as the override rather than jumping to `minSize`.

### `tableMinWidth`

`tableMinWidth` (same semantic as Mantine `Table.ScrollContainer`'s `minWidth`) sets a floor on the width the columns are laid out in, so a narrower container scrolls sideways from that point on rather than taking the room from the columns that grow and shrink:

```tsx
<DataTable tableMinWidth={720} … />
```

Per-column `minSize` usually expresses this better; keep `tableMinWidth` for table-level floors.

### How far it scrolls

A table scrolls sideways exactly as far as its columns go. Words wider than the last of them end at the table's edge and never make the way longer.

## Virtualization follows the viewport

Virtualization has **no fixed-height prerequisite**: TanStack Virtual observes the scroll element with ResizeObserver, so flex reflow, drawer toggling, and window resizing re-window automatically. If `virtualizedRows` is set while the viewport is effectively unconstrained (viewport height ≈ content height), virtualization is inert — a dev-mode warning explains that the fix is a definite height on the table or an ancestor. See [virtualization.md](virtualization.md).

## Recipes

Inside a Modal or Drawer, constrain the table rather than the modal body:

```tsx
<Modal opened={opened} onClose={close} size="xl">
  <DataTable h="min(60vh, 40rem)" … />
</Modal>
```

Two tables sharing one column:

```tsx
<Stack h="100%">
  <DataTable flex={2} mih={0} … />
  <DataTable flex={1} mih={0} … />
</Stack>
```
