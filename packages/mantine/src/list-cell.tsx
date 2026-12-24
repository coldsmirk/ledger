import type { ReactNode } from "react";

import type { TreePlace } from "./tree-place";
import type { Row } from "./types";

/**
 * The one cell a row draws in list view beside ledger's control cells (docs/list-view.md): what the
 * host's `renderListRow` draws of a data row, a group's head of a group's row, set in the row's tree.
 */
import { Table as MantineTable } from "@mantine/core";

import { useDataTableContext } from "./context";
import { GroupCell } from "./group-cell";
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
  // A group's row stands for its rows and has nothing of its own for the host to draw: its `original`
  // is its first leaf's. Its head is found among all its cells, so that a grouping column put away
  // still says which group this is.
  const group = row.getIsGrouped() ? row.getAllCells().find(cell => cell.getIsGrouped()) : undefined;

  return (
    <MantineTable.Td
      data-list-cell
      data-last={last || undefined}
      data-leading={leading || undefined}
      role={cellRole}
      {...getStyles("listCell")}
    >
      {inTree(group === undefined ? render(row) : <GroupCell cell={group} />, row, place)}
    </MantineTable.Td>
  );
}
