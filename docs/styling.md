# Styling and theming

The presentation layer is Mantine's, end to end: forwarded `Table` style props for the common knobs, the full Styles API for surgical control, CSS variables for the pipeline values, and data-attributes for every state. All library rules live in the `ledger` cascade layer and consume only Mantine CSS variables — dark mode and RTL follow the host theme with zero rules of ledger's own.

## Forwarded Mantine props

Eleven `Table` appearance props forward with Mantine's names and semantics:

`striped` (`boolean | "odd" | "even"`), `stripedColor`, `highlightOnHover`, `highlightOnHoverColor`, `withTableBorder`, `withColumnBorders`, `withRowBorders` (default `true`), `borderColor`, `verticalSpacing` / `horizontalSpacing` (default: the [size](#size)'s), `tabularNums`.

One more comes from `Paper`: **`radius`** (`MantineRadius`) rounds the table box — the root and the header + body + footer frame, which clips its content to the curve — and the `withTableBorder` frame follows it, so a framed table can be its own card instead of sitting inside one. The closing line on the body's bottom edge is ledger's own switch, `withBottomBorder` — see [Borders](#borders).

## Size

`size` (`MantineSize`, default `"sm"`) sets the table's density as one word, the way `size` sizes an input: the type, the cell padding, a row's natural height and the size of every control drawn in a cell — the selection checkbox, the expander and the drag handle, the filter button, the inline editors, the pagination bar's controls — move together. Rows land on Mantine's input heights, so a row reads level with an input of the same size beside it; `sm` is Mantine's own `Table` (7px over 14px type). Controls in a cell take the size one step down from `sm` up, as Mantine's composites do (a `MultiSelect`'s pills under its input), and the editing contexts carry that control size as `size` ([editing.md](editing.md#editors)).

| `size` | Type | Padding (block / inline) | Row | Controls | Action target | Injected column, unmeasured |
| --- | --- | --- | --- | --- | --- | --- |
| `xs` | `--mantine-font-size-xs` | 5px / 8px | 30px | `xs` | 24px | 42px |
| `sm` | `--mantine-font-size-sm` | 7px / 10px | 36px | `xs` | 24px | 46px |
| `md` | `--mantine-font-size-md` | 8px / 12px | 42px | `sm` | 24px | 50px |
| `lg` | `--mantine-font-size-lg` | 10px / 16px | 50px | `md` | 28px | 62px |
| `xl` | `--mantine-font-size-xl` | 14px / 20px | 60px | `lg` | 34px | 76px |

Every interactive action button ledger draws (drag handles, expanders, group toggles, filter triggers, clear buttons, pagination controls) keeps a minimum 24 × 24 px pointer target (WCAG 2.2 2.5.8) at every `size` while its glyph keeps the scale's size step (`12 / 14 / 16 / 18 / 20 px`).

`verticalSpacing` / `horizontalSpacing` override the size's padding when set (a Mantine spacing key or a number of px), and `fz` on the root overrides its type. The type rides `--ledger-font-size` on the root (a `vars`-reachable variable), the row height is the virtualizer's default estimate ([virtualization.md](virtualization.md)), and the injected columns follow the padding and the size of what they hold, unless an override sets bounds of its own ([sizing.md](sizing.md#injected-columns)). An application sets its default through the theme: `theme.components.DataTable` with `defaultProps: { size: "xs" }`.

### Row height

When an application controls density by an explicit row height rather than `size`'s padding (for example a theme token such as `32 / 40 / 48 px` switched by a `data-density` attribute), pass `rowHeight` (`number | string`) or write `--ledger-row-height` on the root or an ancestor:

```tsx
<DataTable rowHeight={40} … />
<DataTable rowHeight="var(--row-height)" … />
```

- **Cells**: every body data and skeleton row's cells take `height: var(--ledger-row-height)`. In table layout `height` on a `<td>` acts as a minimum, so wrapping multiline content still expands without clipping; detail panels and loader rows keep their own height.
- **Padding**: while `rowHeight` or `--ledger-row-height` is set and `verticalSpacing` is omitted, the body table drops `size`'s default vertical padding (`0`) so compact heights are never inflated past what was asked, while header and footer rows keep `size`'s vertical spacing. Pass `verticalSpacing` explicitly to pad every region yourself.
- **Virtualizer estimate**: `rowHeight` and `--ledger-row-height` feed `virtualizedRows`'s default `estimateHeight` — numbers and `px` strings synchronously, and CSS lengths or ancestor-scoped variables (`rem`, `calc(...)`, `var(--row-height)`) via a zero-width probe observed for changes. Switching a density attribute in CSS re-measures the virtualizer automatically. An explicit `virtualizedRows.estimateHeight` still wins.

All the border and background props are rendered by ledger itself rather than Mantine:

- Stripes and hover flow through the row-background pipeline (below) instead of `:nth-of-type` rules — virtualization spacer rows would break parity, and pinned cells must cover the tint.
- `withTableBorder` draws its frame on the `main` region so it wraps the (separately rendered) header, body, and footer as one box and stays at the viewport edge under horizontal scroll — four real borders, so `radius` draws continuous corners (see [Borders](#borders)).
- Mantine's own borders, stripes and hover are off in the tables ledger draws, whatever a theme has for its `Table`s: say them of `DataTable`. What a theme dresses a `Table`'s parts in (`classNames`, `styles`, `attributes`) does reach ledger's rows and cells.
- `withRowBorders` / `withColumnBorders` become root data-attributes and paint at **cell level** in ledger's layer: the tables are `border-collapse: separate` (inline — the host's unlayered `collapse` would win otherwise), because Chrome does not repaint collapsed borders at stuck sticky positions — cell-level borders travel with pinned rows and columns.

### Borders

Three edges, one line each — and a ledger-owned switch for the middle one, shaped like its Mantine family:

- **Row separators** (`withRowBorders`, default `true`) sit *between* rows: the header's bottom edge and every body row except the last — Mantine's `Table` rule, so a table inside a bordered container closes with the container's edge instead of doubling it. The last row carries `data-last`; a `spanRows` run that reaches it marks its anchor cell `data-last` too. A table that fills a taller box can end its rows above the body's bottom edge, and then the last row is a row between as well — empty body follows it — so it takes its separator. The [room the sideways bar has](sizing.md#room-for-the-sideways-bar) is no such body but the last row's own foot, and what closes the table closes it. The root says so with `data-underfilled`, measured whenever the body or its rows resize, and the separator is the border the others have, so every row is as high as the next.
- **The closing line** (`withBottomBorder`, default `false`) is for a table that stands alone: an inset 1px seam on the body's bottom edge, the scroller's last pixel (it adds no height and stays put under scroll), and, with a footer, the footer's trailing edge as well.
- **The frame** (`withTableBorder`) is four real borders around `main`, so `radius` draws continuous corners; it owns every edge, and under it the closing seam and the footer's trailing line stay off whatever `withBottomBorder` says.

A footer always separates from the body with the same seam above it while row borders are on (`data-with-footer` on the root). The pagination bar draws its own top line only when no other edge exists — no frame and no closing line.

### A table inside a table

A detail panel may hold a table of its own. The two wear the same classes, and each is drawn by what it was itself given: borders, stripes, the hover, the frame, the shades at its pinned edges and the line that ends it come from the nearest `DataTable` alone, whatever the outer one says. What an outer table does hand down is what any ancestor does, the theme-like variables below (`--ledger-border-color`, `--ledger-body-bg`, `--ledger-striped-color`, `--ledger-hover-color`, `--ledger-row-height`), which the inner one's own props answer. The panel itself is no row to pick, so `highlightOnHover` leaves it as it is.

## The Styles API

`DataTable` is a Mantine factory component: `classNames`, `styles`, `vars`, `unstyled`, and `DataTable.extend()` all work, generically typed by `DataTableFactory`. Selectors map 1:1 to kebab-case classes under the `ledger-` prefix:

| Selector | Class | Element |
| --- | --- | --- |
| `root` | `.ledger-root` | The outer box: a one-column grid of the table and the pagination bar ([sizing.md](sizing.md#the-root-box)) |
| `main` | `.ledger-main` | The header + body frame (ARIA table; carries the `withTableBorder` border) |
| `header` | `.ledger-header` | The header viewport — mirrors the body's horizontal scroll |
| `scroller` | `.ledger-scroller` | The body scroll container, a Mantine `ScrollArea`: its bars take the look a theme gives `ScrollArea`, on one axis (`scrollbars="x"`) as on both |
| `footer` | `.ledger-footer` | The totals viewport below the scroller — mirrors the body's horizontal scroll |
| `table` | `.ledger-table` | Every `<table>` element (header, body, and footer tables) |
| `thead` / `tbody` / `tfoot` | `.ledger-thead` … | Table sections |
| `headerRow` / `headerCell` | `.ledger-header-row` / `.ledger-header-cell` | Header rows and `<th>`s |
| `headerLabel` | `.ledger-header-label` | The label box that aligns a header's content: the sort button, a static label, or an injected column's control |
| `headerActions` | `.ledger-header-actions` | The hover-revealed action cluster |
| `sortIndicator` | `.ledger-sort-indicator` | Chevron + multi-sort badge |
| `resizer` | `.ledger-resizer` | The resize handle, on the edge of its column that moves; its bar is the `::after` |
| `resizeGuide` | `.ledger-resize-guide` | The line across the table that shows where the edge in hand will land; `hidden` but while one is dragged |
| `filterPopover` | `.ledger-filter-popover` | The filter dropdown surface |
| `row` / `cell` | `.ledger-row` / `.ledger-cell` | Data rows and `<td>`s |
| `listCell` | `.ledger-list-cell` | The one cell a row draws in [list view](list-view.md), marked `data-list-cell` |
| `selectionCell` / `expanderCell` | `.ledger-selection-cell` / `.ledger-expander-cell` | Injected column cells |
| `detailPanel` | `.ledger-detail-panel` | Master–detail panel cell |
| `cellEditor` | `.ledger-cell-editor` | Inline editor host |
| `instantCell` / `instantSpinner` | `.ledger-instant-cell` / `.ledger-instant-spinner` | Instant-column host, and its out-of-flow pending loader |
| `rowDragCell` / `rowDragOverlay` | `.ledger-row-drag-cell` / `.ledger-row-drag-overlay` | Row-ordering handle cell, and the pointer ghost (a snapshot of the whole lifted row) |
| `footerRow` / `footerCell` | `.ledger-footer-row` / `.ledger-footer-cell` | Totals row and its `<td>`s |
| `empty` | `.ledger-empty` | Empty-state block |
| `loaderRow` / `loaderRowContent` | `.ledger-loader-row` / `.ledger-loader-row-content` | Infinite-loading trailing row (`data-error` while a failure shows, `data-pending` while its retry is held), and the centred flex line inside its cell |
| `loaderRowRetry` | `.ledger-loader-row-retry` | The retry of a next page that could not be read; its `scroll-margin-block` keeps its focus mark in view at the viewport's end |
| `paginationBar` | `.ledger-pagination-bar` | The built-in bar (and the standalone compound) |

```tsx
<DataTable
  classNames={{ headerCell: "my-header" }}
  styles={{ empty: { minHeight: "8rem" } }}
  …
/>
```

## DOM props

Every channel of the Styles API — `classNames`, `styles` (object or function of the theme and props), `vars`, `attributes`, `unstyled`, and a `theme.components.DataTable` override — reaches the rows as soon as what it resolves to changes, memoized rows included. The `props` a callback receives are the component's, all of them: `<DataTable>` routes the behavior half to `useDataTable` and keeps it off the DOM, but a callback still sees `enableActiveRow`, `striped`, `data` and the rest, exactly as its type says. Passing a fresh object that resolves to the same thing, which is what writing one inline does on every render, changes nothing and re-renders nothing ([architecture.md](architecture.md#load-bearing-internals) has the mechanism).

The Styles API dresses a **slot**: `attributes` reaches every element of that slot with one resolved answer, so it cannot vary from row to row, and it is resolved from the component's props rather than from the element's own subject. That is what the DOM prop hooks are for — one per rendered element, each taking a static object or a function of the element's subject, and each merged over the Styles API's answer under the rules below:

| Prop | Element | Subject |
| --- | --- | --- |
| `rowProps` | every data `<tr>` | `Row<TData>` |
| `headerRowProps` / `footerRowProps` | every header / footer `<tr>` | `HeaderGroup<TData>` |
| `viewportProps` | the internal scroll viewport | — (static only; host vocabulary: `ScrollArea.viewportProps`) |
| `meta.cellProps` | that column's `<td>`s | `Cell<TData, TValue>` |
| `meta.headerCellProps` / `meta.footerCellProps` | that column's header / footer cell | `Header<TData, TValue>` |

```tsx
<DataTable
  rowProps={row => ({
    "data-overdue": row.original.overdue || undefined,
    "onMouseEnter": () => prefetch(row.original.id),
    "title": row.original.note
  })}
  viewportProps={{ onScroll: event => syncMinimap(event.currentTarget.scrollTop) }}
  columns={[
    { accessorKey: "amount", meta: { cellProps: cell => ({ style: { color: cell.getValue<number>() < 0 ? "red" : undefined } }) } }
  ]}
  …
/>
```

The types are Mantine's own (`TableTrProps`, `TableTdProps`, `TableThProps`), so Mantine style props (`bg`, `p`, `c`) work alongside plain DOM attributes. Resolving those takes Mantine's component for the row or the cell, which costs several times the bare element ledger draws where a hook answers nothing: let a function return `undefined` for the rows and cells it has nothing to say of. Five composition rules:

- **ledger's structural props win** — `role`, the `data-*` state contract below, and the ARIA indices. They are the contract the stylesheet and the accessibility tree are written against.
- **…but only where ledger sets one.** Where ledger has no opinion (a cell's `onClick` when the edit trigger is `double-click`, say) your value stands.
- **`className` and `style` compose**, yours last — an equal-specificity rule of yours wins. That includes ledger's own inline values: you *can* override a pinned cell's sticky offset, and the result is yours to own. An escape hatch that silently dropped your declaration would not be one.
- **A mark of yours on a body cell stays as you drew it**, on the last row as on any other. ledger dresses those cells with borders and a background *color*, and with an inset shadow while their row is edited or dropped on, so a `background-image` is always yours. Of the pseudo-elements it takes `::after` on the edge of the pinned columns, for its shade, and `::before` on the last row of a body with `data-lined-foot`, for the lines that go down through the [sideways bar's room](sizing.md#room-for-the-sideways-bar): a mark those cells must bear too is an element of your own, in `cell`.
- **Handlers chain**, ledger's first: its stop-propagation covenant and active-row bookkeeping run before your handler sees the event.

`ref` is excluded from all of them: these are prop hooks resolved per render — per virtual item, for rows — not component instances, and ledger owns the row ref for virtualization measurement. Synthetic rows (detail panels, loader and skeleton rows) have no subject and never receive `rowProps`.

## State is data-attributes, never state classes

Style states by attribute selector (the Mantine convention). The inventory:

| Element | Attributes |
| --- | --- |
| root | `data-size="xs" \| "sm" \| "md" \| "lg" \| "xl"`, `data-striped="odd" \| "even"`, `data-highlight-on-hover`, `data-loading`, `data-skeleton-header` (the heads are bars until the first rows are read, [rows.md](rows.md#before-the-first-rows)), `data-empty`, `data-list-view` (it is drawn as a [list](list-view.md)), `data-virtualized-rows`, `data-virtualized-columns`, `data-with-table-border`, `data-with-row-borders`, `data-with-column-borders`, `data-with-bottom-border`, `data-with-footer`, `data-underfilled` (there is empty body under the last row, past the [room of the sideways bar](sizing.md#room-for-the-sideways-bar)), `data-scrolled-start`, `data-scrolled-end` |
| scroller | `data-overflows-x` (the body scrolls sideways, and keeps [room for its bar](sizing.md#room-for-the-sideways-bar)) |
| body (`tbody`) | `data-lined-foot` (the lines between columns go on through that room, down to where the table ends) |
| header cell | `data-align`, `data-sortable`, `data-sorted` (on the indicator), `data-pinned="start" \| "end"` (it stands over columns [held](pinning.md#room-for-what-scrolls) at that edge: a pinned column the table has no room for carries none), `data-pinned-edge` (the last of them, where the shade falls), `data-resizing` (its edge is in hand; its `resizer` carries it too), `data-dragging`, `data-drop-side="before" \| "after"` |
| row | `data-skeleton` (it stands for a row on its way), `data-selected`, `data-expanded`, `data-clickable`, `data-parity="odd" \| "even"`, `data-pinned-row="top" \| "bottom"`, `data-row-id`, `data-detail-row`, `data-last` (the body's final row), `data-dragging="pointer" \| "keyboard"` (a reorder lifted it, by that channel), `data-drop-side="before" \| "after"` (the reorder drop edge) |
| cell | `data-align`, `data-editable`, `data-editing`, `data-last` (a `spanRows` anchor ending on the last row), `data-leading` (its column is first in display order — DOM order cannot say so once `spanRows` drops covered cells; a skeleton row's first cell and the one full-width cell of a detail panel, loader or load-more error row carry it too), `data-pinned` and `data-pinned-edge` as in the header, `data-truncate` (inner span), `data-group-cell` / `data-group-count` (grouped) |
| editor | `data-pending` |

```css
.my-app .ledger-row[data-selected] .ledger-cell { font-weight: 600; }
```

## CSS custom properties

| Variable | Written by | Purpose |
| --- | --- | --- |
| `--ledger-row-bg` | stripe / hover / selected rules | The single row-background pipeline, painted on the row's **cells** (a row-level paint would lose to the host's unlayered `tr` background); pinned cells read `--ledger-pinned-bg`, which follows it — a pinned column that fails to cover stripes or hover is unrepresentable |
| `--ledger-striped-color`, `--ledger-hover-color` | `stripedColor` / `highlightOnHoverColor` props (or your `vars`) | Tint overrides; default to `--mantine-color-default-hover` |
| `--ledger-header-bg` | you, in CSS (see below) | Header cell background; defaults to `--mantine-color-body`. Opaque by contract, not by decoration — a pinned header cell has to occlude the cells scrolling under it |
| `--ledger-body-bg` | you, in CSS | The surface the table sits on, painted only where something must be opaque: pinned cells and pinned rows (so content scrolls beneath them), footer cells, the row-drag ghost, and the scrim of the error panel over stale rows. Defaults to `--mantine-color-body`; set it when the table sits on another surface — a card, a drawer, a `Paper` — so a pinned column does not show as a band of the page color. The header defaults to it too |
| `--ledger-border-color` | `borderColor` prop (or your `vars`) | Every ledger-painted line: the `withTableBorder` frame, row/column borders, the seam overlays, a pinned block's edge, the pagination bar's top line, the row-drag ghost's frame (carried to its portal, like `--ledger-body-bg`), and the columns panel's header line (which sits outside the root: set the variable on a common ancestor to reach it); defaults to `--mantine-color-default-border` |
| `--ledger-edge-shade` | you, in CSS | The shade a pinned block casts over the columns scrolling beneath it ([pinning.md](pinning.md)), fading to nothing across six pixels beside its edge; defaults to the ink at 7% on the light scheme and black at 36% on the dark (by Mantine's `data-mantine-color-scheme`) |
| `--ledger-radius` | `radius` prop (or your `vars`) | The table box's corner radius, on the root and on the `main` frame (which clips to it); defaults to `0` |
| `--ledger-font-size` | `size` prop (or your `vars`) | The table's type, set on the root so every table under it inherits it ([Size](#size)) |
| `--ledger-row-height` | `rowHeight` prop, your `vars`, or ancestor CSS | Explicit minimum height of body data and skeleton rows; read by body cells, the row-drag ghost, and the row virtualizer's default estimate ([Row height](#row-height)) |
| `--ledger-color-dimmed` | the root, the pagination bar, and the columns panel (override it there) | Secondary text: the state panels' titles, the pagination words, group counts, the loading-more row, the columns panel's captions. `--mantine-color-text` at 78% opacity, so it blends with whatever it sits on instead of being one fixed gray: a fixed tone cannot hold WCAG AA's 4.5:1 on every background a row takes (Mantine's `dimmed` is 3.3:1 on a light body), while blended text keeps a share of the text color's own contrast on each (at least 4.8:1 on the neutral backgrounds, stripes and hover included, in both schemes). On a selected or active row it is the text color itself: the primary tint leaves no room for a second tier, since even the text color reaches only 5.8:1 on its deepest dark step |
| `--ledger-col-width-<id>`, `--ledger-col-start-<id>`, `--ledger-col-after-<id>` | column geometry | Width and pinned offsets per column; disjoint prefixes prevent one family from shadowing another, and resizing never re-renders rows |
| `--ledger-pinned-start-width` | column geometry | The width of the columns held at the start, where the scrolling columns begin; a group header's label sticks just past it while its columns scroll beneath, so a wide group keeps its heading in view |
| `--ledger-pinned-end-width` | column geometry | The width of the columns held at the end, where the scrolling columns end; with the start's, the `scroll-margin-inline` of what scrolls, so that what is scrolled into view stops clear of both ([pinning.md](pinning.md#column-pinning)) |
| `--ledger-pinned-top-height`, `--ledger-pinned-bottom-height` | the body's viewport | How far the rows pinned at each end reach over those that scroll: their `scroll-margin-block` |
| `--ledger-bar-room` | the scroller | The height of the [room the sideways bar has](sizing.md#room-for-the-sideways-bar) beneath the last row, `0px` where the columns fit; the end's `scroll-margin` where it is more than the rows pinned there |
| `--ledger-viewport-width` | column geometry | The visible body scrollport width (`clientWidth`) once measured; full-width `colSpan` rows (detail panels' `[data-detail-content]` and `.ledger-loader-row-content`) stick to the start edge and cap their width to it when the table overflows horizontally |

The column-variable `<id>` suffix is a collision-free CSS-safe encoding, not necessarily the raw
column id: ASCII letters, digits, and hyphens stay readable, while punctuation and Unicode code
points are escaped. A host never writes a suffix itself: `columnVariables(id)` answers the three names of a
column's variables.

**A full-width row drawn in line with a column.** What a [full-width row](rows.md#tree-data) draws stands at the
body's start, and a column held at the start stands where the columns before it leave it, however far the table is
scrolled sideways. Stick the line where the column does, its start and the cell's own room inside it:

```tsx
const { start } = columnVariables("unit_price");

<div style={{ position: "sticky", insetInlineStart: `calc(var(${start}, 0px) + var(--table-horizontal-spacing, 0px))` }}>…</div>
```

A column that is not held at the start has no start variable, so the fallback keeps the line at the cell's room.

The `vars` resolver accepts the six variables a prop also writes — `--ledger-striped-color`,
`--ledger-hover-color`, `--ledger-border-color`, `--ledger-radius`, `--ledger-font-size`,
`--ledger-row-height`:

```tsx
<DataTable vars={() => ({ root: { "--ledger-striped-color": "var(--mantine-color-blue-0)" } })} … />
```

Row-background precedence (last wins within the layer): stripe → hover → selected → active.

### Tinting the header

The header ships untinted, following Mantine's own `<thead>`. `--ledger-header-bg` is the one
consumer-writable variable with no prop behind it, so it is not in the `vars` union — set it in
CSS. Give it a **pair** of values rather than one: Mantine's only scheme-aware "one step off the
body" token is `--mantine-color-default-hover`, which is already what stripes and hover resolve
to, so reusing it would make the header match its own odd rows. Use the pair Mantine itself uses
to fill a `<th>` (`Table variant="vertical"`):

```css
.app-table { --ledger-header-bg: var(--mantine-color-gray-0); }

[data-mantine-color-scheme="dark"] .app-table { --ledger-header-bg: var(--mantine-color-dark-6); }
```

A single fixed value is the trap here — `--ledger-header-bg: #f8f9fa` reads as a blown-out white
band in dark mode.

## Icons

Every glyph the chrome renders — sort and filter indicators, the expander chevron, the pin
segments, the empty/error states — comes from one registry, `DataTableIcons`, one slot per
affordance ([api.md](api.md#icons) lists them all). The defaults are Lucide glyphs with their
path data vendored into the package, so replacing none costs no dependency; `icons` replaces any
subset:

```tsx
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react";

<DataTable
  icons={{ sortAsc: ArrowUpNarrowWide, sortDesc: ArrowDownWideNarrow }}
  {...rest}
/>;
```

A slot is any component accepting `DataTableIconProps` — `size` (12–16 in the controls, 40 in
the empty/error indicators) and `strokeWidth` — which `lucide-react` components satisfy as-is;
so does any icon set or hand-rolled `<svg>` that follows `currentColor`. Slot names mirror the
`DataTableLabels` key of the same affordance where one exists (`pinStart`, `retry`,
`clearSelection`, …), so the two registries read as one vocabulary.

The compound components rendered outside the table's tree take their own `icons` prop, exactly
like `labels`: `DataTable.Search` (`search`), `DataTable.ColumnsPanel` (the panel slots),
`DataTable.SelectionBar` (`clearSelection`). App-wide replacement goes through theme
`defaultProps` — the next section's mechanism.

One behavioral contract: the `expandRow` chevron is rotated open by the stylesheet (a `rotate`
on the button's `svg`), so a replacement should point right at rest.

## Theme-level defaults

```tsx
const theme = createTheme({
  components: {
    DataTable: DataTable.extend({
      defaultProps: { highlightOnHover: true, verticalSpacing: "sm", labels: zhCN },
      classNames: { root: "app-table" }
    })
  }
});
```

The compound components register their own theme keys the same way: `DataTableSearch`, `DataTableColumnsPanel`, `DataTablePagination`, `DataTableSelectionBar`.

Those rendered outside the table's tree sit outside its Styles API and carry static classes instead, styleable directly: `.ledger-pagination-bar`, `.ledger-selection-bar`, and the columns panel's `.ledger-columns-panel` — with `-header`, `-list`, `-zone`, `-zone-label`, `-item`, `-handle`, `-label`, `-indicators` (the dimmed rest-state marks), `-controls` (the toolbar revealed on the hovered/focused row), and `-width-input` (the width field on a resizable row); the row being dragged carries `data-dragging`, a hidden column's row `data-hidden`.

## Layering, dark mode, RTL, motion

- Everything ships inside `@layer ledger`; cross-library layer order is the application's call (declare `@layer mantine, ledger;` first if you need to arbitrate).
- The table looks the same whether Mantine's stylesheet is layered (`styles.layer.css`) or not (`styles.css`, the default). Unlayered, Mantine's rules beat anything in a layer, so ledger never sets a property Mantine sets on the same element: it writes the variable Mantine's rule reads (a cell's padding through `--table-vertical-spacing` / `--table-horizontal-spacing`, an input's text alignment through `--input-text-align`), aligns header content in its own label box, and sets the rest inline (the tables' type and border model, the drag handles' cursor).
- The root is its own stacking context (`isolation: isolate`): the table's layers — pinned cells and rows, its scrollbars, the loading overlay — stack inside it, so nothing of the table paints over the page's own positioned elements, however low their `z-index`.
- Colors and metrics are Mantine variables only → dark mode is automatic.
- **Strict Content Security Policy**: a drag holds the page — the grabbing cursor, no text selected — through `body[data-ledger-dragging]` in `styles.css`, never through dnd-kit's `Cursor` and `PreventSelection` sheets, so a row drag and a header drag add no `<style>` at all. The columns panel's drag adds one, `Feedback`'s, which carries the lifted row under the pointer; Mantine's `getStyleNonce` is forwarded to dnd-kit's `StyleInjector`, so it carries the host's nonce under `style-src 'nonce-…'`.
- Offsets and gradients use logical properties with explicit `[dir="rtl"]` mirrors for the pinned-edge shades → RTL is automatic.
- Chevron rotations, columns-panel reveals, and drag sibling/drop animations respect `prefers-reduced-motion: reduce`; on devices
  without hover, columns-panel controls stay inline and clickable instead of relying on a reveal.

The kebab-case class contract is enforced mechanically by `@coldsmirk/stylelint-config` in CI — it does not rely on discipline.
