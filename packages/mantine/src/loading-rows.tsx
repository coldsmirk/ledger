import type { LoadMoreRow } from "./load-more-retry";
import type { RenderedCol } from "./use-column-window";

/**
 * The rows a body draws for rows it does not have yet: the skeleton before the first page, and
 * the row under the rows while the next page is read or after reading it failed.
 */
import { Button, Loader, Table as MantineTable, Skeleton } from "@mantine/core";
import { useLayoutEffect, useRef } from "react";

import { useDataTableContext } from "./context";
import { heldPlace } from "./pinning";
import { MIN_TARGET_SIZE } from "./size";

/**
 * A bar over the column `columnId`, held where the cells it stands for will be; over a list view's one
 * cell, dressed as that cell is, where there is none.
 */
function SkeletonCell({ columnId, leading }: { columnId: string | null; leading: boolean }) {
  const {
    getStyles,
    cellRole,
    held
  } = useDataTableContext();
  const heldAt = columnId === null ? undefined : heldPlace([columnId], held);

  return (
    <MantineTable.Td
      data-leading={leading || undefined}
      data-list-cell={columnId === null || undefined}
      role={cellRole}
      {...getStyles(columnId === null ? "listCell" : "cell", { style: heldAt?.style })}
      {...heldAt?.attributes}
    >
      {/* One line tall, like the text the row will hold: a bare 10px bar made every
          skeleton row a line shorter than a data row, and the table jumped when the data
          arrived. */}
      <Skeleton data-skeleton-bar height={10} my="calc((1lh - 10px) / 2)" radius="sm" />
    </MantineTable.Td>
  );
}

export function SkeletonRows({
  rowCount,
  cols,
  ariaRowIndexStart
}: {
  rowCount: number;
  /**
   * The rendered cols: a bar over each column, held where it is, and the spacers and the filler as every row
   * draws them — empty, out of the accessibility tree.
   */
  cols: readonly RenderedCol[];
  ariaRowIndexStart?: number;
}) {
  const { getStyles } = useDataTableContext();

  return (
    <>
      {Array.from({ length: rowCount }, (_, rowIndex) => (
        <MantineTable.Tr
          key={rowIndex}
          data-skeleton
          aria-rowindex={ariaRowIndexStart === undefined ? undefined : ariaRowIndexStart + rowIndex}
          data-last={rowIndex === rowCount - 1 || undefined}
          role="row"
          {...getStyles("row")}
        >
          {cols.map((col, colIndex) => col.kind === "column" || col.kind === "list"
            ? <SkeletonCell key={colIndex} columnId={col.kind === "column" ? col.columnId : null} leading={colIndex === 0} />
            : col.kind === "spacer"
              ? <td key={colIndex} aria-hidden data-ledger-spacer />
              : <td key={colIndex} aria-hidden data-ledger-filler />)}
        </MantineTable.Tr>
      ))}
    </>
  );
}

/**
 * The row under the rows, whichever `loadMoreRow` says it is.
 */
export function LoadMoreRowView({
  loadMoreRow,
  colSpan,
  ariaRowIndex
}: {
  loadMoreRow: LoadMoreRow;
  colSpan: number;
  ariaRowIndex: number | undefined;
}) {
  return loadMoreRow.kind === "retry"
    ? (
        <LoadMoreRetryRow
          ariaRowIndex={ariaRowIndex}
          colSpan={colSpan}
          failure={loadMoreRow.failure}
          held={loadMoreRow.held}
          release={loadMoreRow.release}
          retry={loadMoreRow.retry}
        />
      )
    : <LoaderRow ariaRowIndex={ariaRowIndex} colSpan={colSpan} />;
}

function LoaderRow({ colSpan, ariaRowIndex }: { colSpan: number; ariaRowIndex?: number }) {
  const {
    getStyles,
    labels,
    cellRole
  } = useDataTableContext();

  return (
    <MantineTable.Tr aria-rowindex={ariaRowIndex} role="row" {...getStyles("loaderRow")}>
      <MantineTable.Td data-leading colSpan={colSpan} role={cellRole}>
        <div {...getStyles("loaderRowContent")}>
          {/* dots, not the oval arc: the arc's ink orbits its box, so at rest sizes it reads as
              misaligned against the text in any single frame; the dots' mass never moves. */}
          <Loader size="xs" type="dots" />
          <span>{labels.loadingMore}</span>
        </div>
      </MantineTable.Td>
    </MantineTable.Tr>
  );
}

function LoadMoreRetryRow({
  colSpan,
  ariaRowIndex,
  failure,
  held,
  retry,
  release
}: Omit<Extract<LoadMoreRow, { kind: "retry" }>, "kind"> & {
  colSpan: number;
  ariaRowIndex?: number;
}) {
  const {
    getStyles,
    labels,
    icons,
    cellRole
  } = useDataTableContext();
  const retryButton = useRef<HTMLButtonElement>(null);

  // The row goes as the page is answered; a retry holding the focus then would leave it to the
  // page's body, so the rows take it (`release`). Read in the cleanup, which runs before the row
  // leaves the document, while the retry still holds the focus it had.
  useLayoutEffect(() => {
    const button = retryButton.current;

    return () => {
      if (button && button.ownerDocument.activeElement === button) {
        release();
      }
    };
  }, [release]);

  return (
    <MantineTable.Tr
      aria-rowindex={ariaRowIndex}
      data-error={!held || undefined}
      data-pending={held || undefined}
      role="row"
      {...getStyles("loaderRow")}
    >
      {/* The live regions live on the message, never on the cell: a live role would replace
          `role="cell"` and leave the row with no cell in the accessibility tree. */}
      <MantineTable.Td data-leading colSpan={colSpan} role={cellRole}>
        <div {...getStyles("loaderRowContent")}>
          {/* A page asked for again is a status, said politely; a failure is an alert. The status
              stands from the row's first draw, so what it comes to say is announced — a polite
              region inserted already filled is not, reliably — and the alert is inserted with
              the failure, which is how an alert is announced. One box, one flex item. */}
          <span>
            <span role="status">{held && labels.loadingMore}</span>
            {!held && <span role="alert">{failure === true ? labels.loadMoreError : failure}</span>}
          </span>

          {retry && (
            // Held, never disabled: a disabled or removed button drops the focus to the page
            // (WAI-ARIA APG, "Persistence of focus"), which is why Mantine's `loading`, which
            // disables, is not used. `data-disabled` is Mantine's own unavailable look for a
            // button that stays focusable; a press while held asks nothing (`retry`). The turning
            // mark takes the label's colour, so the two dim together as that look dims the label.
            <Button
              ref={retryButton}
              {...getStyles("loaderRowRetry")}
              aria-busy={held || undefined}
              aria-disabled={held || undefined}
              color="gray"
              data-disabled={held || undefined}
              mih={MIN_TARGET_SIZE}
              size="compact-xs"
              variant="subtle"
              leftSection={held
                ? <Loader aria-hidden color="currentColor" size={14} />
                : <icons.retry size={14} />}
              onClick={retry}
            >
              {labels.retry}
            </Button>
          )}
        </div>
      </MantineTable.Td>
    </MantineTable.Tr>
  );
}
