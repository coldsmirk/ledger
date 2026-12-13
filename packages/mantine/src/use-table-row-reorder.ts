import type { RowData } from "@tanstack/react-table";
import type { RefObject } from "react";

import type { DisplaySnapshot } from "./display-snapshot";
import type { DragAnnouncer } from "./drag-announcer";
import type { DataTableLabels } from "./labels";
import type { LedgerMeta } from "./ledger-meta";
import type { RowNaming } from "./row-name";
import type { RowReorderSession } from "./row-reorder";
import type { Row } from "./types";

/**
 * Row drags as the table wires them (docs/rows.md#row-ordering): the reorder session over the rows
 * of the render on screen, named and scrolled to as the keyboard's rows are, the live region it
 * speaks through, and the root level a tree drag may land on.
 */
import { useRef } from "react";

import { useDragAnnouncer } from "./drag-announcer";
import { nameRow } from "./row-name";
import { useRowReorder } from "./row-reorder";
import { useEventCallback } from "./utils";

export interface TableRowReorder {
  /**
   * Rows can be dragged (docs/rows.md#row-ordering).
   */
  enabled: boolean;
  session: RowReorderSession;
  /**
   * One live region for both drags the table owns, the rows' and the header's.
   */
  announcer: DragAnnouncer;
  instructionsId: string;
  /**
   * A tree drag of a nested row is live, and the root level is a place it may land.
   */
  showRootDropZone: boolean;
  attachRootDropZone: (element: HTMLDivElement | null) => void;
}

export interface TableRowReorderInput<TData extends RowData> {
  ledger: LedgerMeta<TData> | undefined;
  instanceId: string;
  labels: Required<DataTableLabels>;
  snapshot: DisplaySnapshot<TData>;
  rowNaming: RowNaming<TData>;
  viewportRef: RefObject<HTMLDivElement | null>;
  headerViewportRef: RefObject<HTMLDivElement | null>;
  columnHeadersVisible: boolean;
  scrollRowIntoView: (rowId: string) => void;
}

export function useTableRowReorder<TData extends RowData>(input: TableRowReorderInput<TData>): TableRowReorder {
  const {
    snapshot,
    rowNaming,
    headerViewportRef
  } = input;
  const rowOrdering = input.ledger?.rowOrdering;
  const announcer = useDragAnnouncer();
  // The same naming the active-row announcement uses (`row-name.ts`).
  const nameReorderRow = useEventCallback((row: Row<TData>) => {
    const index = snapshot.ordered.findIndex(candidate => candidate.id === row.id);

    return nameRow(row, index === -1 ? row.index : index, rowNaming);
  });
  const centerRowsForReorder = useEventCallback(() => snapshot.centerRows);
  const scrollReorderTargetIntoView = useEventCallback((rowId: string) => input.scrollRowIntoView(rowId));
  const rootDropZoneRef = useRef<HTMLDivElement>(null);
  const attachRootDropZone = useEventCallback((element: HTMLDivElement | null) => {
    rootDropZoneRef.current = element;

    if (element && input.columnHeadersVisible) {
      const headerHeight = headerViewportRef.current?.getBoundingClientRect().height ?? 0;

      if (headerHeight > 0) {
        element.style.height = `${headerHeight}px`;
      }
    }
  });
  const session = useRowReorder<TData>({
    mode: rowOrdering?.mode ?? "flat",
    onRowReorder: rowOrdering?.onRowReorder,
    onTreeRowDrop: rowOrdering?.onTreeRowDrop,
    canDropTreeRow: rowOrdering?.canDropTreeRow,
    enableTreeSiblingOrdering: rowOrdering?.enableTreeSiblingOrdering ?? true,
    enableTreeRootDrop: rowOrdering?.enableTreeRootDrop ?? false,
    labels: input.labels,
    announce: announcer.announce,
    viewportRef: input.viewportRef,
    rootDropZoneRef,
    getCenterRows: centerRowsForReorder,
    nameRow: nameReorderRow,
    scrollToRow: scrollReorderTargetIntoView
  });
  const enabled = rowOrdering?.enabled === true;

  return {
    enabled,
    session,
    announcer,
    instructionsId: `${input.instanceId}-row-reorder-instructions`,
    showRootDropZone: Boolean(
      enabled
      && rowOrdering?.mode === "tree"
      && rowOrdering.enableTreeRootDrop
      && snapshot.centerRows.some(row => row.id === session.source?.rowId && row.depth > 0)
    ),
    attachRootDropZone
  };
}
