import type { RowData } from "@tanstack/react-table";

import type { HeaderCellPlace } from "./header-cells";
import type { Header, TableInstance } from "./types";
import type { ColumnWindowView } from "./use-column-window";

/**
 * Column footers (totals row). Rendered only when at least one column — leaf or group —
 * declares a `footer`; pinned columns keep their sticky offsets so the totals track their
 * columns.
 */
import { Table as MantineTable } from "@mantine/core";
import { flexRender } from "@tanstack/react-table";

import { useDataTableContext } from "./context";
import { mergeElementProps, resolveElementProps } from "./element-props";
import { headerRowCells } from "./header-cells";

/**
 * The footer rows that actually render. `getFooterGroups()` mirrors *every* header level, so a
 * grouped header whose totals live on the leaves yields a trailing group row holding nothing —
 * dead space that still draws row and column borders. A level earns its row by carrying a
 * `footer` of its own, which also lets a group column declare one (previously the leaf-only
 * test dropped the whole region in that case).
 */
export function visibleFooterGroups<TData extends RowData>(table: TableInstance<TData>) {
  return table.getFooterGroups().filter(footerGroup => footerGroup.headers.some(
    footer => !footer.isPlaceholder && footer.column.columnDef.footer !== undefined
  ));
}

export function tableHasFooter<TData extends RowData>(table: TableInstance<TData>): boolean {
  return visibleFooterGroups(table).length > 0;
}

export function TableFooter<TData extends RowData>({
  table,
  ariaRowIndexStart,
  columnWindow,
  filler
}: {
  table: TableInstance<TData>;
  ariaRowIndexStart?: number;
  columnWindow: ColumnWindowView | null;
  /**
   * The columns stop short of the viewport, and each row carries the filler's cell
   * (docs/sizing.md#the-filler).
   */
  filler: boolean;
}) {
  const {
    getStyles,
    footerRowProps,
    cellRole,
    held
  } = useDataTableContext();

  // A cell, not a header cell, in the DOM as in the ARIA table: totals are data, and Mantine's
  // header cell carries an unlayered `text-align: start` that would override the column's
  // alignment (docs/styling.md).
  const renderCell = (footer: Header<TData, unknown>, {
    key,
    colSpan,
    ariaColIndex,
    heldAt
  }: HeaderCellPlace) => (
    <MantineTable.Td
      key={key}
      {...mergeElementProps(resolveElementProps(footer.column.columnDef.meta?.footerCellProps, footer), {
        "aria-colindex": ariaColIndex,
        colSpan,
        "data-align": footer.column.columnDef.meta?.align,
        // Autosize measures the footer like every other rendered cell, and finds it the
        // same way (docs/sizing.md).
        "data-ledger-column-id": footer.column.id,
        ...heldAt?.attributes,
        role: cellRole,
        ...getStyles("footerCell", { style: heldAt?.style })
      })}
    >
      {footer.isPlaceholder
        ? null
        : flexRender(footer.column.columnDef.footer, footer.getContext())}
    </MantineTable.Td>
  );

  return (
    <MantineTable.Tfoot {...getStyles("tfoot")}>
      {visibleFooterGroups(table).map((footerGroup, groupIndex) => (
        <MantineTable.Tr
          key={footerGroup.id}
          {...mergeElementProps(resolveElementProps(footerRowProps, footerGroup), {
            "aria-rowindex": ariaRowIndexStart === undefined ? undefined : ariaRowIndexStart + groupIndex,
            role: "row",
            ...getStyles("footerRow")
          })}
        >
          {headerRowCells("td", footerGroup.headers, {
            columnWindow,
            filler,
            held
          }, renderCell)}
        </MantineTable.Tr>
      ))}
    </MantineTable.Tfoot>
  );
}
