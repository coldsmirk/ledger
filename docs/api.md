# API reference

The complete public surface of `@coldsmirk/ledger-mantine`, as implemented. Feature semantics live in the guides; this page is the lookup table.

- [Entry points and re-exports](#entry-points-and-re-exports)
- [`UseDataTableOptions`](#usedatatableoptionstdata) (behavior — hook mode and sugar mode alike)
- [`DataTableProps`](#datatablepropstdata) (presentation)
- [Column `meta`](#column-meta)
- [Editing types](#editing-types)
- [Filter types](#filter-types)
- [Persistence types](#persistence-types)
- [Imperative handle](#imperative-handle)
- [Compound components](#compound-components)
- [Columns outside their cells](#columns-outside-their-cells)
- [`toCsv`](#tocsv)
- [Labels](#labels)
- [Icons](#icons)
- [`meta.ledger`](#metaledger)

## Entry points and re-exports

```ts
import {
  DataTable,            // the component (+ .Search / .ColumnsPanel / .Pagination / .SelectionBar)
  useDataTable,         // options → bare TanStack Table instance
  toCsv,                // CSV export over a table instance
  isDataTableScrollSnapshot, // type guard for serialized scroll snapshots
  isInjectedColumn,     // whether a column id is ledger's own control column
  columnVariables,      // the CSS variable names of a column's width and held offsets
  defaultLabels,        // English label set
  defaultIcons,         // vendored Lucide glyph set
  createColumnHelper,   // TanStack, re-exported
  flexRender            // TanStack, re-exported
} from "@coldsmirk/ledger-mantine";

import { zhCN } from "@coldsmirk/ledger-mantine/locales";
import "@coldsmirk/ledger-mantine/styles.css";
```

Re-exported TanStack types (consumers never import `@tanstack/*`): `ColumnDef`, `Column`, `Row`, `Cell`, `Header`, `HeaderGroup` (each pre-bound to the canonical v9 feature set, keeping their v8 arity — `LedgerFeatures` is exported for advanced typing), `RowData`, `SortingState`, `ColumnFiltersState`, `PaginationState`, `RowSelectionState`, `ExpandedState`, `ColumnVisibilityState`, `ColumnPinningState` (`{ start, end }`), `ColumnOrderState`, `ColumnSizingState`, `GroupingState`, `RowPinningState`, and the table instance as **`TableInstance`** (v9's enriched React shape — `state`, `Subscribe`, `FlexRender` included; renamed to avoid the collision with Mantine's `Table`). `createColumnHelper` is ledger's feature-bound wrapper: `createColumnHelper<Person>()`, exactly the v8 calling shape. Its methods are v9's — `accessor` / `display` / `group` / **`columns`**, the last being the variadic-tuple wrapper a `group`'s children need so each keeps its own `TValue` ([columns.md](columns.md#header-groups-and-footers)).

ledger-owned types: `DataTableProps`, `DataTableBaseProps`, `DataTableSearchProps`, `DataTableColumnsPanelProps`, `DataTablePaginationProps`, `DataTableSelectionBarProps`, `DataTableSelectionBarClearPlacement`, `UseDataTableOptions`, `DataTableHandle`, `DataTableScrollbars`, `DataTableScrollOptions`, `DataTableScrollSnapshot`, `DataTableLabels`, `DataTableIcons`, `DataTableIconProps`, `DataTableIconComponent`, `DataTableFilterVariant`, `DataTableFilterConfig`, `DataTableEditRenderer`, `DataTableEditConfig`, `DataTableEditContext`, `DataTableInstantEditRenderer`, `DataTableInstantEditConfig`, `DataTableInstantEditContext`, `DataTableEditCommit`, `DataTableEditingCell`, `DataTableEditTrigger`, `DataTableEditMode`, `DataTableRowEditCommit`, `DataTableRowReorder`, `DataTableTreeDropPosition`, `DataTableTreeRowDrop`, `DataTableTreeRowMeta`, `DataTableExpanderPlacement`, `DataTableExportMeta`, `DataTablePersistState`, `DataTablePersistableSlice`, `DataTableElementProps`, `LedgerMeta`, `LedgerEditingController`, `LedgerInstantEditingController`, `LedgerRowEditingController`, `LedgerRowEditor`, `LedgerCellEditor`, `ToCsvOptions`, `DataTableColumnVariables`, plus the Styles API types `DataTableFactory`, `DataTableStylesNames`, `DataTableCssVariables`. Value exports beyond the components: `toCsv`, `isDataTableScrollSnapshot`, `isInjectedColumn`, `columnVariables`, `createColumnHelper`, `flexRender`, `defaultLabels`, `defaultIcons`, and the editor factories `textEditor` / `numberEditor` / `selectEditor` / `checkboxEditor`.

Package exports: `.` (dual ESM+CJS with types), `./locales`, `./styles.css`, `./package.json`. Peers: `@mantine/core` ^9, `@mantine/dates` ^9, `@mantine/hooks` ^9, `react`/`react-dom` ^19.2 (`dayjs` arrives transitively as `@mantine/dates`' own peer). Direct dependencies: `@tanstack/react-table` ^9.2 (ESM-only upstream; the CJS build relies on Node ≥ 24 `require(esm)`), `@tanstack/react-virtual` ^3.14, `@dnd-kit/react` / `@dnd-kit/dom` / `@dnd-kit/helpers` ^0.5, `clsx`.

## `UseDataTableOptions<TData>`

Accepted by `useDataTable(options)` and, flattened, by `<DataTable …>` in sugar mode. A `table` made by `useDataTable` holds its options already, so none of them stands beside it: each is a type error there, and one that reaches it untyped does nothing and says so in development.

### Data

| Option | Type | Notes |
| --- | --- | --- |
| `data` | `TData[]` | Keep the identity stable per snapshot |
| `columns` | `ColumnDef<TData, any>[]` | Raw TanStack defs; keep the identity stable |
| `getRowId` | `(row, index, parent?) => string` | Stable ids — required in practice for selection/expansion/editing |
| `getRowLabel` | `(row: Row<TData>) => string` | Human-readable row name for active-row and reorder announcements and the names of the row's selection box, expander and drag handle ([rows.md](rows.md#active-row)) |
| `defaultColumn` | `Partial<ColumnDef<TData, unknown>>` | TanStack's column defaults |

### Feature switches

| Option | Default | Guide |
| --- | --- | --- |
| `enableSorting` | `true` | [sorting.md](sorting.md) |
| `enableMultiSort` | `true` (shift-click appends) | [sorting.md](sorting.md) |
| `enableSortingRemoval` | `true` (third click clears) | [sorting.md](sorting.md) |
| `enableColumnFilters` | `true` | [filtering.md](filtering.md) |
| `enableGlobalFilter` | `false` | [filtering.md](filtering.md) |
| `enablePagination` | `false` | [pagination.md](pagination.md) |
| `enableRowSelection` | `false` — `boolean \| (row) => boolean` | [selection.md](selection.md) |
| `enableMultiRowSelection` | `true`; `false` = single-select | [selection.md](selection.md) |
| `enableColumnResizing` | `false` (ledger-owned switch; TanStack's `columnResizingFeature` is unregistered — [sizing.md](sizing.md#resizing-interplay)) | [columns.md](columns.md) |
| `enableColumnPinning` | `true` | [pinning.md](pinning.md) |
| `enableColumnOrdering` | `false` (ledger-owned name; per-column opt-out via `enableOrdering: false` on `ColumnDef`) | [columns.md](columns.md) |
| `enableHiding` | `true` | [columns.md](columns.md) |
| `enableEditing` | `true` (columns still opt in via `meta.edit`) | [editing.md](editing.md) |
| `enableActiveRow` | `false` — `boolean \| (row) => boolean` (ledger-owned; keyboard-reachable current row; a predicate keeps the rows it rejects out of the cursor's reach and out of activation) | [rows.md](rows.md#active-row) |
| `enableRowOrdering` | `false` — `boolean \| (row) => boolean` (ledger-owned; drag-handle reordering — pairs with `onRowReorder` on flat data or `onTreeRowDrop` with `getSubRows`; predicate hides handles on immovable rows) | [rows.md](rows.md#row-ordering) |
| `enableGrouping` | `false` | [grouping.md](grouping.md) |
| `enableRowPinning` | `false` | [pinning.md](pinning.md) |
| `enableCellSpanning` | `true` — defs opt in via `spanRows` / `spanColumns`; ignored while `virtualizedRows` / `virtualizedColumns` | [columns.md](columns.md#merged-cells) |

### Hierarchy and master–detail

| Option | Type | Guide |
| --- | --- | --- |
| `getSubRows` | `(row: TData) => TData[] \| undefined` | [rows.md](rows.md#tree-data) |
| `getRowCanExpand` | `(row: Row<TData>) => boolean` — per-row expandability (TanStack name); lets lazy trees mark unloaded branch rows expandable | [rows.md](rows.md#tree-data) |
| `getRowLoading` | `(row: Row<TData>) => boolean` — replaces the row's expander chevron with a spinner and sets `aria-busy` without disabling focus | [rows.md](rows.md#tree-data) |
| `getRowTreeMeta` | `(row: Row<TData>) => DataTableTreeRowMeta \| undefined` — optional `{ posInSet?, setSize? }` override for `aria-posinset` / `aria-setsize` | [rows.md](rows.md#tree-data) |
| `enableExpandAll` | `boolean`, default `true` — shows the expand-all toggle in the expander header on trees; set `false` for lazy trees | [rows.md](rows.md#tree-data) |
| `expanderPlacement` | `"column"` (default) `\| "inline"` — dedicated leading column vs inline beside tree indentation in the first data cell | [rows.md](rows.md#tree-data) |
| `renderDetailPanel` | `(row: Row<TData>) => ReactNode` | [rows.md](rows.md#masterdetail-panels) |
| `selectionColumn` / `expanderColumn` | `Partial<ColumnDef<TData, unknown>>` | Merged over the injected def; `id` is reserved ([selection.md](selection.md#overriding-the-injected-column)) |

### Row ordering

| Option | Type | Guide |
| --- | --- | --- |
| `onRowReorder` | `(reorder: DataTableRowReorder<TData>) => void` — `{ row, fromIndex, toIndex }`, `arrayMove` semantics over flat `data` | [rows.md](rows.md#row-ordering) |
| `onTreeRowDrop` | `(drop: DataTableTreeRowDrop<TData>) => void` — `{ row, targetRow, position }` (`"before" \| "inside" \| "after"`; `targetRow: null` for top-level drop zone) | [rows.md](rows.md#tree-row-ordering) |
| `canDropTreeRow` | `(drop: DataTableTreeRowDrop<TData>) => boolean` — additional drop predicate layered over ledger's built-in cycle guard | [rows.md](rows.md#tree-row-ordering) |
| `enableTreeSiblingOrdering` | `boolean`, default `true` — enables `"before"` / `"after"` zones beside `"inside"` reparenting; `false` restricts to `"inside"` | [rows.md](rows.md#tree-row-ordering) |
| `enableTreeRootDrop` | `boolean`, default `false` — shows a top-level drop zone above the body while dragging a nested row (`depth > 0`) | [rows.md](rows.md#tree-row-ordering) |
| `rowDragColumn` | `Partial<ColumnDef<TData, unknown>>` | Overrides the injected handle column, on `selectionColumn`'s terms |

### Client/server split

| Option | Type / default | Guide |
| --- | --- | --- |
| `sortingMode` / `filterMode` / `paginationMode` | `"client" \| "server"`, default `"client"` | [state.md](state.md) |
| `rowCount` | `number` — server-mode total; `pageCount` derived | [pagination.md](pagination.md) |

### Editing

| Option | Type / default | Guide |
| --- | --- | --- |
| `editTrigger` | `"double-click"` (default) `\| "click"` | [editing.md](editing.md) |
| `editMode` | `"cell"` (default) `\| "row"` — row-atomic editing with `onRowEditCommit` | [editing.md](editing.md#row-mode) |
| `onEditCommit` | `(change: DataTableEditCommit<TData>) => void \| Promise<void>` | [editing.md](editing.md) — cell mode |
| `onRowEditCommit` | `(change: DataTableRowEditCommit<TData>) => void \| Promise<void>` | [editing.md](editing.md#row-mode) — row mode, one call per row |

### State slices

One trio per slice — `x` (controlled) / `defaultX` (uncontrolled) / `onXChange(resolvedValue)`; shapes verbatim TanStack v9 ([state.md](state.md)): `sorting`, `columnFilters`, `globalFilter`, `pagination`, `rowSelection`, `expanded`, `columnVisibility`, `columnPinning` (`{ start, end }`), `columnOrder`, `columnSizing`, `grouping`, `rowPinning` — plus the ledger-owned `editingCell` / `onEditingCellChange` and `editingRowId` / `onEditingRowIdChange` (editing has no meaningful default, so neither slice takes a `defaultX`; the pair you use follows `editMode`, [editing.md](editing.md)) and `activeRowId` / `defaultActiveRowId` / `onActiveRowIdChange` (with `enableActiveRow`, [rows.md](rows.md#active-row)).

### Persistence and escape hatch

| Option | Type | Notes |
| --- | --- | --- |
| `persistState` | [`DataTablePersistState`](#persistence-types) | [state.md](state.md#persisted-state) |
| `filterFns` | `Record<string, FilterFn>` | First-class registry (v9 slots): ids become valid `filterFn`/`globalFilterFn` strings, merged over the built-ins, read once at mount; ledger's two ids are reserved |
| `tableOptions` | `Partial<TableOptions>` with `globalFilterFn` widened to accept any string | Base layer; managed keys (`features` included) override with a dev warning |

## `DataTableProps<TData>`

`DataTableBaseProps` extends Mantine `BoxProps` (all sizing/spacing style props), `StylesApiProps<DataTableFactory>` (`classNames` / `styles` / `vars` / `unstyled` / `attributes`), and `ElementProps<"div">`. Combined with either `{ table }` or the flattened behavior options above.

The two do not go together: an instance holds its own options, and would read nothing of one given beside it. TypeScript says so of one of them, the option or the `table` — *Type '…' is not assignable to type 'undefined'* — since a table is made of options or given ready-made, never both; move the option to `useDataTable`. A component of your own around a table that is given ready-made takes `DataTableBaseProps<TData> & { table: TableInstance<TData> }`; one written as `Omit<DataTableProps<TData>, …>` mixes the two forms and does not compile.

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `table` | `TableInstance<TData>` | — | Hook mode; excludes every option of [`useDataTable`](#usedatatableoptionstdata) |
| `ref` | `Ref<HTMLDivElement>` | — | Root element (React 19 ref-as-prop) |
| `handleRef` | `Ref<DataTableHandle<TData>>` | — | [Imperative handle](#imperative-handle) |
| `striped` | `boolean \| "odd" \| "even"` | `false` | `true` = `"odd"` |
| `stripedColor` | `MantineColor` | theme hover color | |
| `highlightOnHover` | `boolean` | `false` | |
| `highlightOnHoverColor` | `MantineColor` | theme hover color | |
| `withTableBorder` | `boolean` | `false` | |
| `withColumnBorders` | `boolean` | `false` | |
| `withRowBorders` | `boolean` | `true` | Separators between rows — never under the last one ([styling.md](styling.md#borders)) |
| `withBottomBorder` | `boolean` | `false` | The closing line on the body's bottom edge (and under a footer) for a table without a frame ([styling.md](styling.md#borders)) |
| `borderColor` | `MantineColor` | theme default border | |
| `radius` | `MantineRadius` | — | Rounds the table box (root and the header + body + footer frame) and clips to it; the `withTableBorder` frame follows ([styling.md](styling.md#forwarded-mantine-props)) |
| `size` | `MantineSize` | `"sm"` | The type, the cell padding, a row's height and every control's size as one word ([styling.md](styling.md#size)) |
| `rowHeight` | `number \| string` | — | Minimum height of body rows (`40`, `"2.5rem"`, `"var(--row-height)"`); written to `--ledger-row-height` and read by both body cells and the row virtualizer's estimate ([styling.md](styling.md#row-height)) |
| `verticalSpacing` | `MantineSpacing` | the size's (`0` on the body while `rowHeight` / `--ledger-row-height` is set) | Overrides the size's block padding |
| `horizontalSpacing` | `MantineSpacing` | the size's | Overrides the size's inline padding |
| `tabularNums` | `boolean` | `false` | |
| `tableMinWidth` | `number \| string` | — | Content-width floor ([sizing.md](sizing.md)) |
| `scrollingMinWidth` | `number` | `120` | The least width, in px, that what scrolls keeps beside the pinned columns, or its widest column's where that is narrower; those that would leave less are released until the table is wide enough. `0` holds as many as fit ([pinning.md](pinning.md#room-for-what-scrolls)) |
| `onReleasedColumnsChange` | `(columnIds: string[]) => void` | — | The pinned columns there is no room to hold are others: their ids in display order, `[]` once all are held or the table leaves the page ([pinning.md](pinning.md#room-for-what-scrolls)) |
| `scrollbars` | `"xy" \| "x"` | `"xy"` | `"x"` grows the table to its rows' full height and scrolls sideways alone ([sizing.md](sizing.md#horizontal-only-scrolling)) |
| `columnMinSizeFromHeader` | `boolean \| number` | `false` | Every column at least as wide as its header, or as that many pixels of it, unless its own `meta.minSizeFromHeader` says otherwise ([sizing.md](sizing.md#a-minimum-from-what-is-drawn)) |
| `columnGrow` | `boolean` | — | What a column that has no `meta.grow` of its own does with the room to spare: an equal part of it, or none. Unsaid, the columns with no width of their own take it — every column, where all have one ([sizing.md](sizing.md#room-to-spare)) |
| `virtualizedRows` | `boolean \| { estimateHeight?: number; overscan?: number }` | `false` | Object defaults: `rowHeight` / `--ledger-row-height` if set, else the size's row height / 8 ([virtualization.md](virtualization.md)) |
| `virtualizedColumns` | `boolean \| { overscan?: number }` | `false` | Center-zone column window; overscan default 4, nothing to estimate ([virtualization.md](virtualization.md#column-virtualization)) |
| `initialScroll` | `DataTableScrollSnapshot \| null` | — | Mount-only scroll snapshot from `handle.getScrollSnapshot()`; applied once to the rows the table mounts with, clamped and best-effort ([virtualization.md](virtualization.md#restoring-scroll-position)) |
| `onEndReached` | `() => void` | — | Deduped per `data` identity — a new array re-arms it ([virtualization.md](virtualization.md)) |
| `endReachedOffset` | `number` | `240` | px before the bottom |
| `loadingMore` | `boolean` | `false` | Trailing loader row |
| `loadMoreError` | `boolean \| ReactNode` | — | Replaces the loader row with a message + retry, the retry held from its press until the page is answered ([rows.md](rows.md#asking-for-the-next-page-again)) |
| `loading` | `boolean` | `false` | Skeletons (no rows) or overlay (rows present) |
| `loadingRowCount` | `number` | — | The rows `loading` awaits, where known: the skeleton draws that many ([rows.md](rows.md#before-the-first-rows)) |
| `emptyState` | `ReactNode` | Mantine `EmptyState`, `labels.empty` / `labels.noResults` | Overlaid and centered; no-results shows while filters are active |
| `error` | `boolean \| ReactNode` | — | Error panel over the body; precedence over empty ([rows.md](rows.md#loading-empty-and-error-states)) |
| `onRetry` | `() => void` | — | Adds the retry button to the error panel |
| `withColumnHeaders` | `boolean` | `true` | Renders the header region ([columns.md](columns.md#hiding-the-header)) |
| `withPaginationBar` | `boolean` | `true` | Renders only while pagination is enabled |
| `pageSizeOptions` | `number[]` | `[10, 20, 50, 100]` | |
| `renderFullWidthRow` | `(row: Row<TData>) => ReactNode \| null \| undefined` | — | Renders a row as a single indented full-width cell (`colSpan` across all columns) when non-nullish (e.g., inline branch loading, retry, or load-more rows) ([rows.md](rows.md#tree-data)) |
| `listView` | `boolean` | `false` | Draws the table as a list: ledger's control cells and one cell per row drawn by `renderListRow`, no head, no column widths ([list-view.md](list-view.md)) |
| `renderListRow` | `(row: Row<TData>) => ReactNode` | — | What a row's one cell draws in list view; its identity kept stable, as `columns` ([list-view.md](list-view.md#what-a-row-draws)) |
| `onRowActivate` | `(row: Row<TData>, event: MouseEvent \| KeyboardEvent) => void` | — | Input-agnostic: click or `Enter` on the current row; never on a row `enableActiveRow`'s predicate rejects ([rows.md](rows.md)) |
| `onRowClick` / `onRowDoubleClick` / `onRowContextMenu` | `(row: Row<TData>, event: MouseEvent) => void` | — | Literal pointer events on the row itself — not on an interactive element inside it, not from a portal opened in it, and (except the double-click) not ending a text selection made in it ([rows.md](rows.md#row-interaction)) |
| `rowProps` | `TableTrProps \| (row) => TableTrProps \| undefined` | — | DOM props per data row ([styling.md](styling.md#dom-props)) |
| `headerRowProps` / `footerRowProps` | `TableTrProps \| (headerGroup) => TableTrProps \| undefined` | — | DOM props per header / footer row |
| `viewportProps` | `ComponentProps<"div">` | — | DOM props for the scroll viewport (`onScroll`, …) |
| `labels` | `Partial<DataTableLabels>` | `defaultLabels` | [i18n.md](i18n.md) |
| `icons` | `Partial<DataTableIcons>` | `defaultIcons` | Per-slot glyph replacement ([Icons](#icons)) |
| `aria-label` / `aria-labelledby` / `aria-describedby` | `string` | — | Routed to the ARIA table (`.ledger-main`), not the root wrapper |

Styles API selector names (`DataTableStylesNames`) and the `vars` surface (`DataTableCssVariables`: root `--ledger-striped-color` / `--ledger-hover-color` / `--ledger-border-color` / `--ledger-radius` / `--ledger-font-size` / `--ledger-row-height`) are catalogued in [styling.md](styling.md).

## Column `meta`

Declaration-merged into TanStack's `ColumnMeta` — see [columns.md](columns.md#the-meta-extension) for semantics:

```ts
interface ColumnMeta<TData, TValue> {
  label?: string;                   // plain-text name for the columns panel, CSV headers, filter/editor
                                    // field names; wins over a string `header`, defaults to it, then the id
  align?: "start" | "center" | "end";
  truncate?: boolean;
  autosize?: boolean;               // the width wanted is the rendered content's, kept so
                                    // (sizing.md#a-width-from-the-content)
  grow?: boolean | number;          // its share of the room to spare; overrides the table's
                                    // columnGrow (sizing.md#room-to-spare)
  shrink?: boolean;                 // gives way, down to its minimum, before the table scrolls
                                    // (sizing.md#too-little-room)
  minSizeFromHeader?: boolean | number;   // never narrower than the header, or that many pixels
                                    // of it; overrides the table's columnMinSizeFromHeader
  minSizeFromContent?: boolean | number;  // never narrower than the widest cell, or that many
                                    // pixels of it (sizing.md#a-minimum-from-what-is-drawn)
  filter?: DataTableFilterVariant | DataTableFilterConfig
         | ((column: Column<TData, TValue>) => ReactNode);
  edit?: DataTableEditRenderer<TData, TValue> | DataTableEditConfig<TData, TValue>
       | DataTableInstantEditConfig<TData, TValue>;
  cellProps?: DataTableElementProps<TableTdProps, Cell<TData, TValue>>;
  headerCellProps?: DataTableElementProps<TableThProps, Header<TData, TValue>>;
  footerCellProps?: DataTableElementProps<TableTdProps, Header<TData, TValue>>;
  export?: false | { header?: string; value?: (row: Row<TData>) => unknown };
  columnsPanel?: boolean;           // false omits the column from DataTable.ColumnsPanel
  hiddenFrom?: MantineBreakpoint;   // removed at and above the breakpoint (Box vocabulary)
  visibleFrom?: MantineBreakpoint;  // present only at and above the breakpoint
}
```

## Editing types

```ts
type DataTableEditTrigger = "double-click" | "click";
type DataTableEditMode = "cell" | "row";

type DataTableEditRenderer<TData, TValue> = (ctx: DataTableEditContext<TData, TValue>) => ReactNode;
type DataTableInstantEditRenderer<TData, TValue> = (ctx: DataTableInstantEditContext<TData, TValue>) => ReactNode;

// Both configs also carry the shared gate and validation — the session's, not the control's:
//   enabled?: (row: Row<TData>) => boolean;                        // per-row gate
//   validate?: (value: TValue, row: Row<TData>) => string | null;  // non-null blocks the commit
interface DataTableEditConfig<TData, TValue>        { render: DataTableEditRenderer<TData, TValue> }
interface DataTableInstantEditConfig<TData, TValue> { instant: DataTableInstantEditRenderer<TData, TValue> }

interface DataTableEditContext<TData, TValue> {
  row: Row<TData>;
  column: Column<TData, TValue>;
  value: TValue;
  setValue: (value: TValue) => void;
  commit: () => boolean | Promise<boolean>;  // false = validation/application commit failed; editor stays active
  cancel: () => void;
  error: string | null;
  pending: boolean;                          // a write is still out (the cell's; in row mode the row's)
  mode: DataTableEditMode;                   // which session hosts the editor — a renderer may adapt
  autoFocus: boolean;                        // take focus on mount: always in cell mode, entry column in row mode
  label: string;                             // localized accessible name (labels.editColumn over the column title)
  size: MantineSize;                         // the cell's control size — the table's size a step down (styling.md#size)
}

interface DataTableInstantEditContext<TData, TValue> {
  row: Row<TData>;
  column: Column<TData, TValue>;
  value: TValue;                             // what the cell holds as far as the application knows
  commit: (value: TValue) => boolean | Promise<boolean>;  // one change, one commit; stages the row draft in row mode
  pending: boolean;
  error: string | null;
  label: string;
  size: MantineSize;                         // the cell's control size (styling.md#size)
}

interface DataTableRowEditCommit<TData> {
  row: Row<TData>;
  values: Record<string, unknown>;           // every editable column, drafts merged in
  previousValues: Record<string, unknown>;
}

interface DataTableEditCommit<TData> {
  row: Row<TData>;
  column: Column<TData, unknown>;
  value: unknown;
  previousValue: unknown;
}

interface DataTableEditingCell { rowId: string; columnId: string }

// Row ordering (rows.md#row-ordering): indexes address the data array, arrayMove semantics.
interface DataTableRowReorder<TData> {
  row: Row<TData>;
  fromIndex: number;
  toIndex: number;
}

// Tree data & tree row ordering (rows.md#tree-data).
type DataTableExpanderPlacement = "column" | "inline";
type DataTableTreeDropPosition = "before" | "inside" | "after";

interface DataTableTreeRowDrop<TData> {
  row: Row<TData>;
  targetRow: Row<TData> | null;
  position: DataTableTreeDropPosition;
}

interface DataTableTreeRowMeta {
  posInSet?: number;
  setSize?: number;
}
```

The shipped editors — `textEditor()`, `numberEditor()`, `selectEditor(options)`, and the instant `checkboxEditor()` — are exported renderer factories implemented on these public contexts ([editing.md](editing.md#the-shipped-editors)).

## Filter types

```ts
type DataTableFilterVariant = "text" | "select" | "multi-select" | "range" | "date-range";

type DataTableFilterConfig =
  | { variant: "text"; placeholder?: string }
  | { variant: "select" | "multi-select";
      options?: ComboboxData;   // client mode derives from faceted values; server mode requires it
      placeholder?: string }
  | { variant: "range" | "date-range" };
```

Discriminated by `variant`, so each member carries exactly the keys its control reads: `options` belongs to the select family, and the bound inputs label themselves `filterRangeMin` / `filterRangeMax` rather than taking a `placeholder`. A configuration the renderer would ignore does not typecheck.

Registered filter functions (usable as `filterFn` ids anywhere): every TanStack built-in under its conventional name, plus `ledger-one-of` (strict scalar/array set membership) and `ledger-date-range` (inclusive local calendar-date range) — see [filtering.md](filtering.md#variants). The first-class `filterFns` option merges custom ids beneath the two reserved implementations. Raw `ColumnDef.filterFn` retains TanStack's strict id typing (registered ids and functions typecheck; v9 replaced `FilterFns` declaration merging with registry slots).

## Persistence types

```ts
type DataTablePersistableSlice
  = "sorting" | "columnFilters" | "globalFilter" | "pagination"
  | "columnVisibility" | "columnPinning" | "columnOrder" | "columnSizing" | "grouping";

interface DataTablePersistState {
  key: string;                                                   // one table per key ("ledger:<key>")
  slices?: DataTablePersistableSlice[];                          // default: sizing, visibility, order, pinning
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">; // default: localStorage (guarded)
}
```

## Imperative handle

Received through `handleRef` (`ref` stays the root element — the Mantine factory contract owns it):

```ts
interface DataTableHandle<TData> {
  table: TableInstance<TData>;
  viewport: HTMLDivElement | null;   // the ScrollArea viewport
  scrollToRow: (rowId: string, options?: DataTableScrollOptions) => void;
  scrollToIndex: (index: number, options?: DataTableScrollOptions) => void;  // the page's row model
  scrollToColumn: (columnId: string, options?: DataTableScrollOptions) => void;  // width-engine math; a column held at an edge is in view, and scrolls nothing
  getScrollSnapshot: () => DataTableScrollSnapshot | null;  // opaque plain-data snapshot; call while mounted (e.g. parent useLayoutEffect cleanup)
  startEditing: (rowId: string, columnId?: string) => void;   // cell mode requires columnId; row mode focuses it
  stopEditing: (options?: { commit?: boolean }) => void;   // default commit: true
}

interface DataTableScrollOptions {
  align?: "start" | "center" | "end" | "auto";   // default "auto"
  behavior?: "auto" | "smooth";
}

// Opaque, JSON-serializable scroll snapshot (brand prevents hand-construction).
// Validate external payloads read from sessionStorage or history state before passing to `initialScroll`:
function isDataTableScrollSnapshot(value: unknown): value is DataTableScrollSnapshot;
```

Scrolling by id and scrolling by position are two methods rather than one parameter accepting both: `getRowId` may well return digits, and a table whose ids read `"5"` could not say which of the two a `string | number` meant.

## Compound components

All take the `table` instance, compose anywhere, and are individually themeable (`DataTableSearch`, `DataTableColumnsPanel`, `DataTablePagination`, `DataTableSelectionBar` theme keys):

| Component | Props | Notes |
| --- | --- | --- |
| `DataTable.Search` | `{ table, debounce?: number /* 200 */, labels?, icons? }` + every `TextInputProps` except the value trio | Global filter input; clear/external reset cancels pending input ([filtering.md](filtering.md#global-filter)) |
| `DataTable.ColumnsPanel` | `{ table, children?, popoverProps?, listFooter?, labels?, icons?, className?, style? }` | Order / visibility / pinning / width / grouping. `children` is the trigger and the panel opens from it in a Popover; without one it renders bare. `listFooter` ends the list and scrolls with it ([columns.md](columns.md#the-columns-panel)) |
| `DataTable.Pagination` | `{ table, pageSizeOptions?, labels?, size?, className?, style? }` | Standalone bar ([pagination.md](pagination.md)); `size` the table's, `sm` unless said |
| `DataTable.SelectionBar` | `{ table, labels?, icons?, clearPlacement?: "before-actions" \| "after-actions" /* "before-actions" */, withClearIcon?: boolean /* true */, clearButtonProps?, gap?: MantineSpacing /* "sm" */, children?, className?, style? }` | Renders only while rows are selected; `children` = bulk actions ([selection.md](selection.md)) |

Each is also exported standalone (`DataTableSearch`, …) for tree-shaken imports.

## Columns outside their cells

```ts
function isInjectedColumn(columnId: string): boolean;
function columnVariables(columnId: string): DataTableColumnVariables;

interface DataTableColumnVariables {
  width: string;  // the column's width
  start: string;  // where it is held at the start: its offset from the start edge
  after: string;  // where it is held at the end: its offset from the end edge
}
```

`isInjectedColumn` tells ledger's own control columns — the drag handle, the selection box, the expander — from yours, among the cells of a row ([columns.md](columns.md#injected-columns)); a host that reads `row.getVisibleCells()` leaves them out. `columnVariables` names the CSS custom properties column geometry writes on the root for one column ([styling.md](styling.md#css-custom-properties)); its suffix encodes the id, so take the names from here rather than writing them.

## `toCsv`

```ts
function toCsv<TData>(table: TableInstance<TData>, options?: ToCsvOptions): string;

interface ToCsvOptions {
  scope?: "filtered" | "all" | "page" | "selected";   // default "filtered" (after filters/sorting, before pagination)
  delimiter?: string;                                 // default ","
  withHeaders?: boolean;                              // default true
  escapeFormulas?: boolean;                           // default false — OWASP formula defusal for spreadsheet-bound exports
}
```

RFC 4180 quoting, CRLF line ends. Exports accessor columns only, in their current visible order (injected columns excluded); header text comes from `meta.label`, then string `header`s, falling back to column ids. Values serialize as: `Date` → ISO string, objects → JSON, `null`/`undefined` → empty. Scopes read the live row models — a server-paginated table can only export the rows it has, and `"page"` is identical to `"filtered"` when pagination is off.

Per-column control rides `meta.export`: `false` excludes the column entirely; `{ header, value }` overrides the exported title or derives the exported value from the row (the result flows through the same serialization).

`escapeFormulas` prefixes text a spreadsheet would evaluate as a formula (leading `=`, `+`, `-`, `@`, tab or CR — the OWASP CSV-injection set) with a `'`; it applies to header text and string-valued cells, while numeric cells keep their sign. Off by default because the quote is data to every non-spreadsheet consumer — turn it on for exports of untrusted data that feed Excel or LibreOffice.

## Labels

`DataTableLabels` (all keys and defaults in [i18n.md](i18n.md); the six drag keys are optional, so a set written before them still holds); `defaultLabels` is the English set; `zhCN` ships from `@coldsmirk/ledger-mantine/locales`; `labels` props take partials.

## Icons

```ts
interface DataTableIconProps {
  size?: number;         // 12–16 in the controls, 40 in the empty/error indicators
  strokeWidth?: number;
}
type DataTableIconComponent = ComponentType<DataTableIconProps>;

interface DataTableIcons {
  /* Header */
  sortAsc: DataTableIconComponent;
  sortDesc: DataTableIconComponent;
  sortable: DataTableIconComponent;        // neutral affordance while unsorted
  filterColumn: DataTableIconComponent;
  /* Rows — one chevron, rotated open by the stylesheet (groups and expand-all included) */
  expandRow: DataTableIconComponent;
  reorderRow: DataTableIconComponent;      // the row-ordering drag handle (the pointer ghost clones it with the row)
  /* States */
  empty: DataTableIconComponent;
  noResults: DataTableIconComponent;
  error: DataTableIconComponent;
  retry: DataTableIconComponent;
  /* Global search */
  search: DataTableIconComponent;
  /* Selection */
  clearSelection: DataTableIconComponent;
  /* Columns panel */
  resetColumns: DataTableIconComponent;
  reorderColumn: DataTableIconComponent;
  groupByColumn: DataTableIconComponent;   // toggle and grouped rest-state mark
  pinStart: DataTableIconComponent;
  unpin: DataTableIconComponent;
  pinEnd: DataTableIconComponent;
}
```

`defaultIcons` is the built-in set — Lucide glyphs with their path data vendored into the package (no icon-library dependency). Slots are named for the `DataTableLabels` key of the same affordance where one exists; `icons` props take partials, merged per slot. `lucide-react` components satisfy `DataTableIconComponent` as-is — see [styling.md](styling.md#icons).

## `meta.ledger`

`table.options.meta.ledger` (typed `LedgerMeta<TData>`) carries ledger-private plumbing on TanStack's sanctioned extension point: the stable processed `columns` (the render layer's memo token — v9 re-resolves `table.options` per state tick), the `editing` controller (below), filter-set subscriptions (`filtering.subscribeColumnFilters` / `.subscribeGlobalFilter`) used to cancel debounced controls even on no-op resets, `editTrigger`, `enableEditing`, `onEditCommit`, `onRowEditCommit`, `renderDetailPanel`, `expansionConfig` (`placement` / `enableExpandAll` / `getRowLoading` / `getRowTreeMeta`), `selectAllScope` (`"page" | "all"`), `getRowLabel`, `activeRow` (`enabled` / `id` / `set` / `canActivate`), `rowOrdering` (`enabled` / `mode` / `orderable` / `canDragRow` / `onRowReorder` / `onTreeRowDrop` / `canDropTreeRow` / `enableTreeSiblingOrdering` / `enableTreeRootDrop` — [rows.md](rows.md#row-ordering)), `enableColumnOrdering`, `enableColumnResizing`, and `enablePagination`. Compound components read it; applications normally shouldn't write it. `tableOptions.meta` is merged beneath it — only the `ledger` key is reserved.

`meta.ledger.editing` carries both modes at once; `mode` says which one is live. Both sessions live in the controller and the editors are views of them — an editor is unmounted by a hidden column or a virtual scroll at any moment, while the session is not ([architecture.md](architecture.md#load-bearing-internals)).

```ts
interface LedgerEditingController {
  mode: DataTableEditMode;                                 // "cell" | "row"
  cell: DataTableEditingCell | null;                       // cell mode: the cell being edited
  active: (rowId: string, columnId: string) => boolean;    // …and its session is still live
  start: (cell: DataTableEditingCell) => void;
  stop: (options?: { commit?: boolean }) => void;
  clear: () => void;
  commit: () => boolean | Promise<boolean>;                // the session's, not an editor's
  cancel: () => void;
  drafts: {
    pending: (rowId: string, columnId: string) => boolean;
    error: (rowId: string, columnId: string) => string | null;
    read: (rowId: string, columnId: string, source: unknown) => unknown;
    write: (rowId: string, columnId: string, value: unknown) => void;
  };
  moveTo: (backwards: boolean) => void;                    // Tab / Shift+Tab: commit, then move
  firstEditable: (rowId: string, skipInstant: boolean) => string | null;  // where F2 enters
  register: (rowId: string, columnId: string, editor: LedgerCellEditor) => () => void;
  instant: LedgerInstantEditingController;                 // the instant-apply controls' transient edits
  row: LedgerRowEditingController;                         // inert while mode is "cell"
}

interface LedgerInstantEditingController {
  value: (rowId: string, columnId: string, source: unknown) => unknown;    // written (until the data moves past it), else source
  pending: (rowId: string, columnId: string) => boolean;                   // this cell's write is out
  error: (rowId: string, columnId: string) => string | null;
  commit: (rowId: string, columnId: string, value: unknown) => boolean | Promise<boolean>;  // one change, one commit
  register: (rowId: string, columnId: string, editor: LedgerCellEditor) => () => void;
}

interface LedgerCellEditor {
  redraw: () => void;                                      // something the editor shows changed
}

interface LedgerRowEditingController {
  id: string | null;                                       // the row being edited
  active: (rowId: string) => boolean;                      // and its session is still live
  start: (rowId: string, options?: { focusColumnId?: string }) => void;
  stop: (options?: { commit?: boolean }) => void;           // commits or cancels the row atomically
  commit: () => boolean | Promise<boolean>;                 // the same, with the real result
  shouldFocus: (columnId: string) => boolean;
  drafts: {
    pending: (rowId: string) => boolean;                                   // a write for the row is still out
    error: (rowId: string, columnId: string) => string | null;
    read: (rowId: string, columnId: string, source: unknown) => unknown;   // pending, else written, else source
    write: (rowId: string, columnId: string, value: unknown) => void;
  };
  register: (columnId: string, editor: LedgerRowEditor) => () => void;
}

interface LedgerRowEditor {
  focus: () => void;
  redraw: () => void;                                      // something the editor shows changed in the session
}
```

`editing.instant` is not a session — an instant column commits on change, so there is nothing to open or close. What it holds is per *target* and any number can be live at once: the write still out, the failure it came back with, and the value the application now holds. It is addressed by row and column for the same reason the stores above are, and for one more: hiding the column, a breakpoint removing it, or a virtual scroll takes the control off the screen, and none of those are the write landing ([editing.md](editing.md#instant-editing)).

`moveTo` and `firstEditable` answer for the render that reached the screen rather than for the shared TanStack core, which v9 rewrites on every render pass — a discarded one included ([architecture.md](architecture.md#load-bearing-internals)). The keyboard entry points go through them, so a transition React threw away cannot decide where the caret goes, that a cell is read-only, or that the row is not there. Both read the display order (`start + center + end`), and `moveTo` picks its destination after its commit succeeds rather than when the key was pressed.

The row-mode store is addressed by row and not by column alone: two rows' editors can be mounted at once while React reconciles a switch, and each must read its own pending values or none. `read`, `pending` and `error` are what an editor renders — it holds no copy of any of them, because an editor is unmounted by a hidden column or a virtual scroll at any moment while the session is not (see [architecture.md](architecture.md#load-bearing-internals)). `id` is the row that actually rendered — `start` and `stop` request a change of the controlled `editingRowId` slice, and an application may answer with a different row or with none ([editing.md](editing.md#row-mode)).
