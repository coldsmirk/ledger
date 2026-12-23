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

The scroller is a Mantine `ScrollArea` (`scrollbars="xy"`, hover type) holding the body table; everything elastic happens inside it. Horizontal scrolling moves header and body together — the header viewport's `scrollLeft` mirrors the body's within the same frame, and a horizontal wheel over the header forwards to the body. Empty and error states are overlaid on the scroller region and centered in its visible area (an empty or errored body puts a `min-height: 16rem` floor on the scroller itself, keyed by `data-empty` / `data-error` on the root; the overlaid state block adds no height of its own). Loading is different: with no rows it renders skeleton rows in the body, and over existing rows it is a `LoadingOverlay` spanning the root.

## The four scenarios

| Scenario | Consumer CSS | Result |
| --- | --- | --- |
| Definite-height parent (app shell, `Modal`/`Drawer` body) | none | Fills it; internal scroll; fixed header |
| Flex item taking the remaining space (the common case) | `flex={1} mih={0}` | Stretches with siblings; internal scroll |
| Indefinite (content-driven) parent | none | Grows with rows; no internal vertical scroll; the page scrolls |
| Explicit constraint | Mantine style props: `h={480}`, `mah="60vh"` | A constraint, not a mode: under `mah` the table grows with its rows up to the cap, then scrolls inside it |

There are **no** `height` / `maxHeight` props. The root extends Mantine `BoxProps`, so `h` / `mah` / `mih` / `w` / `miw` / `flex` are already the sizing vocabulary — a deliberate consequence of the naming rules (Mantine owns presentation vocabulary).

### Horizontal-only scrolling

When a table sits inside a page or form that owns vertical scrolling (for example, an embedded line-items grid or a master–detail panel), nesting a second vertical `ScrollArea` steals scroll gestures and confuses scroll containers. Pass `scrollbars="x"` (default `"xy"`) so the table grows to its rows' full height and scrolls sideways alone:

```tsx
<DataTable scrollbars="x" … />
```

Under `scrollbars="x"`, ledger renders a plain horizontal scroll viewport (`[data-ledger-viewport]`) rather than a Mantine `ScrollArea`, drops the root's `height: 100%` / `1fr` stretch, and sets `data-scrollbars="x"` on the root (default `"xy"`). Header and footer horizontal scroll mirroring, pinned columns, and horizontal overscroll behavior keep working unchanged.

Features that depend on an internal vertical viewport do not apply with `scrollbars="x"`:

- **Fixed header**: the whole table (header included) travels with the enclosing page.
- **`virtualizedRows`**: ignored (all rows mount; warns in development).
- **`onEndReached`**: ignored (warns in development).
- **`enableRowPinning`**: does not stick vertically without an internal vertical scrollport (warns in development).
- **Vertical `initialScroll`**: only horizontal `scrollLeft` is restored; `scrollTop` is ignored.

### The header is always fixed

With the default `scrollbars="xy"`, the header renders **outside** the body scroller — there is no prop, and no sticky positioning is involved: vertical scrolling simply cannot move it, it never bounces with macOS overscroll, and the scrollbar starts below it. In the degraded page-flow case (or under `scrollbars="x"`) the internal viewport does not scroll vertically, so the whole table (header included) travels with the page, and a wheel over it scrolls the page — the body holds overscroll only on an axis it scrolls; that is consistent with "scrollbars belong to the table": give the table (or an ancestor) a definite height with `scrollbars="xy"` and the header stays put.

## Column widths

Widths are resolved by ledger's **width engine**: every visible leaf column becomes an exact integer pixel width, the table's own `width` is their exact sum (with the [filler](#the-filler) added where they stop short of the viewport), and the same numbers drive the `<colgroup>`s of every region and the pinned sticky offsets — one number system, with nothing left for the browser to redistribute. (Header, body, and footer are separate `<table>`s under `table-layout: fixed`; engine-resolved widths are what keep them pixel-equal.)

Resolution rules, in order:

- A column's **minimum** is its declared `minSize`, raised to its measured header where it asks never to be narrower than it ([A header held whole](#a-header-held-whole)), and to its measured widest cell, up to a cap, where it asks never to be narrower than that ([A floor from the content](#a-floor-from-the-content)) — except under a user's resize, which only the declared bounds clamp.
- A column with an **explicit width** — a user resize, else its fitted content width under [`meta.autosize`](#autosize), else its `size`, else `defaultColumn.size` — is fixed at that width, clamped to its minimum and its declared `maxSize`.
- A column **without one is a grow column** with basis `minSize ?? 80`, raised to its minimum; where its content's floor is measured, that floor stands for the 80. Container surplus distributes **proportionally to the bases** (a `minSize: 200` text column grows over twice as fast as a `minSize: 80` tag column), floored to integer pixels with the remainder assigned in display order. Columns leave the active distribution set when they reach `maxSize`, and the remaining space is redistributed over columns that can still grow. When the container is too small, every grow column falls back to its basis and the table overflows into horizontal scroll — grow columns are never crushed below their basis. **Give each table's main text column no `size` (and a `minSize` matching its content) and width adaptivity falls out.** A grow column under [`meta.growToContentFirst`](#growing-to-the-content-first) goes before the others: the surplus is its content's first.
- Under the table's `columnStretch="equal"`, what the content leaves goes to every column in equal parts instead ([Sharing what is left](#sharing-what-is-left)).
- Under `"grow"`, with **no grow columns at all**, surplus distributes proportionally over every column — an all-`size` table still fills its viewport while any column can grow, keeping the declared ratios. A finite `maxSize` is a hard cap: if every column reaches one, the columns stop short of the viewport instead of falsifying the declared maximum, and the [filler](#the-filler) takes what they leave. The injected columns (selection, expander, drag handle) are fixed at the width of what they hold ([Injected columns](#injected-columns)); an override that sets bounds of its own wins, bound by bound ([selection.md](selection.md#overriding-the-injected-column)).

The engine re-resolves on container resize (ResizeObserver on the body viewport, measured before first paint) and on any sizing/visibility/order/pinning change. A zero-basis grow set shares surplus equally, so valid `minSize: 0` definitions never produce undefined geometry. The injected columns stay fixed at their width unless an override sets bounds of its own.

### The filler

Where the columns stop short of the viewport — every column that could take a share of the surplus held at its `maxSize`: an all-capped table, or capped grow columns beside fixed ones, which under `"grow"` never flex while the table has grow columns — what they leave is the **filler**: an empty `<col>` of exactly that many pixels in every region's colgroup, and one empty cell of it in every row, so the table still spans its viewport. Every column keeps its exact width; the tables are `total + filler` wide.

- **Where it stands**: after the scrolling columns (and a column window's trailing spacer), before the end-pinned columns, so those stand at the viewport's end as they do when the table scrolls. With nothing pinned to the end it is the last col.
- **What it carries**: whatever any cell of its row carries — the row background through the one pipeline (stripes, hover, selection, the active and the editing row), the row rule, the editing frame and the drop edge — and in the header the band and its bottom border, in the footer the footer's surface. With column borders, its leading border is the line that closes the last scrolling column. A full-width row (a detail panel, the loader, the load-more error) spans it; the skeleton leaves it empty.
- **What it is not**: a column. It is outside the column model, the columns panel, CSV export and `aria-colcount`; its cells are `aria-hidden`, carry no role and take no focus; a click on one is a click on its row (`onRowClick`), as on any part of the row. It holds nothing and has no Styles API selector — style a row, and the filler follows.
- **When it changes**: the engine states it with every resolution, so a resize, a viewport resize or a fit moves it like any width. Its cells come and go only as the table comes to stop short or to fill its viewport — the one render in which a drag reaches the rows.

This is MUI X's filler (its `cellEmpty` cell of every row and the header's filler), measured against the other grids in [DESIGN.md](DESIGN.md#7-decision-log).

### Autosize

`meta.autosize: true` fits a column to its rendered content and keeps it fitted as the content changes — the declarative form of the resizer's double-click, with the same measurement behind both:

```tsx
helper.accessor("status", {
  header: "Status",
  cell: info => <Badge>{info.getValue()}</Badge>,
  meta: { autosize: true }
});
```

**What a fit holds.** The header (its label, the sort mark, and room for the filter button's hover overlay), every rendered body cell and the footer cell, each measured at its content's own width out of the table's layout, plus 8px of slack. Cells that span columns and cells holding an editor are not measured — they say nothing about the column's own content. A column that does not truncate fits its widest cell: with nothing to say what was cut, a clipped badge or figure is information lost. A [`truncate`](columns.md#the-meta-extension) column fits its **typical** content instead — its body cells within Tukey's upper fence (Q3 + 1.5 × IQR, MUI X's `outliersFactor` default), the outliers left to the ellipsis and its tooltip — while its header and footer are still held whole: one cell each, never a crowd to find outliers in.

**Where a fit ranks.** The fit is the column's width: it ranks below a user's resize — a resized column is left at the user's width and not measured — and above `size`, which holds the place until the first fit (and stays the width where nothing can be measured, as in jsdom). `minSize`/`maxSize` bound it like any explicit width; a `maxSize` is how a column of long text says how far it may go. Being explicit, a fitted column does not take a share of the container's surplus while the table has grow columns, unless the table shares it among every column ([Sharing what is left](#sharing-what-is-left)); with no grow columns, the fill rule above spreads the surplus over every column, fitted ones included, in proportion to their fits. When the fits add up to more than the container, the table scrolls horizontally rather than clip.

**When a fit is taken:**

| Change | Fit |
| --- | --- |
| Other rows — a page, a filter, a sort, a new order: the ids held are no longer the first of them | Refit, in both directions |
| The same rows again (a refetch, a poll, an edit), or rows that go on from them (more loaded as the table is scrolled: the ids held are the first of the new ones, in order) | Widen only, so a value alternating between short and long does not shake the columns, and what earlier rows needed is kept though a window no longer renders them |
| New column definitions (a renderer, a translated header) or another set of visible or fitted columns, another `size`, a web font finished loading | Refit |
| A row or column window scrolled into view (virtualization) | Widen only, once the scroll has rested for 150ms |
| The table has no layout yet (a hidden tab, a collapsed panel) | Waits, and fits when the table is first laid out |

Fits are taken before the browser paints, all fitted columns in a single reflow, so a refit never shows the old widths for a frame. Under virtualization only rendered content is measured, as for the double-click; the widen-on-settle rule is what keeps content that arrives later from being clipped, without moving columns under the reader mid-scroll.

`meta.autosize` is per column. TanStack's `defaultColumn` merges definitions shallowly, so a `defaultColumn.meta` is replaced by any column's own `meta` and cannot serve as a table-wide default.

### Growing to the content first

Grow columns share the surplus by their bases, whatever they hold: beside a column of short names one of long names gets no more room, and is cut while the other stands half empty. `meta.growToContentFirst: true` gives the room to the content that lacks it, before anything else is shared:

```tsx
helper.accessor("customer", { header: "Customer", minSize: 96, meta: { truncate: true, growToContentFirst: true } });
helper.accessor("branch", { header: "Branch", minSize: 96, meta: { truncate: true, growToContentFirst: true } });
```

**What the surplus does.** Every grow column stands at its basis. The surplus then goes, in this order:

1. to the **typical content** of the columns under the key — all of it, but for the outliers of a `truncate` column, so that one long note does not take the room of every other column;
2. to **all of their content**, the outliers too;
3. to every grow column by its basis, as without the key — or, under `columnStretch="equal"`, to every column alike ([Sharing what is left](#sharing-what-is-left)).

In the first two it is shared equally, each column leaving once it holds that much or reaches its `maxSize`. So none of their cells is cut, short of a `maxSize`, while their content fits the table; where it does not, those left cut are the ones that lie furthest from what the step they stand in would give them; and a grow column that does not ask waits for those that do. A column ends wider than its content where there is room to spare: the key says what comes first, not where the column stops. This is a CSS Grid track of `minmax(<minSize>, auto)`, whose growth limit is its content and which stretches past it only once every track has reached its own — run once for the typical content and once for all of it.

**What its content is.** What [Autosize](#autosize) measures, by the same pass and retaken on the same changes: the header, the rendered cells and the footer, plus the slack. A viewport that changes its width shares the new width out with nothing measured again.

**Where it has no say.** A column with a width of its own stands at it: one a user resized, one fitted under `meta.autosize`, one with a `size`. The two keys are for two kinds of content:

| The column holds | Declare | Its width |
| --- | --- | --- |
| What must not be cut: a code, a figure, a badge | `meta.autosize` | Its content's, the table scrolling where they add up to more than there is |
| Words, which an ellipsis may end | `minSize`, `meta.growToContentFirst` | From its `minSize` to its content as the room allows, and its share of the rest |
| Words whose start names the row | `meta.minSizeFromContent`, `meta.growToContentFirst` | From what its widest cell needs, the cap at most, to its content as the room allows, and its share of the rest |

### A header held whole

A column's width is the author's, or its content's under `meta.autosize`, and a header longer than that width is cut with an ellipsis like any other label. A column that must never cut its header — two headers that differ only at their ends, "Buying rate (cash)" and "Buying rate (transfer)", read alike once cut — says so, and the table says it for all of its columns:

```tsx
// One column:
helper.accessor("buying", { header: "Buying rate (cash)", size: 120, meta: { minSizeFromHeader: true } });

// Every column of a table, a column's own `meta.minSizeFromHeader: false` opting it out:
<DataTable columnMinSizeFromHeader … />
```

**What it holds.** The header measured exactly as [Autosize](#autosize) measures one — the label at its own width, the sort mark, the room the filter button's overlay takes, and the cell's padding, plus the same 8px of slack — and nothing of the body or the footer: the cells keep to the column's width and clip as they would. The header is the column's **minimum**: it raises the declared `minSize` and nothing else, so a `size` past it is kept, a grow column's basis starts from it (and its share of the surplus with it), and `maxSize` still caps it — a hard maximum outranks the header, as it outranks filling the viewport. A column under `meta.autosize` already holds its header; one under `meta.growToContentFirst` is measured for both, its header the floor and its content what it grows to.

**Where it yields.** A user's resize: a column dragged, double-clicked or given a width in the columns panel is at the user's width, which only the declared `minSize`/`maxSize` bound, and its header is not measured. A table drawn without its header (`withColumnHeaders={false}`) has none to hold.

**When it is measured.** As autosize's fits are, by the same pass and in the same reflow, before the browser paints: when the column definitions or the visible set change (a translated header among them), when the table's `size` changes, when a web font finishes loading, and once a table with no layout is first laid out. Under column virtualization a header scrolled into view is measured once the scroll rests.

`columnMinSizeFromHeader` is a table prop rather than a `defaultColumn.meta` key for the reason `meta.autosize` has none: TanStack merges `defaultColumn` shallowly, so a default `meta` vanishes under any column's own. Being a component prop, it can be set for a whole application through the theme (`DataTable.extend({ defaultProps: { columnMinSizeFromHeader: true } })`). It is off by default: a table's widths stay the author's until the author asks.

### A floor from the content

A grow column yields down to its `minSize` where the table runs out of room, whatever it holds: a floor of 96 pixels cuts a column of names that each need 150, while a column of three-letter codes holds 96 and needs 40. `meta.minSizeFromContent: 160` makes the floor the content's own:

```tsx
helper.accessor("customer", { header: "Customer", meta: { truncate: true, growToContentFirst: true, minSizeFromContent: 160 } });
```

**What it holds.** What the column's widest cell needs — its header, its footer and every body cell, a `truncate` column's too, plus the slack — and at most the number given. So nothing under the cap is ever cut: a column of short names stands as narrow as they are, the one longer name among them is whole, and a column of long names scrolls the table rather than be cut below the cap, past which the ellipsis takes over. It is what CSS's `fit-content(<length>)` track measures, the content's own width bounded by the argument, and it only grows as rows are loaded. The floor raises the declared `minSize`, `maxSize` still caps it, and it stands for a grow column's default basis of 80. A header held whole raises past it.

**Until it is measured**, or where nothing can be (jsdom, a table with no layout), the column stands at `minSize ?? 80`, as without the key. A user's resize goes below it, as below a header. It is measured by autosize's own pass and on its triggers; a column under `meta.autosize` holds its content already.

This is the floor a browser's automatic table layout gives a column — never narrower than the content's minimum — with a cap, so that one long value cannot make a column the width of the table.

### Sharing what is left

Once every column that asks holds its content, grow columns share what is left by their bases: beside fitted figures, one column of words takes all of it, and a name of three characters stands eight hundred pixels wide. `columnStretch="equal"` shares it among every column instead:

```tsx
<DataTable columnStretch="equal" … />
```

**What it shares.** What is left once the columns hold their content, in equal parts, over every column — grow, sized and fitted alike — but those a user resized, whose width is theirs, and the injected ones; no column past its `maxSize`, and what every column is capped short of is the [filler](#the-filler). Each column then stands at its need and the same share of the rest, to a pixel, so a table with room to spare reads evenly. A column of the table's own that must not stretch, as a column of row actions, declares a `maxSize`.

This is CSS Grid's last step for `auto` tracks — free space divided equally among them (§12.8, *Stretch auto Tracks*) — and MUI X's `autosizeColumns({ expand: true })`, which adds an equal part to every column it fitted. The default, `"grow"`, is as before.

**The two keys go together.** Under `"equal"` a grow column that does not ask for its content (`meta.growToContentFirst`) stands at its basis and its share, so its cells may be cut beside a fitted column with room to spare: a `name` of `minSize: 80` beside a `code` fitted to 60 stands at 180 and 160 in 340 pixels. A table that shares its room equally asks its columns of words for their content.

### Injected columns

The selection, expander and drag-handle columns are as wide as the control they hold between their cells' own inline padding — measured by [Autosize](#autosize)'s pass, exactly, with no slack — so that a control begins where the words of a cell padded alike do. The header's control is measured, and that of the first row that draws one, since every row draws the same: a cell of your own whose width differs from row to row gives the column its `size` and `maxSize` ([selection.md](selection.md#overriding-the-injected-column)). What moves the padding moves them: the table's `size`, its `horizontalSpacing`, or the host's own rule on those cells. A column that renders no control (an expander with no row to open) holds the action target's width. Where nothing can be measured (jsdom, a table with no layout), the width the `size` gives stands ([styling.md](styling.md#size)).

### Resizing interplay

Dragging a resize handle writes a `columnSizing` entry — from then on that column is explicit. Drags are exactly 1:1 because they start from the engine-resolved rendered width (a grow column's first drag never jumps), and everything the drag decides with — that width, the column's `minSize`/`maxSize`, and the entry Escape puts back — is the render that drew the handle's, not a later one's ([architecture.md](architecture.md#load-bearing-internals)). Double-clicking the handle fits the column to its **rendered content** once, measured exactly as [Autosize](#autosize) describes: the header cell, every body cell currently rendered (under virtualization, the current window — unrendered rows have no boxes to measure) and the footer cell, each at its content's own width out of the table's layout, so the fit narrows a column as readily as it widens one. The fit is written as the column's `columnSizing` entry, and so is explicit — the columns panel's width reset returns the column to its definition: fitted again under `meta.autosize`, else its `size`, else growing. See [columns.md](columns.md#resizing).

The interaction is ledger's own pointer session end to end, so TanStack's `columnResizingFeature` is **not registered** on the feature set ([state.md](state.md#the-feature-set-and-fn-registries)). Consequences, by design: the `columnResizing` state slice, `column.getIsResizing()`, `header.getResizeHandler()`, and the `columnResizeMode` / `columnResizeDirection` options simply do not exist on the instance — feature-gated APIs cannot misreport a pipeline that never runs. `enableColumnResizing` (default `false`) is therefore a ledger-owned switch carried on `meta.ledger`, and the per-column `enableResizing` knob keeps TanStack's name on ledger's `ColumnDef` type. Commit timing is fixed to live updates (v8's `columnResizeMode: "onChange"` behavior) and drag direction follows the handle's computed CSS `direction`, so RTL resolves without an option.

### The panel's width control

With `enableColumnResizing` on, each row of the [columns panel](columns.md#the-columns-panel) also carries a width field — the same `columnSizing` entry, reached numerically instead of by drag, clamped to the column's `minSize`/`maxSize` exactly as the handle is.

The field holds the **override**, and empty means there is none: clearing it *drops* the entry rather than zeroing it, returning the column to whatever its definition prescribes. The placeholder says which that is — `labels.columnWidthFit` (`Fit`) for a column under `meta.autosize`, else the author's `size`, else `labels.columnWidthAuto` (`Auto`) for a column that declares none and therefore grows. So a `size: 130` column reads `130` when unset, never a made-up "auto". The field keeps `NumberInput`'s stepper buttons at a step of 10 (typing stays free-form), and stepping an empty field starts from that same declared width (`startValue`), so the first click materializes the current default as the override rather than jumping to `minSize`.

### `tableMinWidth`

`tableMinWidth` (same semantic as Mantine `Table.ScrollContainer`'s `minWidth`) sets a floor on the distribution width, so narrow containers produce a horizontal scrollbar at that point rather than compressing grow columns toward their bases:

```tsx
<DataTable tableMinWidth={720} … />
```

Per-column `minSize` usually expresses this better; keep `tableMinWidth` for table-level floors.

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
