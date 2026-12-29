import type { MantineSize } from "@mantine/core";
import type { RowData } from "@tanstack/react-table";

import type { DataTableContextValue } from "./context";
import type { DataTableBaseProps, DataTableStylesNames } from "./data-table-props";
import type { DataTableIcons } from "./icons";
import type { DataTableLabels } from "./labels";
import type { LedgerCommands } from "./ledger-commands";
import type { LedgerMeta } from "./ledger-meta";
import type { HeldColumns } from "./pinning";
import type { TableParts } from "./table-parts";
import type { StylesRevision } from "./use-styles-revision";
import type { TableRowReorder } from "./use-table-row-reorder";

/**
 * The value the table's context carries (context.ts), built to hold while the table wrapper's
 * identity changes on every state tick: each part is named on its own, and each is stable for as
 * long as what it stands for does.
 */
import { useMemo } from "react";

import { useEventCallback } from "./utils";

type RowHandlers = Pick<DataTableContextValue, "onRowClick" | "onRowActivate" | "onRowDoubleClick" | "onRowContextMenu">;

/**
 * The context depends on each handler's EXISTENCE, never its identity — the stable wrappers
 * absorb per-render inline arrows, so a fresh `onRowClick` prop must not rebuild the context value
 * (and with it every memoized row). The `*Props` hooks stay raw: their return values feed the
 * render, so identity is their honest dependency.
 */
function useRowHandlers<TData extends RowData>(presentation: DataTableBaseProps<TData>): RowHandlers {
  const {
    onRowClick,
    onRowActivate,
    onRowDoubleClick,
    onRowContextMenu
  } = presentation;
  const rowClickStable = useEventCallback(onRowClick);
  const rowActivateStable = useEventCallback(onRowActivate);
  const rowDoubleClickStable = useEventCallback(onRowDoubleClick);
  const rowContextMenuStable = useEventCallback(onRowContextMenu);

  return {
    onRowClick: onRowClick ? (rowClickStable as RowHandlers["onRowClick"]) : undefined,
    onRowActivate: onRowActivate ? (rowActivateStable as RowHandlers["onRowActivate"]) : undefined,
    onRowDoubleClick: onRowDoubleClick ? (rowDoubleClickStable as RowHandlers["onRowDoubleClick"]) : undefined,
    onRowContextMenu: onRowContextMenu ? (rowContextMenuStable as RowHandlers["onRowContextMenu"]) : undefined
  };
}

export interface ContextParts<TData extends RowData> {
  ledger: LedgerMeta<TData> | undefined;
  commands: LedgerCommands | undefined;
  /**
   * The Styles API, revised rather than mirrored (`use-styles-revision.ts`).
   */
  stylesRevision: StylesRevision<DataTableStylesNames>;
  tableParts: TableParts;
  labels: Required<DataTableLabels>;
  icons: DataTableIcons;
  reorder: TableRowReorder;
  instanceId: string;
  size: MantineSize;
  filterMode: "client" | "server";
  held: HeldColumns;
  virtualized: boolean;
  isTree: boolean;
  columnHeadersVisible: boolean;
  presentation: DataTableBaseProps<TData>;
}

export function useTableContextValue<TData extends RowData>(parts: ContextParts<TData>): DataTableContextValue {
  const {
    ledger,
    instanceId,
    size,
    filterMode,
    held,
    isTree,
    columnHeadersVisible,
    stylesRevision,
    tableParts,
    labels,
    icons
  } = parts;
  const {
    onRowClick,
    onRowActivate,
    onRowDoubleClick,
    onRowContextMenu
  } = useRowHandlers(parts.presentation);
  const {
    rowProps,
    headerRowProps,
    footerRowProps
  } = parts.presentation;
  const activeRowEnabled = ledger?.activeRow.enabled === true;
  const setActiveRow = ledger?.activeRow.set;
  const subscribeColumnFilters = ledger?.filtering.subscribeColumnFilters;
  const selection = parts.commands?.selection;
  const expansion = parts.commands?.expansion;
  const rowReorderKeyboard = parts.reorder.enabled ? parts.reorder.session.keyboard : undefined;
  const rowReorderInstructionsId = parts.reorder.enabled ? parts.reorder.instructionsId : undefined;
  const announceReorder = parts.reorder.announcer.announce;
  const virtualizedRows = parts.virtualized;

  return useMemo<DataTableContextValue>(
    () => {
      return {
        activeRowEnabled,
        setActiveRow,
        rowReorderKeyboard,
        announceReorder,
        rowReorderInstructionsId,
        selection,
        expansion,
        subscribeColumnFilters,
        instanceId,
        getStyles: stylesRevision,
        tableParts,
        labels,
        icons,
        size,
        filterMode,
        held,
        virtualizedRows,
        cellRole: isTree ? "gridcell" : "cell",
        isTree,
        withColumnHeaders: columnHeadersVisible,
        onRowClick,
        onRowActivate,
        onRowDoubleClick,
        onRowContextMenu,
        rowProps: rowProps as DataTableContextValue["rowProps"],
        headerRowProps: headerRowProps as DataTableContextValue["headerRowProps"],
        footerRowProps: footerRowProps as DataTableContextValue["footerRowProps"]
      };
    },
    [
      activeRowEnabled,
      setActiveRow,
      rowReorderKeyboard,
      announceReorder,
      rowReorderInstructionsId,
      selection,
      expansion,
      subscribeColumnFilters,
      instanceId,
      stylesRevision,
      tableParts,
      labels,
      icons,
      size,
      filterMode,
      held,
      virtualizedRows,
      isTree,
      columnHeadersVisible,
      onRowClick,
      onRowActivate,
      onRowDoubleClick,
      onRowContextMenu,
      rowProps,
      headerRowProps,
      footerRowProps
    ]
  );
}
