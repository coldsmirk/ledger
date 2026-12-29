import type { DataTableFactory, DataTableStylesNames } from "./data-table-props";

/**
 * The Styles API's runtime half (docs/styling.md): the static class every selector carries, and
 * the root's variables resolved from the props.
 */
import { createVarsResolver, getFontSize, getRadius, getThemeColor } from "@mantine/core";

import { toPx } from "./utils";

/**
 * Static kebab-case classes — the styling contract's public selector map (docs/styling.md).
 */
export const classes: Record<DataTableStylesNames, string> = {
  root: "ledger-root",
  main: "ledger-main",
  header: "ledger-header",
  scroller: "ledger-scroller",
  footer: "ledger-footer",
  table: "ledger-table",
  thead: "ledger-thead",
  tbody: "ledger-tbody",
  tfoot: "ledger-tfoot",
  headerRow: "ledger-header-row",
  headerCell: "ledger-header-cell",
  headerLabel: "ledger-header-label",
  headerActions: "ledger-header-actions",
  sortIndicator: "ledger-sort-indicator",
  resizer: "ledger-resizer",
  resizeGuide: "ledger-resize-guide",
  filterPopover: "ledger-filter-popover",
  row: "ledger-row",
  cell: "ledger-cell",
  listCell: "ledger-list-cell",
  selectionCell: "ledger-selection-cell",
  expanderCell: "ledger-expander-cell",
  detailPanel: "ledger-detail-panel",
  cellEditor: "ledger-cell-editor",
  instantCell: "ledger-instant-cell",
  instantSpinner: "ledger-instant-spinner",
  rowDragCell: "ledger-row-drag-cell",
  rowDragOverlay: "ledger-row-drag-overlay",
  footerRow: "ledger-footer-row",
  footerCell: "ledger-footer-cell",
  empty: "ledger-empty",
  loaderRow: "ledger-loader-row",
  loaderRowContent: "ledger-loader-row-content",
  loaderRowRetry: "ledger-loader-row-retry",
  paginationBar: "ledger-pagination-bar"
};

/**
 * Every selector the Styles API answers for — the comparison set behind the style revision
 * (`use-styles-revision.ts`). Constant, so the cost is per render and never per row.
 */
export const STYLE_SELECTORS = Object.keys(classes) as DataTableStylesNames[];

export const varsResolver = createVarsResolver<DataTableFactory>(
  (theme, {
    stripedColor,
    highlightOnHoverColor,
    borderColor,
    radius,
    size,
    rowHeight
  }) => {
    return {
      root: {
        "--ledger-striped-color": stripedColor ? getThemeColor(stripedColor, theme) : undefined,
        "--ledger-hover-color": highlightOnHoverColor
          ? getThemeColor(highlightOnHoverColor, theme)
          : undefined,
        // The frame border around header + body lives outside both tables (docs/styling.md).
        "--ledger-border-color": borderColor ? getThemeColor(borderColor, theme) : undefined,
        // Rounds root and frame alike (docs/styling.md); absent, the stylesheet's `0` stands.
        "--ledger-radius": radius === undefined ? undefined : getRadius(radius),
        // The size's type, on the root so every table under it inherits it (docs/styling.md#size).
        "--ledger-font-size": getFontSize(size),
        // Explicit row height, read by body cells and the virtualizer's estimate alike (docs/styling.md#row-height).
        "--ledger-row-height": toPx(rowHeight)
      }
    };
  }
);
