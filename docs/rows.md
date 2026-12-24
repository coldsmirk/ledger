# Rows

Row-level interaction, master–detail panels, tree data, and the loading/empty presentation.

## Row interaction

```tsx
<DataTable
  onRowActivate={(row, event) => openDrawer(row.original)}
  onRowDoubleClick={(row, event) => …}
  onRowContextMenu={(row, event) => { event.preventDefault(); … }}
  rowProps={row => ({ className: row.original.overdue ? "row-overdue" : undefined })}
  …
/>
```

- **`onRowActivate` is the one to reach for.** It means "the user chose this row" and fires whatever the input device: a primary click, or `Enter` on the current row when `enableActiveRow` is on. Its event is therefore `MouseEvent | KeyboardEvent`.
- `onRowClick` / `onRowDoubleClick` / `onRowContextMenu` are literal pointer events and stay pointer-only — their signatures say `MouseEvent` and they never receive anything else. A click fires `onRowClick` first, then `onRowActivate`. Wiring navigation to `onRowClick` alone leaves it unreachable by keyboard.
- Handlers receive the typed TanStack `Row`. A row that responds to a click renders `data-clickable` (pointer cursor).
- **A row's handlers answer the row itself.** Interactive things inside a row own their events, so `onRowClick`, `onRowActivate`, `onRowDoubleClick` and `onRowContextMenu` (and the click that makes a row current) ignore:
  - a click on a link, a button, a form control, a `label` or `summary`, editable content, or an element with an interactive role (`menuitem`, `checkbox`, `tab`, …) inside the row — an actions column you write needs no `event.stopPropagation()`, and a link in a cell opens once. A bare `tabindex` does not count: focusable is not interactive.
  - an event from a portal opened in the row — the items of a `Menu` whose target sits in a cell — which React bubbles through the row although the portal is elsewhere in the DOM;
  - the click (and the context menu) that ends a text selection made inside the row: dragging across a value to copy it selects it, it does not open the row. A double-click selects the word it lands on as its own effect, so it still reaches `onRowDoubleClick`.

  ledger's injected controls — selection checkboxes, expander chevrons, drag handles, editing cells and editors — keep stopping propagation at the cell, so a click beside the control inside its cell stays out of the row handlers too.
- On editable columns, the double-click that starts editing does not fire `onRowDoubleClick` ([editing.md](editing.md)).
- Anything else you need on the `<tr>` — attributes, `data-*`, hover handlers, inline styles — goes through `rowProps` ([DOM props](styling.md#dom-props)).

## Active row

`enableActiveRow` adds a single keyboard-reachable **current row**, deliberately independent from checkbox selection (a bulk-action set and a cursor are different things):

```tsx
<DataTable
  enableActiveRow
  defaultActiveRowId="42"
  onActiveRowIdChange={id => setPreviewId(id)}
  …
/>
```

- **Mouse**: clicking a row makes it current (before the row handlers fire); a click a row's handlers ignore ([above](#row-interaction)) does not move it, and neither do the injected checkbox and expander.
- **Keyboard**: the body viewport becomes a focus stop (visible focus ring). `↑`/`↓` move the current row (scrolling it into view, virtualized included), `Home`/`End` jump to the edges, `Enter` fires `onRowActivate` for the current row, `Space` selects or clears it where it can be selected ([selection.md](selection.md)), and `F2` starts editing it ([editing.md](editing.md#keyboard-and-lifecycle)). A key pressed in an interactive element inside the body, or in a portal opened from a cell (a menu's arrow keys), stays that element's and never moves the cursor.
- State rides the ledger-owned `activeRowId` trio (`activeRowId` / `defaultActiveRowId` / `onActiveRowIdChange`) — controlled works like every other slice, so a master–detail page can drive the highlight from the outside. A controlled change is not scrolled to: the page that moved the cursor scrolls with `handleRef.scrollToRow` when it wants the row in view ([api.md](api.md#imperative-handle)).
- **Rows the cursor cannot rest on**: `enableActiveRow` also takes a predicate, `(row) => boolean`, shaped like TanStack's `enableRowSelection` — for rows that are part of the table but not things to choose (a summary, a group's caption, a fixed system entry):

  ```tsx
  <DataTable enableActiveRow={row => row.original.kind === "field"} … />
  ```

  The arrow keys and `Home`/`End` pass over the rows it rejects, and a click on one leaves the current row where it was. Activation follows the cursor, so such a row is never activated either — not by `Enter`, and not by a click (`onRowActivate` does not fire; the literal `onRowClick` still does). What the keyboard cannot reach, the pointer cannot choose: `data-clickable` is absent on a rejected row unless `onRowClick` is set. A controlled `activeRowId` may still name one — it shows as current, and `Enter` activates nothing.
- Focus stays on the viewport as the current row moves, so each change is announced through a polite live region (`labels.currentRow`, naming the row by `getRowLabel`, else its leading visible data cell when that value is a non-empty string or finite number, else `labels.rowLabel(index)`, and a group row by the value its rows share — never `[object Object]` or `row.id`); the focus stop itself is named by `labels.rows` and *described* by `labels.rowNavigation` ([accessibility.md](accessibility.md)).
- The current row renders `data-active` and `aria-current`, resting at Mantine's calm light step (`--mantine-primary-color-light`) exactly as selection does; with `highlightOnHover`, hovering either state deepens it to `--mantine-primary-color-light-hover` rather than replacing it with the gray hover color. Inside a block of selected rows the cursor rests one step deeper — exactly one row is ever current, so it stays findable without an accent bar.

## Row ordering

```tsx
<DataTable
  enableRowOrdering
  data={steps}
  getRowId={step => step.id}
  onRowReorder={({ fromIndex, toIndex }) =>
    setSteps(current => {
      const next = [...current];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved!);

      return next;
    })}
  …
/>
```

Row order **is** data order — there is no order state, so a completed drag hands the move to the application and the application reorders `data`. `enableRowOrdering` (default `false`) plus an `onRowReorder` handler inject a drag-handle column (id `ledger:row-drag`, overridable via `rowDragColumn` on the same terms as `selectionColumn`); without the handler the switch is inert and nothing is injected.

- **Payload**: `onRowReorder({ row, fromIndex, toIndex })` — indexes into the `data` array with `arrayMove` semantics (remove at `fromIndex`, insert at `toIndex`). Deliberately no reordered-array convenience: under server pagination the table only holds a page, and for client data the splice above is the whole of it.
- **Pointer**: dragging a handle 5px (or holding it 250ms on touch) lifts the row (it dims in place, `data-dragging="pointer"`, and a ghost of the whole row — a pixel-exact snapshot — follows the pointer); the page keeps the grabbing cursor and selects no text, with no `<style>` added (`body[data-ledger-dragging]`); the target row draws a drop edge (`data-drop-side="before" | "after"`); dragging near the viewport edge auto-scrolls; `Escape` mid-drag cancels, and nothing else hears it ([columns.md](columns.md#drag-reordering)). A plain click does nothing and says nothing.
- **Keyboard**: the handle is a button named for assistive technology, with no tooltip ([accessibility.md](accessibility.md#keyboard)) — `Space`/`Enter` lifts, `↑`/`↓` move the insertion point one row among the rows shown (skipping the position that would change nothing), `Home`/`End` jump to the edges, `Space`/`Enter` or `Tab` drops (the focus staying on the handle, as on a column's grip), `Escape` cancels and nothing else hears it, and focus leaving the handle otherwise abandons the lift. No ghost follows the keys, so the lifted row is all there is to read: it keeps its full ink and stands on the hover plane (`data-dragging="keyboard"`), never dimmed below its contrast.
- **Announcements**: every step of either channel is said through the table's polite live region — `labels.reorderLifted` / `reorderMoved` / `reorderDropped` / `reorderCanceled`, the row at its place of how many among the rows shown (counted in display order, so a second page or a pinned row apart never skews it) — naming rows by `getRowLabel`, else a scalar leading cell, else `labels.rowLabel(index)`, matching the active row; each handle is named by its row the same way (`labels.reorderItem(item)`). A tree speaks its own keys ([below](#tree-row-ordering)).
- **Tab sequence**: with `enableActiveRow`, the body is the table's one Tab stop and only the current row's handle stands in the sequence — the arrows choose the row, `Tab` reaches its handle — so a keyboard user never crosses a handle per row (the WAI-ARIA grid practice of one stop per composite). A handle focused by the pointer makes its row current. Without `enableActiveRow`, every handle is a stop of its own: nothing else would reach it.
- **When order is not data order**: on flat data, while sorting, a column filter, the global search, or grouping is active, a "reorder" has no data-order meaning — the handles disable and their tooltip says why (`labels.rowOrderingUnavailable`). `enableRowOrdering` also accepts a per-row predicate, `(row) => boolean`, to omit the handle on immovable rows. On tree data (`getSubRows`), pair `enableRowOrdering` with `onTreeRowDrop` instead of `onRowReorder` ([below](#tree-row-ordering)); passing `onRowReorder` alone with `getSubRows` injects nothing and warns in dev.
- **Interplay**: pinned rows carry no handle and are never drop targets (their order is pinning state, not data order); a row's open detail panel travels with it, so "after" an expanded row draws the indicator below the panel; the injected column keeps the stop-propagation covenant — a drag never fires `onRowClick`.

## Master–detail panels

```tsx
<DataTable
  renderDetailPanel={row => <PersonDetail person={row.original} />}
  getRowId={person => person.id}
  …
/>
```

- Declaring `renderDetailPanel` injects the expander column and makes every row expandable; the chevron toggles a full-width panel row (`<td colSpan={…}>` with the `detailPanel` selector) directly beneath its row. When the table overflows horizontally, the panel's inner `[data-detail-content]` box sticks to the scrollport's start edge and caps at `--ledger-viewport-width`, so the open panel stays framed within the visible width instead of clipping or scrolling out with the columns.
- Expansion state rides the `expanded` trio (TanStack `ExpandedState`); pair it with `getRowId` so panels survive refetches.
- Under virtualization each open panel is a **synthetic display row** — exactly one `<tr>` per virtual item, so dynamic-height measurement stays correct ([virtualization.md](virtualization.md)).
- Row pinning preserves that pair: an expanded top/bottom row renders its panel directly after it in the same measured sticky zone ([pinning.md](pinning.md)).
- There is deliberately no expand-all affordance for detail panels — a master–detail table opens panels one at a time; expand-all belongs to trees.

## Tree data

```tsx
<DataTable
  enableActiveRow
  expanderPlacement="inline"
  enableExpandAll={false}
  getSubRows={node => node.children}
  getRowCanExpand={row => row.original.hasChildren}
  getRowLoading={row => loadingIds.has(row.id)}
  getRowId={node => node.id}
  renderFullWidthRow={row => row.original.placeholder ? <BranchFooter row={row.original} /> : null}
  …
/>
```

- `getSubRows` wires TanStack's sub-row model: child rows render beneath their parent, indented 20px per depth level on the first data cell, and the table switches to WAI-ARIA `role="treegrid"` with `role="gridcell"` cells, `aria-level`, `aria-posinset`, `aria-setsize`, and `aria-expanded` on expandable rows only ([accessibility.md](accessibility.md)).
- **Expander placement**: by default (`expanderPlacement="column"`), the expander sits in its own leading column (`ledger:expander`) whose header carries an expand-all / collapse-all toggle (suppress with `enableExpandAll={false}` on lazy trees). Set `expanderPlacement="inline"` to render the chevron inline at the start of the first data cell beside the row's indentation, with a fixed-width spacer on leaves so sibling text aligns.
- **Lazy loading**: `getRowCanExpand` lets branch rows show an expander before their children are loaded; `getRowLoading` swaps the chevron for a compact spinner and sets `aria-busy` on the row and toggle without disabling the button (keeping focus on it while children load). `getRowTreeMeta` optionally overrides `aria-posinset` / `aria-setsize` when a branch has more siblings on the server than are loaded.
- **Inline status and load-more rows**: `renderFullWidthRow` lets any row render as one indented full-width cell (`colSpan` across all columns, viewport-clamped on horizontal overflow via `[data-full-width-content]`, aligned past any leading internal columns and inline expander spacer and indented by depth), so lazy branch loaders, retry controls, or "Load more" rows live inside `getSubRows` as normal virtualized rows.
- **Keyboard navigation**: with `enableActiveRow`, `ArrowRight` expands a collapsed branch or moves to its first child when already expanded, and `ArrowLeft` collapses an expanded branch or moves to its parent; announcements use `labels.currentTreeRow` and the viewport description uses `labels.treeNavigation`.
- Expansion rides the same `expanded` trio as detail panels. `renderDetailPanel` and `getSubRows` can coexist — the expander is shared and an expanded row shows both its children and its panel.
- Sorting and filtering apply TanStack's default tree semantics; the deep-tuning knobs (`filterFromLeafRows`, `maxLeafRowFilterDepth`, `paginateExpandedRows`, `enableSubRowSelection`) pass through `tableOptions` ([state.md](state.md)).

### Tree row ordering

Pair `getSubRows` with `enableRowOrdering` (boolean or per-row predicate) and `onTreeRowDrop({ row, targetRow, position })` to drag-reparent and reorder rows in a tree:

- **Three drop zones**: pointer drags split each row vertically into top 25% (`"before"`), middle 50% (`"inside"` — reparenting under `targetRow`), and bottom 25% (`"after"`). Set `enableTreeSiblingOrdering={false}` when a tree has no explicit sibling order; the whole row then targets `"inside"`.
- **Root drop zone**: set `enableTreeRootDrop` to reveal an out-of-flow top-level drop zone overlaid on the header strip (or the top of the main frame when headers are hidden) (`labels.rowReorderToRoot`, delivering `targetRow: null, position: "inside"`) while dragging a nested row (`depth > 0`), without shifting any body row.
- **Legality**: ledger rejects self-drops, ancestor-into-descendant cycles, and no-op moves (already root, already a direct child on `"inside"`, or already immediately adjacent on `"before"`/`"after"`). Pass `canDropTreeRow` to enforce additional rules (for example, rejecting placeholder rows).
- **Keyboard**: lifting a handle anchors at the lifted row's position so `↑`/`↓` step to the nearest legal placement above/below (and `Home`/`End` jump to the top/bottom edges), deduplicating adjacent same-parent boundaries. A tree's move is said beside or inside the row it lands by, never as a place of how many: `labels.rowReorderLifted`, `rowReorderTarget` (`"Before …"`, `"Inside …"`, `"After …"`), `rowReorderToRoot`, `rowReorderDropped` and `rowReorderCanceled`.

## Loading, empty, and error states

| Prop | Presentation |
| --- | --- |
| `loading` with **no rows yet** | Skeleton rows, as many as fill the body ([below](#before-the-first-rows)), and bars for every head of a table with a column that takes its width from the rows ([below](#before-the-first-rows)) |
| `loading` with rows present | A blurring `LoadingOverlay` over the rows — the data stays visible during refetches, and takes no press. The heads, the footer and the pagination bar stay clear of it and take every press meanwhile, so a second press on a head is heard |
| `loadingMore` | A trailing loader row under the last data row ([virtualization.md](virtualization.md)) |
| `loadMoreError` | Replaces the trailing loader row with the message (`true` uses `labels.loadMoreError`; a node replaces it) plus a retry button that fires `onEndReached` again, held while the page is asked for again ([below](#asking-for-the-next-page-again)) |
| Zero rows and not loading | The `emptyState` node — or the default Mantine `EmptyState` — overlaid and centered in the visible body region (`data-empty` on the root gives the region a 16rem floor under indefinite parents) |
| `error` | An error panel (warning icon; `true` uses `labels.error`, a node replaces the message; `onRetry` adds a retry button). With stale rows present it overlays them behind a body-tinted scrim; it takes precedence over the empty state |

The default empty rendering distinguishes two situations: zero rows with a column filter or global search active shows `labels.noResults` under a search icon (the data exists — nothing matched), while a genuinely empty data set shows `labels.empty` under an inbox icon. A custom `emptyState` node replaces both.

```tsx
<DataTable
  loading={query.isLoading}
  error={query.isError}
  onRetry={() => query.refetch()}
  emptyState={<EmptyIllustration onCreate={openCreateModal} />}
  …
/>
```

The root exposes `data-loading` while loading (`aria-busy` sits on the ARIA table), `data-empty` on the empty states, and `data-error` while the error panel shows; the panel itself carries `data-variant="no-data" | "no-results" | "error"`. All states center inside the elastic scroller, so they respect the adaptive sizing contract ([sizing.md](sizing.md)).

### Before the first rows

A column as wide as what it holds (`meta.autosize`, `meta.minSizeFromContent`) has no place until there is something in it, and the columns beside it stand where it leaves them. So while `loading` is set, no row is here and none has been read yet, the heads are bars like the skeleton's: the words come with the rows, where they will stay, and nothing that was in sight moves as the rows arrive. The root says so by `data-skeleton-header`.

- **A table whose columns have their widths without the rows** shows its heads from the start: nothing of them will move.
- **Once rows were read**, the columns keep the places these gave them ([sizing.md](sizing.md#measured-widths)), so a page that empties the table while it is on its way leaves the heads as they are. New column definitions ask for other rows, and are bars until they come.
- **The skeleton fills the body**: as many rows as it takes, each as tall as the table's own, the last of them cut by the body's edge as a row of yours would be, and no more than a page brings where the table is paginated. Its bars hold what your rows will: a [pinned column](pinning.md#column-pinning) stands at its edge in it too. Nothing scrolls up or down meanwhile, and a body that was scrolled down begins at its top, with the skeleton as with the rows that come. So a table under a height at most (`mah`) stands from its first frame as high as its rows will make it. Where the host knows how many rows are on their way (`loadingRowCount`, counted apart or kept from an earlier read), the skeleton draws that many, and still no more than fill the body: a table as tall as its rows stands from its first frame as high as its rows will make it. Where it does not know, and the body is as tall as its rows (`scrollbars="x"`, or a table with no height of its own) or not measured yet, the page size counts them, between 3 and 12. Precedent: MUI X rounds the rows its viewport takes up, and clips the last.
- **The skeleton comes in after a pause** of 150ms, heads and rows alike: an answer that is quicker shows none of it, only the table's lines and then its rows.
- The words are out of sight alone: each column keeps its name for a screen reader, and `aria-busy` on the table says that it is on its way.

### Asking for the next page again

The retry under the rows is pressed while the person reading is at the end of them, and it keeps them there: from its press until the page is answered it is **held** — it stays where it is with the focus on it, says `aria-busy` and `aria-disabled`, shows a turning `Loader` in its icon's place, at its size and in its label's colour so the two dim together, and a press asks nothing. It is never natively disabled, which would drop the focus to the page; Mantine's `loading` disables, so the retry does not use it. The row says `labels.loadingMore` as a polite status meanwhile, and the failure only as an alert.

The host says nothing new for it. The page is on its way while `loadingMore` is set, and a host may keep `loadMoreError` standing while it asks again or clear it as it asks — the row and its button stay either way:

```tsx
<DataTable
  onEndReached={() => hasNextPage && fetchNextPage()}
  loadingMore={isFetchingNextPage}
  loadMoreError={isFetchNextPageError}
  …
/>
```

- **Each press asks once.** The retry spends `onEndReached`'s once-per-`data` guard ([virtualization.md](virtualization.md)) as an arrival at the end does, so the table asks nothing more by itself for that `data`: only another press, or new `data`, asks again.
- **Answered with a failure**, the same button keeps the focus, and the row says the failure as an alert again.
- **Answered with the page**, the row goes; a focus the retry held goes to the rows' viewport (named `labels.rows`), so the keyboard goes on from the rows the page brought — never to the page's body. A focus elsewhere is left where it is.
- A host that never sets `loadingMore` is answered when it passes new `data` or a new `loadMoreError`.

The row carries `data-error` while the failure shows and `data-pending` while the retry is held; the button is the `loaderRowRetry` selector (`.ledger-loader-row-retry`), whose `scroll-margin-block` leaves the room a focus mark of ordinary width needs when the browser scrolls the focused retry to the viewport's end ([styling.md](styling.md)). The row's line keeps one 8px gap in every state, which stands that focus mark clear of the line's last letter.
