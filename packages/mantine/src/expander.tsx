import type { RowData } from "@tanstack/react-table";

import type { Row, TableInstance } from "./types";

/**
 * The row expander: a per-row chevron (detail panels and sub-row trees share it, whether in its
 * own injected column or inline at the start of the first data cell) and an expand-all header
 * affordance for trees. Clicks never reach `onRowClick`.
 */
import { ActionIcon, Loader } from "@mantine/core";
import { use } from "react";

import { useDataTableContext } from "./context";
import { RowNameContext } from "./row-name";
import { SIZES } from "./size";

export function ExpanderHeaderCell<TData extends RowData>({ table }: { table: TableInstance<TData> }) {
  const {
    labels,
    icons,
    expansion,
    size
  } = useDataTableContext();

  // Expand-all only makes sense over a tree, and lazy trees may disable it via `enableExpandAll: false`.
  if (!table.options.getSubRows || table.options.meta?.ledger?.expansionConfig.enableExpandAll === false) {
    return null;
  }

  const allExpanded = table.getIsAllRowsExpanded();
  const canSomeExpand = table.getCanSomeRowsExpand();

  return (
    <ActionIcon
      aria-label={allExpanded ? labels.collapseAll : labels.expandAll}
      data-expanded={allExpanded || undefined}
      size={SIZES[size].action}
      variant="subtle"
      onClick={event => {
        event.stopPropagation();
        expansion?.toggleAll(!allExpanded, canSomeExpand);
      }}
    >
      <icons.expandRow size={SIZES[size].glyph} />
    </ActionIcon>
  );
}

export function ExpanderCell<TData extends RowData>({
  row,
  loading = false
}: {
  row: Row<TData>;
  loading?: boolean;
}) {
  const {
    labels,
    icons,
    expansion,
    size
  } = useDataTableContext();
  const name = use(RowNameContext);
  const canExpand = row.getCanExpand();

  if (!canExpand) {
    return null;
  }

  const expanded = row.getIsExpanded();
  const label = expanded ? labels.collapseRow(name) : labels.expandRow(name);

  return (
    <ActionIcon
      aria-busy={loading || undefined}
      aria-expanded={expanded}
      aria-label={loading ? labels.loading : label}
      data-expanded={expanded || undefined}
      data-loading={loading || undefined}
      size={SIZES[size].action}
      variant="subtle"
      onClick={event => {
        event.stopPropagation();

        if (!loading) {
          expansion?.toggle(row.id, expanded, canExpand);
        }
      }}
    >
      {loading
        ? <Loader aria-hidden size={SIZES[size].glyph} />
        : <icons.expandRow size={SIZES[size].glyph} />}
    </ActionIcon>
  );
}
