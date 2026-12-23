# Pinning

Column pinning sticks columns to the horizontal edges; row pinning sticks rows to the vertical edges. Both are sticky-positioned within the table's own scroll regions — the layout contract of [sizing.md](sizing.md) is unaffected.

## Column pinning

`enableColumnPinning` is **on by default**: each row of the [columns panel](columns.md#the-columns-panel) carries a three-state control — pin start / unpin / pin end (per-column opt-out via `enablePinning: false` on the def). TanStack v9 renamed the positions to the logical `start` / `end` (left/right in LTR, mirrored in RTL); state rides the `columnPinning` trio with the v9 `ColumnPinningState` shape verbatim (`{ start: string[], end: string[] }`, both arrays required):

```tsx
<DataTable
  defaultColumnPinning={{ start: ["name"], end: ["actions"] }}
  …
/>
```

Mechanics worth knowing:

- Pinned cells are `position: sticky` with offsets summed from the **engine-resolved widths** ([sizing.md](sizing.md#column-widths)) and written as CSS variables — the offsets are exact for grow columns too, and resizing shifts every pinned offset **without re-rendering rows**. Header and footer cells pin the same way inside their own viewports, so all regions stick in unison.
- The boundary cell of each pinned block renders an **edge shade** (`data-pinned-edge`), visible only while content is actually scrolled past that edge (`data-scrolled-start` / `data-scrolled-end` on the root) — so an unscrolled table shows no phantom shadows. The edge is a hairline in `--ledger-border-color` and the shade a narrow fade in `--ledger-edge-shade` ([styling.md](styling.md#css-custom-properties)), so a pinned block reads as one plane over the columns scrolling beneath it rather than as a bar beside them. With `withColumnBorders` an end-pinned block's own leading border is its edge, and no second line is drawn beside it.
- Every offset uses logical properties (`inset-inline-*`), so RTL mirrors for free.
- Pinned cells read their background from the `--ledger-row-bg` pipeline: stripes, hover, and selected tints are always covered correctly. On a plain row they are opaque in `--ledger-body-bg`, the surface the table sits on — set it when that is not the page body ([styling.md](styling.md#css-custom-properties)).
- The injected row-drag, selection, and expander columns are pinned to the start in that display order, ahead of user pins, merged invisibly over the consumer's slice — they never appear in your `columnPinning` state, and neither the panel nor `column.pin()` can put them there. They are the first to let go where [room runs short](#room-for-what-scrolls).
- **What is scrolled into view stops clear of what is pinned.** A control reached by Tab, a cell your own code calls `scrollIntoView` on or a row asked for by [`scrollToRow`](api.md#imperative-handle) comes to rest beside the pinned columns and rows, never beneath them, which is what WCAG 2.2 asks of a focused control ([2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)); so does a head reached by Tab, and the body goes along with it. The cells and rows that scroll take the measured widths and heights of what is pinned as their `scroll-margin`, and the rows the height of the [sideways bar's room](sizing.md#room-for-the-sideways-bar) where that is more. What is itself held is in view wherever the table stands, and scrolls nothing.
- **A focus that is to be seen brings its control out from beneath what is pinned.** A browser scrolls only for what stands outside its region, so the table does the rest: where a focused control matches `:focus-visible` and is partly or wholly covered, it scrolls by as much as is covered, and nothing around the table moves. Everything else stays where it is: a control under the pointer that presses it, one out of sight that is given the focus with `preventScroll`, as a page does that puts back what it was left with, and the whole table as its window is left and returned to.
- **A pinned column's position comes from its index in `columnPinning.start` / `.end`, not from `columnOrder`** (TanStack maps the array), which is why the columns panel reorders a pinned zone by rewriting that array instead.
- Header drag-reorder follows the same rule: center drops rewrite `columnOrder`, while start/end drops rewrite that pinning slice. A column can only drop inside its current zone; use the pin controls to move between zones.
- `columnPinning` belongs to the default `persistState` layout set ([state.md](state.md)).

### Room for what scrolls

A pinned column that takes the room of all the others leaves nothing to scroll beside it, which is what a phone or a narrow panel makes of a table pinned on a wide screen. So pinned columns are held at their edge only as far as what scrolls keeps the width of one column: **150 px**, the default `size`, or all of it where the scrolling columns are narrower. The first column pinned at the start is worth more of a narrow table, and may leave **120 px**. There is nothing to set.

The room is given in the order of what a reader needs:

1. the columns pinned at the start, from the edge inward: the first says whose row it is;
2. those pinned at the end, from their edge inward;
3. ledger's own at the start (drag handle, checkbox, chevron), together: they name nothing.

One that no longer fits **lets go**: it keeps its place in the row and scrolls away with the rest, and carries no `data-pinned`. The pinning itself is not touched — `columnPinning`, `onColumnPinningChange` and the columns panel go on saying what was pinned — and the column is held again as soon as the table is wide enough, with no code of yours. So pin the column that names a row at every width, and leave the phone to the table.

Precedent: AG Grid keeps 50 px of its center in view and unpins what overflows; MUI X and Ant Design leave it to the application.


## Row pinning

`enableRowPinning` (default `false`) renders TanStack's pinned rows sticky: top rows stick under the header, bottom rows above the lower edge.

```tsx
<DataTable
  enableRowPinning
  defaultRowPinning={{ top: ["summary-row"], bottom: [] }}
  …
/>
```

- State rides the `rowPinning` trio (TanStack `RowPinningState`, `{ top: string[], bottom: string[] }`). ledger provides the **state and the sticky rendering**; the trigger affordance is the page's call — typically an actions column calling `row.pin("top")` / `row.pin(false)`, since a universal per-row pin button would be noise.
- Offsets are **measured, not assumed**: the header lives outside the body scroller ([sizing.md](sizing.md)), so the first top-pinned item sticks at the scroller's own top edge and each following one offsets by the measured heights above it (ResizeObserver-tracked); bottom items mirror upward. Multiple pinned rows therefore stack instead of piling onto one edge, row-height changes re-measure automatically, and replacing/reordering rows rebinds observation even when the item count stays unchanged.
- Pinned rows render outside the virtual window — always mounted, even with `virtualizedRows` on; only center rows virtualize. Pinned columns are the same story under `virtualizedColumns`: only center columns window ([virtualization.md](virtualization.md#column-virtualization)).
- An expanded pinned row's detail panel is the next measured item in the same sticky zone, so the row and panel remain together without overlap.
- Pinned rows are excluded from stripe parity and carry `data-pinned-row="top" | "bottom"` plus an opaque background so scrolling content passes beneath them.
- Pinned rows never render twice — the body draws the top set, the center (unpinned) rows, then the bottom set. TanStack's `keepPinnedRows` default (`true`) keeps a pinned row visible even when filtering or pagination would exclude it; pass `tableOptions={{ keepPinnedRows: false }}` to hide it with the rest ([state.md](state.md)).
