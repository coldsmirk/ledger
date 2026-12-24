import type { Cell } from "./types";

/**
 * A group's head: its expander, the grouped value and the group size. A table draws it in the
 * grouping column's cell, a list view in the row's one cell.
 */
import { ActionIcon } from "@mantine/core";
import { flexRender } from "@tanstack/react-table";
import { use } from "react";

import { useDataTableContext } from "./context";
import { RowNameContext } from "./row-name";
import { SIZES } from "./size";

export function GroupCell({ cell }: { cell: Cell<any, unknown> }) {
  const {
    labels,
    icons,
    expansion,
    size
  } = useDataTableContext();
  const name = use(RowNameContext);
  const { row } = cell;
  const expandedGroup = row.getIsExpanded();
  const canExpandGroup = row.getCanExpand();

  return (
    <span data-group-cell>
      <ActionIcon
        aria-expanded={expandedGroup}
        aria-label={expandedGroup ? labels.collapseRow(name) : labels.expandRow(name)}
        data-expanded={expandedGroup || undefined}
        size={SIZES[size].action}
        variant="subtle"
        onClick={event => {
          event.stopPropagation();
          expansion?.toggle(row.id, expandedGroup, canExpandGroup);
        }}
      >
        <icons.expandRow size={SIZES[size].glyph} />
      </ActionIcon>

      {flexRender(cell.column.columnDef.cell, cell.getContext())}

      <span data-group-count>
        (
        {row.subRows.length}
        )
      </span>
    </span>
  );
}
