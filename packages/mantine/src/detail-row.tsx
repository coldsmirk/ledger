import type { ReactNode } from "react";

import type { RowReorderChannel } from "./row-reorder";
import type { Row } from "./types";

/**
 * The detail panel an expanded row shows, drawn as a row of its own under it.
 */
import { Table as MantineTable } from "@mantine/core";

import { useDataTableContext } from "./context";
import { pinnedRowStyle } from "./pinning";

interface DetailRowProps {
  row: Row<any>;
  /**
   * The panel renderer of the render that put this row on screen. A prop rather than a context
   * field because an application writes it inline: taking its identity into the context value
   * would rebuild the context on every render and leave nothing below memoized (context.ts).
   */
  renderDetailPanel?: (row: Row<any>) => ReactNode;
  colSpan: number;
  /**
   * The panel is marked with its lifted parent, and carries the "after the pair" drop indicator
   * (docs/rows.md#row-ordering).
   */
  dragging: RowReorderChannel | undefined;
  dropSide: "after" | null;
  /**
   * The body's final display row — no separator under it (docs/styling.md#borders).
   */
  last: boolean;
  pinnedPosition?: "top" | "bottom";
  pinnedOffset?: number;
  virtualIndex?: number;
  measureRef?: (element: Element | null) => void;
  ariaRowIndex?: number;
}

export function DetailRow({
  row,
  renderDetailPanel,
  colSpan,
  dragging,
  dropSide,
  last,
  pinnedPosition,
  pinnedOffset,
  virtualIndex,
  measureRef,
  ariaRowIndex
}: DetailRowProps) {
  const { getStyles, cellRole } = useDataTableContext();

  return (
    <MantineTable.Tr
      ref={measureRef}
      data-detail-row
      aria-rowindex={ariaRowIndex}
      data-dragging={dragging}
      data-drop-side={dropSide ?? undefined}
      data-index={virtualIndex}
      data-last={last || undefined}
      data-pinned-row={pinnedPosition}
      role="row"
      {...getStyles("row", { style: pinnedRowStyle(pinnedPosition, pinnedOffset) })}
    >
      {/* Every full-width cell starts the row, so it draws no column border (`data-leading`).
          The inner box sticks to the scrollport's start edge and caps at `--ledger-viewport-width`
          so horizontal overflow neither clips the panel's trailing edge nor scrolls it out. */}
      <MantineTable.Td data-leading colSpan={colSpan} role={cellRole} {...getStyles("detailPanel")}>
        <div data-detail-content>{renderDetailPanel?.(row)}</div>
      </MantineTable.Td>
    </MantineTable.Tr>
  );
}
