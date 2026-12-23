import type { MantineSize } from "@mantine/core";
import type { RowData } from "@tanstack/react-table";
import type { ComponentProps, KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";

import type { BodyStatus } from "./body-status";
import type { DataTableBaseProps } from "./data-table-props";
import type { DataTableLabels } from "./labels";
import type { LoadMoreRetry } from "./load-more-retry";
import type { ScrollSnapshotData } from "./scroll-snapshot";
import type { VirtualizationConfig } from "./table-body";
import type { DataTableScrollbars } from "./types";
import type { ResolvedRowHeight } from "./use-row-height";
import type { ViewportFit } from "./use-viewport-fit";

/**
 * The body's viewport (docs/sizing.md, docs/virtualization.md): the axes it scrolls on, the row
 * height and virtualization its rows are laid out under, and what it carries as the body's row
 * group.
 */
import { useCallback, useRef, useState } from "react";

import { mergeElementProps } from "./element-props";
import { readScrollSnapshot } from "./scroll-snapshot";
import { DEFAULT_SIZE, SIZES } from "./size";
import { useRowHeight } from "./use-row-height";
import { useViewportFit } from "./use-viewport-fit";

/**
 * The body's viewport, and how rows are laid out in it: the axes it scrolls on, the row height,
 * and the virtualization the rows are drawn under.
 */
export interface BodyLayout {
  viewportRef: RefObject<HTMLDivElement | null>;
  viewport: HTMLDivElement | null;
  assignViewport: (element: HTMLDivElement | null) => void;
  fit: ViewportFit;
  /**
   * The element the header, body and footer render in, where the columns' content is measured.
   */
  main: HTMLDivElement | null;
  setMain: (element: HTMLDivElement | null) => void;
  scrollbars: DataTableScrollbars;
  horizontalOnly: boolean;
  size: MantineSize;
  /**
   * Zero-width probe inside `.ledger-root` resolving `--ledger-row-height` to pixels on commit 1.
   */
  rowHeightProbeRef: RefObject<HTMLDivElement | null>;
  initialScroll: ScrollSnapshotData | null;
  rowHeight: ResolvedRowHeight;
  virtualization: VirtualizationConfig | null;
}

export function useBodyLayout<TData extends RowData>(presentation: DataTableBaseProps<TData>): BodyLayout {
  const { virtualizedRows, rowHeight } = presentation;
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const assignViewport = useCallback((element: HTMLDivElement | null) => {
    viewportRef.current = element;
    setViewport(element);
  }, []);
  const fit = useViewportFit(viewport);
  const [main, setMain] = useState<HTMLDivElement | null>(null);
  const scrollbars: DataTableScrollbars = presentation.scrollbars ?? "xy";
  const horizontalOnly = scrollbars === "x";
  const virtualized = !horizontalOnly && Boolean(virtualizedRows);
  const explicitEstimateHeight = typeof virtualizedRows === "object" ? virtualizedRows.estimateHeight : undefined;
  const rowHeightProbeRef = useRef<HTMLDivElement | null>(null);
  const [initialScroll] = useState(() => readScrollSnapshot(presentation.initialScroll));
  const waitForRowHeightProbe
    = virtualized
      && explicitEstimateHeight === undefined
      && (rowHeight !== undefined || initialScroll !== null);
  const resolvedRowHeight = useRowHeight(rowHeight, rowHeightProbeRef, waitForRowHeightProbe);
  // `useProps` filled the default; the type alone still says it may be absent.
  const size = presentation.size ?? DEFAULT_SIZE;
  const virtualization: VirtualizationConfig | null = virtualized
    ? {
        estimateHeight: explicitEstimateHeight ?? resolvedRowHeight.height ?? SIZES[size].rowHeight,
        estimateSettled: explicitEstimateHeight !== undefined || resolvedRowHeight.settled,
        overscan: typeof virtualizedRows === "object" && virtualizedRows.overscan !== undefined
          ? virtualizedRows.overscan
          : 8
      }
    : null;

  return {
    viewportRef,
    viewport,
    assignViewport,
    fit,
    main,
    setMain,
    scrollbars,
    horizontalOnly,
    size,
    rowHeightProbeRef,
    initialScroll,
    rowHeight: resolvedRowHeight,
    virtualization
  };
}

/**
 * The axes the body scrolls on now: sideways alone while skeleton rows stand, the last of which its edge
 * cuts, since there is nothing further down to come to.
 */
export function bodyScrollbars({ scrollbars }: BodyLayout, { showsSkeleton }: Pick<BodyStatus, "showsSkeleton">): DataTableScrollbars {
  return showsSkeleton ? "x" : scrollbars;
}

export interface ViewportFocus {
  activeRowEnabled: boolean;
  rowNavigationHintId: string;
  labels: Required<DataTableLabels>;
  loadMoreRetry: LoadMoreRetry;
  onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
}

/**
 * The body viewport is the body's row group. A `table` owns only rows and row groups, and a
 * roleless div stops being transparent the moment it carries an ARIA attribute or a tab stop, as
 * this one does: it is a keyboard focus stop whenever its content scrolls — a scroll container has
 * to be reachable by keyboard to be scrolled by it (WCAG 2.1.1), while a stop over content that
 * fits is a Tab press spent on nothing — and always with the active row on, when it also carries
 * the description of the keyboard model, composed after any the consumer passed: a description is
 * read out for the focused node, and the ARIA table never is one. A focus stop is named
 * (`labels.rows`, unless the consumer named it): a browser names an unnamed focused row group by
 * the text of all its rows.
 */
export function bodyViewportProps<TData extends RowData>(
  presentation: DataTableBaseProps<TData>,
  body: BodyLayout,
  status: BodyStatus,
  focus: ViewportFocus
): Omit<ComponentProps<"div">, "ref"> {
  const { viewportProps } = presentation;
  const { activeRowEnabled, loadMoreRetry } = focus;
  const overflowsY = bodyScrollbars(body, status) === "xy" && body.fit.overflowsY;
  const focusStop = activeRowEnabled || body.fit.overflowsX || overflowsY;

  return mergeElementProps(viewportProps, {
    style: {
      overscrollBehaviorX: body.fit.overflowsX ? "none" as const : "auto" as const,
      overscrollBehaviorY: overflowsY ? "none" as const : "auto" as const
    },
    role: "rowgroup",
    "aria-label": viewportProps?.["aria-label"] ?? (focusStop || loadMoreRetry.viewportHoldsHandedFocus ? focus.labels.rows : undefined),
    "aria-describedby": activeRowEnabled
      ? [viewportProps?.["aria-describedby"], focus.rowNavigationHintId].filter(Boolean).join(" ")
      : viewportProps?.["aria-describedby"],
    // Never a stop for content that fits, yet able to take the focus a retry hands it.
    tabIndex: focusStop ? 0 : loadMoreRetry.viewportHoldsHandedFocus ? -1 : undefined,
    onBlur: loadMoreRetry.onViewportBlur,
    ...activeRowEnabled && { onKeyDown: focus.onKeyDown }
  });
}
