import type { ReactNode } from "react";

import type { TreePlace } from "./tree-place";
import type { Row } from "./types";

/**
 * The one cell a row draws in list view beside ledger's control cells (docs/list-view.md): what the
 * host's `renderListRow` draws, set in the row's tree.
 */
import { Table as MantineTable } from "@mantine/core";

import { useDataTableContext } from "./context";
import { inTree } from "./tree-place";

export function ListCell({
  row,
  render,
  leading,
  last,
  ...place
}: TreePlace & {
  row: Row<any>;
  render: (row: Row<any>) => ReactNode;
  /**
   * No control cell stands before it: it begins the row.
   */
  leading: boolean;
  /**
   * The row is the body's last, so the cell draws no separator (docs/styling.md#borders).
   */
  last: boolean;
}) {
  const { getStyles, cellRole } = useDataTableContext();

  return (
    <MantineTable.Td
      data-list-cell
      data-last={last || undefined}
      data-leading={leading || undefined}
      role={cellRole}
      {...getStyles("listCell")}
    >
      {inTree(render(row), row, place)}
    </MantineTable.Td>
  );
}
