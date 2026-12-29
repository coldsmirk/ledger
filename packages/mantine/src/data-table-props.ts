/**
 * The DataTable's public contract (docs/api.md): the props it takes, the selectors and variables
 * of its Styles API, and the factory type that binds them.
 */
import type {
  BoxProps,
  ElementProps,
  Factory,
  MantineColor,
  MantineRadius,
  MantineSize,
  MantineSpacing,
  StylesApiProps,
  TableTrProps
} from "@mantine/core";
import type { RowData } from "@tanstack/react-table";
import type { ComponentProps, JSX, MouseEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode, Ref } from "react";

import type { DataTableColumnsPanel } from "./columns-panel";
import type { DataAttributes, DataTableElementProps } from "./element-props";
import type { DataTableIcons } from "./icons";
import type { DataTableLabels } from "./labels";
import type { DataTablePagination } from "./pagination-bar";
import type { DataTableScrollSnapshot } from "./scroll-snapshot";
import type { DataTableSearch } from "./search";
import type { DataTableSelectionBar } from "./selection-bar";
import type {
  DataTableHandle,
  DataTableScrollbars,
  HeaderGroup,
  Row,
  TableInstance,
  UseDataTableOptions
} from "./types";

export type DataTableStylesNames
  = | "root"
    | "main"
    | "header"
    | "scroller"
    | "footer"
    | "table"
    | "thead"
    | "tbody"
    | "tfoot"
    | "headerRow"
    | "headerCell"
    | "headerLabel"
    | "headerActions"
    | "sortIndicator"
    | "resizer"
    | "resizeGuide"
    | "filterPopover"
    | "row"
    | "cell"
    | "listCell"
    | "selectionCell"
    | "expanderCell"
    | "detailPanel"
    | "cellEditor"
    | "instantCell"
    | "instantSpinner"
    | "rowDragCell"
    | "rowDragOverlay"
    | "footerRow"
    | "footerCell"
    | "empty"
    | "loaderRow"
    | "loaderRowContent"
    | "loaderRowRetry"
    | "paginationBar";

export interface DataTableCssVariables {
  root:
    | "--ledger-striped-color"
    | "--ledger-hover-color"
    | "--ledger-border-color"
    | "--ledger-radius"
    | "--ledger-font-size"
    | "--ledger-row-height";
}

export interface DataTableBaseProps<TData extends RowData>
  extends BoxProps,
  StylesApiProps<DataTableFactory>,
  ElementProps<"div"> {
  /**
   * Root element ref (React 19 ref-as-prop; genericFactory components receive it here).
   */
  ref?: Ref<HTMLDivElement>;

  // Mantine Table appearance (forwarded names; striped/hover are rendered by ledger itself
  // through the --ledger-row-bg pipeline so pinned cells always cover them)
  striped?: boolean | "odd" | "even";
  stripedColor?: MantineColor;
  highlightOnHover?: boolean;
  highlightOnHoverColor?: MantineColor;
  withTableBorder?: boolean;
  withColumnBorders?: boolean;
  withRowBorders?: boolean;
  /**
   * The closing line on the body's bottom edge — and under a footer — for a table that stands
   * alone without a frame. Mantine's `Table` leaves a last row on that edge open, so this is off
   * by default; the `withTableBorder` frame closes the table itself and ignores it
   * (docs/styling.md#borders).
   */
  withBottomBorder?: boolean;
  borderColor?: MantineColor;
  /**
   * Corner radius of the table box — header, body, and footer as one rounded, clipping box;
   * the `withTableBorder` frame follows it, so a framed table can be its own card (host
   * vocabulary: `Paper.radius`).
   */
  radius?: MantineRadius;
  /**
   * The table's size (docs/styling.md#size): the type, the cell padding, a row's height and
   * the size of every control drawn in a cell, as one Mantine size — `sm` by default, which is
   * Mantine's own `Table`. The two spacing props override the size's padding when set.
   */
  size?: MantineSize;
  /**
   * Minimum height of body rows — a pixel number (`40`) or any CSS length / variable
   * (`"2.5rem"`, `"var(--row-height)"`), written to `--ledger-row-height` on the root and read
   * by both body cells and the row virtualizer's initial estimate (docs/styling.md#row-height).
   * While set (by prop, `vars`, or an ancestor CSS rule), body cells drop `size`'s default
   * vertical padding unless `verticalSpacing` is set explicitly; headers and footers keep their
   * spacing. Precedent: MUI X DataGrid and AG Grid `rowHeight` / `--ag-row-height`.
   */
  rowHeight?: number | string;
  verticalSpacing?: MantineSpacing;
  horizontalSpacing?: MantineSpacing;
  tabularNums?: boolean;

  /* Layout */
  tableMinWidth?: number | string;
  /**
   * The least width, in pixels, that what scrolls keeps beside the pinned columns
   * (docs/pinning.md#room-for-what-scrolls), `120` by default: enough for the widest of the scrolling
   * columns, or for this much of one wider. The pinned columns that would leave less are released, and
   * scroll with the rest until the table is wide enough. `0` holds as many as fit.
   */
  scrollingMinWidth?: number;
  /**
   * The axes the body scrolls on, by its one `ScrollArea`
   * ([sizing.md](../docs/sizing.md#horizontal-only-scrolling)): `"xy"` (default) fills the container, under
   * a fixed header; `"x"` grows the table to its rows' full height and scrolls sideways alone,
   * letting an enclosing page scroll vertically with no vertical scroller within it. With `"x"`,
   * features that require an internal vertical viewport (`virtualizedRows`, `onEndReached`,
   * `enableRowPinning`, vertical `initialScroll`) do not apply.
   */
  scrollbars?: DataTableScrollbars;
  /**
   * Holds every column at least as wide as its header — or, given a number, as that many pixels of
   * it — unless its own `meta.minSizeFromHeader` says otherwise
   * (docs/sizing.md#a-minimum-from-what-is-drawn).
   */
  columnMinSizeFromHeader?: boolean | number;
  /**
   * What a column that does not say for itself (`meta.grow`) does with the room the table has to
   * spare: `true` takes an equal part of it, `false` none, so that the columns stand at their widths
   * and the table ends in an empty strip. Unsaid, the columns with no width of their own take it, or
   * every column where all have one (docs/sizing.md#room-to-spare).
   */
  columnGrow?: boolean;

  /* Scale */
  /**
   * Row virtualization ([virtualization.md](../docs/virtualization.md)): the body renders a
   * measured window of rows between two spacer rows.
   */
  virtualizedRows?: boolean | { estimateHeight?: number; overscan?: number };
  /**
   * Column virtualization ([virtualization.md](../docs/virtualization.md#column-virtualization)):
   * the center zone renders a windowed slice of columns between two spacer cols; pinned columns
   * stay mounted. Widths are the width engine's exact pixels, so there is nothing to estimate.
   */
  virtualizedColumns?: boolean | { overscan?: number };
  /**
   * Mount-only scroll snapshot from an earlier table's `handle.getScrollSnapshot()`
   * ([virtualization.md](../docs/virtualization.md#restoring-scroll-position)).
   *
   * Applied once to the rows the table mounts with (rows arriving later are not scrolled to),
   * best-effort and clamped when the dataset is shorter or the shape version does not match.
   */
  initialScroll?: DataTableScrollSnapshot | null;
  onEndReached?: () => void;
  endReachedOffset?: number;
  loadingMore?: boolean;
  /**
   * The last `onEndReached` load failed — replaces the trailing loader row with the message
   * (`true` uses `labels.loadMoreError`) and a retry button that fires `onEndReached` again. The
   * retry is held from its press until the page is answered, keeping the focus, whether this stays
   * set or is cleared while `loadingMore` ([rows.md](../docs/rows.md#asking-for-the-next-page-again)).
   */
  loadMoreError?: boolean | ReactNode;

  /* State presentation */
  loading?: boolean;
  /**
   * How many rows `loading` awaits, where that is known before they come — counted apart, or kept
   * from an earlier read: the skeleton draws that many, and never more than fill the body
   * ([rows.md](../docs/rows.md#before-the-first-rows)).
   */
  loadingRowCount?: number;
  emptyState?: ReactNode;
  /**
   * Loading the data failed — shows an error panel over the body (`true` uses `labels.error`;
   * a node replaces the message). Takes precedence over the empty state.
   */
  error?: boolean | ReactNode;
  /**
   * Renders a retry button in the error panel.
   */
  onRetry?: () => void;

  /* Chrome */
  /**
   * Renders the column header region. Turning it off takes the header's own affordances with
   * it — sort controls, filter popovers, resize handles, drag reordering — so name the table
   * some other way ([accessibility.md](../docs/accessibility.md)).
   */
  withColumnHeaders?: boolean;
  withPaginationBar?: boolean;
  pageSizeOptions?: number[];

  /* List view */
  /**
   * Draws the table as a list ([list-view.md](../docs/list-view.md)): each row is ledger's own control
   * cells — drag handle, selection box, expander — and one cell `renderListRow` draws; there is no
   * head, no column widths and nothing to scroll sideways. The host decides when, by the room the
   * table stands in or by a person's choice. State is untouched: sorting, filters, column order,
   * visibility, widths and pinning are as they were, and the last two wait for the table.
   */
  listView?: boolean;
  /**
   * What a data row's one cell draws in list view; a group's row draws the group's head, as its column
   * does, and is never given here. `row.getVisibleCells()` holds the columns in the order and visibility
   * a person arranged, among them ledger's own (`isInjectedColumn`). Keep its identity stable, as
   * `columns`: a new function redraws every row.
   */
  renderListRow?: (row: Row<TData>) => ReactNode;

  /* Column interaction */
  /**
   * The pinned columns the table has no room to hold are others: `columnIds` names them, in display
   * order, none once all are held again or the table leaves the page
   * ([pinning.md](../docs/pinning.md#room-for-what-scrolls)).
   * `columnPinning` is as it was, so `onColumnPinningChange` says nothing of it.
   */
  onReleasedColumnsChange?: (columnIds: string[]) => void;

  /* Row interaction */
  /**
   * Optional renderer for rows that span the full table width (for example, inline status,
   * retry, or load-more placeholder rows inside an expanded tree branch). Returning `null` or
   * `undefined` falls back to normal column cells.
   */
  renderFullWidthRow?: (row: Row<TData>) => ReactNode | null | undefined;
  /**
   * A literal primary click on the row. Pointer-only by definition — reach for `onRowActivate`
   * when the intent is "the user chose this row", so the keyboard reaches it too.
   */
  onRowClick?: (row: Row<TData>, event: MouseEvent) => void;
  /**
   * The row was activated, whatever the input device: a primary click, or `Enter` on the
   * current row while `enableActiveRow` is on ([rows.md](../docs/rows.md#active-row)).
   */
  onRowActivate?: (row: Row<TData>, event: MouseEvent | ReactKeyboardEvent) => void;
  onRowDoubleClick?: (row: Row<TData>, event: MouseEvent) => void;
  onRowContextMenu?: (row: Row<TData>, event: MouseEvent) => void;

  /* DOM escape hatches (docs/styling.md#dom-props) */
  /**
   * DOM props for every data row — static, or per row. Synthetic rows (detail panels, loader
   * and skeleton rows) have no `Row` subject and never receive them.
   */
  rowProps?: DataTableElementProps<Omit<TableTrProps, "ref">, Row<TData>>;
  /**
   * DOM props for every header row — static, or per header group (grouped columns render one
   * row per level).
   */
  headerRowProps?: DataTableElementProps<Omit<TableTrProps, "ref">, HeaderGroup<TData>>;
  /**
   * DOM props for every footer row — static, or per footer group.
   */
  footerRowProps?: DataTableElementProps<Omit<TableTrProps, "ref">, HeaderGroup<TData>>;
  /**
   * DOM props for the internal scroll viewport — `onScroll`, `data-*`, extra styles. Host
   * vocabulary: `ScrollArea.viewportProps`. ledger owns its scroll listener, its overscroll
   * behavior and (with `enableActiveRow`) its keyboard handling; those compose rather than
   * being replaced.
   */
  viewportProps?: Omit<ComponentProps<"div">, "ref"> & DataAttributes;

  labels?: Partial<DataTableLabels>;

  /**
   * Replacements for the chrome's glyphs, merged over the defaults per slot — `lucide-react`
   * components slot in as-is (docs/styling.md#icons).
   */
  icons?: Partial<DataTableIcons>;

  /**
   * Imperative handle: `{ table, viewport, scrollToRow, scrollToIndex, scrollToColumn, getScrollSnapshot, startEditing, stopEditing }`.
   */
  handleRef?: Ref<DataTableHandle<TData>>;
}

/**
 * None of `useDataTable`'s options: what stands beside an instance, which holds its own already and
 * would read nothing of another.
 */
export type WithoutTableOptions<TData extends RowData = RowData> = {
  readonly [Option in keyof UseDataTableOptions<TData>]?: never;
};

/**
 * Data source — a discriminated pair: a hook-mode instance XOR the options it would be made of.
 */
export type DataTableProps<TData extends RowData = RowData> = DataTableBaseProps<TData>
  & (
    | ({ table: TableInstance<TData> } & WithoutTableOptions<TData>)
    | ({ table?: never } & UseDataTableOptions<TData>)
  );

export type DataTableFactory = Factory<{
  props: DataTableProps;
  ref: HTMLDivElement;
  stylesNames: DataTableStylesNames;
  vars: DataTableCssVariables;
  signature: <TData extends RowData>(props: DataTableProps<TData>) => JSX.Element;
  staticComponents: {
    Search: typeof DataTableSearch;
    ColumnsPanel: typeof DataTableColumnsPanel;
    Pagination: typeof DataTablePagination;
    SelectionBar: typeof DataTableSelectionBar;
  };
}>;
