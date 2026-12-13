import type { ReactNode } from "react";

/**
 * The body's state panels (docs/rows.md#loading-empty-and-error-states): nothing to show, and a
 * load that failed. Each overlays the body, yet sits inside the ARIA table, which owns only rows:
 * a panel is the one cell of a row spanning every column, the load-more error row's shape, with
 * its live region inside the cell (a live role on the cell would displace `cell`). The row takes
 * no box, since its only child is positioned, so the panel still overlays the scroller.
 */
import { Button, EmptyState } from "@mantine/core";

import { useDataTableContext } from "./context";

// Mantine styles the EmptyState title as a headline (bright, 600) for full-page empties with
// description and actions; a bare table caption reads better dimmed.
const EMPTY_STATE_STYLES = {
  title: { color: "var(--ledger-color-dimmed)", fontWeight: 500 }
} as const;

interface PanelPlace {
  /**
   * The panel row's `aria-rowindex`, where the table numbers its rows.
   */
  ariaRowIndex: number | undefined;
  /**
   * How many columns the panel's one cell spans.
   */
  colCount: number;
}

interface EmptyPanelProps extends PanelPlace {
  /**
   * A filter is active, so the table is empty because nothing matched — a different message.
   */
  filtersActive: boolean;
  emptyState: ReactNode;
}

function EmptyPanel({
  ariaRowIndex,
  colCount,
  filtersActive,
  emptyState
}: EmptyPanelProps) {
  const {
    getStyles,
    cellRole,
    labels,
    icons
  } = useDataTableContext();

  return (
    <div aria-rowindex={ariaRowIndex} role="row">
      <div
        {...getStyles("empty")}
        aria-colspan={colCount}
        data-variant={filtersActive ? "no-results" : "no-data"}
        role={cellRole}
      >
        {/* Polite, not assertive: filtering a table down to nothing is worth
          announcing, but it must not interrupt the typing that caused it. */}
        <div role="status">
          {emptyState ?? (
            <EmptyState
              withIndicatorBackground
              size="sm"
              styles={EMPTY_STATE_STYLES}
              title={filtersActive ? labels.noResults : labels.empty}
              // The indicator forces the svg to 1em (40px at `sm`), so the stroke is set for
              // that scale — the default (2, drawn for Lucide's 24px grid) turns chunky here.
              icon={filtersActive
                ? <icons.noResults size={40} strokeWidth={1.5} />
                : <icons.empty size={40} strokeWidth={1.5} />}
            />
          )}
        </div>
      </div>
    </div>
  );
}

interface ErrorPanelProps extends PanelPlace {
  /**
   * `true` says `labels.error`; a node says itself.
   */
  error: ReactNode;
  onRetry: (() => void) | undefined;
  /**
   * Rows are still drawn beneath the panel.
   */
  overRows: boolean;
}

function ErrorPanel({
  ariaRowIndex,
  colCount,
  error,
  onRetry,
  overRows
}: ErrorPanelProps) {
  const {
    getStyles,
    cellRole,
    labels,
    icons
  } = useDataTableContext();

  return (
    <div aria-rowindex={ariaRowIndex} role="row">
      <div
        {...getStyles("empty")}
        aria-colspan={colCount}
        data-over-rows={overRows || undefined}
        data-variant="error"
        role={cellRole}
      >
        <div role="alert">
          <EmptyState
            withIndicatorBackground
            icon={<icons.error size={40} strokeWidth={1.5} />}
            size="sm"
            styles={EMPTY_STATE_STYLES}
            title={error === true ? labels.error : error}
          >
            {onRetry && (
              <Button
                leftSection={<icons.retry size={14} />}
                size="xs"
                variant="light"
                onClick={onRetry}
              >
                {labels.retry}
              </Button>
            )}
          </EmptyState>
        </div>
      </div>
    </div>
  );
}

interface BodyPanelsProps extends PanelPlace {
  /**
   * Nothing is loading, nothing failed, and there are no rows.
   */
  isEmpty: boolean;
  filtersActive: boolean;
  emptyState: ReactNode;
  /**
   * The table's `error` prop while nothing is loading, else nothing.
   */
  error: ReactNode;
  onRetry: (() => void) | undefined;
  rowsLength: number;
}

/**
 * The panel the body's state calls for, if any.
 */
export function BodyPanels({
  isEmpty,
  filtersActive,
  emptyState,
  error,
  onRetry,
  rowsLength,
  ...place
}: BodyPanelsProps) {
  if (isEmpty) {
    return <EmptyPanel {...place} emptyState={emptyState} filtersActive={filtersActive} />;
  }

  if (error) {
    return <ErrorPanel {...place} error={error} overRows={rowsLength > 0} onRetry={onRetry} />;
  }

  return null;
}
