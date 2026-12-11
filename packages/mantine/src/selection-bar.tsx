import type { ButtonProps, ElementProps, MantineSpacing } from "@mantine/core";
import type { RowData } from "@tanstack/react-table";
import type { CSSProperties, ReactNode } from "react";

import type { DataTableIcons } from "./icons";
import type { DataTableLabels } from "./labels";
import type { TableInstance } from "./types";

/**
 * `DataTable.SelectionBar` — renders only while rows are selected: the count, a clear action,
 * and whatever bulk actions the page passes as children.
 */
import { Button, Group, Text, useProps } from "@mantine/core";
import clsx from "clsx";

import { resolveIcons } from "./icons";
import { resolveLabels } from "./labels";
import { MIN_TARGET_SIZE } from "./size";

/**
 * Where `DataTable.SelectionBar` places its clear control relative to `children`:
 * - `"before-actions"` (default): count, clear, actions;
 * - `"after-actions"`: count, actions, clear.
 */
export type DataTableSelectionBarClearPlacement = "before-actions" | "after-actions";

export interface DataTableSelectionBarProps<TData extends RowData> {
  table: TableInstance<TData>;
  labels?: Partial<DataTableLabels>;
  icons?: Partial<DataTableIcons>;
  /**
   * Where the clear control sits relative to `children`: `"before-actions"` (default) or
   * `"after-actions"` (docs/selection.md#the-selection-bar).
   */
  clearPlacement?: DataTableSelectionBarClearPlacement;
  /**
   * Renders the `clearSelection` glyph in the clear button's left section (default `true`). Set
   * `false` to draw the clear control as words alone (host vocabulary: `Select.withCheckIcon`).
   */
  withClearIcon?: boolean;
  /**
   * Forwarded to the clear `Button`, overriding its defaults (`size="compact-xs"`,
   * `variant="subtle"`, `mih={24}`); `children` and `onClick` stay ledger-owned.
   */
  clearButtonProps?: Omit<ButtonProps & ElementProps<"button", keyof ButtonProps>, "children" | "onClick">;
  /**
   * Spacing between items in the bar (default `"sm"`, Mantine `Group.gap`).
   */
  gap?: MantineSpacing;
  /**
   * Bulk actions, rendered beside the count and clear control.
   */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

const selectionBarDefaultProps = {
  clearPlacement: "before-actions",
  withClearIcon: true,
  gap: "sm"
} satisfies Partial<DataTableSelectionBarProps<RowData>>;

export function DataTableSelectionBar<TData extends RowData>(props: DataTableSelectionBarProps<TData>) {
  const {
    table,
    labels,
    icons,
    clearPlacement,
    withClearIcon,
    clearButtonProps,
    gap,
    children,
    className,
    style
  } = useProps(
    "DataTableSelectionBar",
    selectionBarDefaultProps,
    props
  );

  const resolved = resolveLabels(labels);
  const resolvedIcons = resolveIcons(icons);
  // The selection state's own count, deliberately — not `getSelectedRowModel().flatRows.length`.
  // That model resolves the state against the rows the table actually holds, which under server
  // pagination is one page: a bar counting it would drop everything selected on the pages that
  // are no longer loaded, and the id-keyed state is precisely what survives paging
  // (docs/selection.md). The corollary is that ids the data no longer holds still count, which is
  // the same reason selection requires a stable `getRowId`.
  const count = Object.values(table.atoms.rowSelection.get()).filter(Boolean).length;

  if (count === 0) {
    return null;
  }

  const clearButton = (
    <Button
      leftSection={withClearIcon ? <resolvedIcons.clearSelection /> : undefined}
      mih={MIN_TARGET_SIZE}
      size="compact-xs"
      variant="subtle"
      {...clearButtonProps}
      onClick={() => table.resetRowSelection(true)}
    >
      {resolved.clearSelection}
    </Button>
  );

  return (
    <Group className={clsx("ledger-selection-bar", className)} gap={gap} style={style}>
      <Text fw={500} size="sm" style={{ fontVariantNumeric: "tabular-nums" }}>
        {resolved.selectedCount(count)}
      </Text>

      {clearPlacement === "before-actions" && clearButton}
      {children}
      {clearPlacement === "after-actions" && clearButton}
    </Group>
  );
}
